// Gleicht den Plan über ein GitHub-Repository ab. Alles wird vorher auf dem Gerät mit
// AES-GCM verschlüsselt. Der Schlüssel steht nur im Link (#k=…) und geht nie an den Server.
import { settings, saveSettings, plan, savePlan, replacePlan, videoList, onPlanEdit } from './store.js';
import { getVideo, putVideo, videoIds, cleanUp } from './videos.js';

const REPOSITORY = 'samuellinse/workouts-daten';
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = isLocal ? `${location.origin}/mock/contents/` : `https://api.github.com/repos/${REPOSITORY}/contents/`;
const RAW = isLocal ? `${location.origin}/mock/raw/` : `https://raw.githubusercontent.com/${REPOSITORY}/main/`;
const PLAN_FILE = 'plan.bin';
const PART_SIZE = 8 * 1024 * 1024;
export const MAX_VIDEO_SIZE = 90 * 1024 * 1024;

export const status = { working: false, problem: null, detail: null };
class Problem extends Error {}

let notify = () => {};
export const onSync = listener => { notify = listener; };

// MARK: Schlüssel und Verschlüsselung

const toBase64Url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64 = text => Uint8Array.from(atob(text.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cryptoKey = () => crypto.subtle.importKey('raw', fromBase64(settings.key), 'AES-GCM', false, ['encrypt', 'decrypt']);

const createKey = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
/** Findet den Schlüssel in einem Link oder in einem einzeln eingefügten Schlüssel. */
export const keyFrom = text => text.trim().match(/(?:^|#k=)([\w-]{43})$/)?.[1] ?? null;
export const planLink = () => `${location.origin}${location.pathname}#k=${settings.key}`;

// Der Dateiname ist mit abgesichert, damit sich Dateien nicht vertauschen lassen.
async function encrypt(name, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(name);
  return new Blob([iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await cryptoKey(), data)]);
}
async function decrypt(name, bytes) {
  const additionalData = new TextEncoder().encode(name);
  try {
    return await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData }, await cryptoKey(), bytes.slice(12));
  } catch { throw new Problem('Der Link passt nicht zu diesem Plan.'); }
}

// MARK: GitHub

const blobToBase64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function request(path, options = {}) {
  const headers = { Accept: options.accept ?? 'application/vnd.github+json' };
  if (settings.token) headers.Authorization = `Bearer ${settings.token}`;
  let response;
  try {
    response = await fetch(API + path, { ...options, headers, cache: 'no-store' });
  } catch { throw new Problem('Keine Verbindung. Der Abgleich läuft später von selbst weiter.'); }
  if (response.ok || response.status === 404) return response;
  if (response.status === 401) throw new Problem('Der GitHub-Schlüssel ist ungültig oder abgelaufen.');
  if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0')
    throw new Problem('Gerade gab es zu viele Abfragen. Bitte später noch einmal versuchen.');
  if (response.status === 403) throw new Problem('Der GitHub-Schlüssel darf hier nicht schreiben.');
  const error = new Problem(`GitHub meldet Fehler ${response.status}.`);
  error.status = response.status;
  throw error;
}

async function put(path, blob, sha) {
  const body = JSON.stringify({ message: 'Aktualisiert', content: await blobToBase64(blob), ...(sha && { sha }) });
  const response = await request(path, { method: 'PUT', body });
  if (response.status === 404) throw new Problem('Der GitHub-Schlüssel hat keinen Zugriff auf den Speicher.');
}

async function readPlan() {
  let bytes, sha = null;
  try {
    const response = await request(PLAN_FILE);
    if (response.status === 404) return null;
    const file = await response.json();
    bytes = fromBase64(file.content);
    sha = file.sha;
  } catch (error) {
    // Ohne Anmeldung ist die Zahl der Abfragen begrenzt. Dann reicht die etwas ältere Kopie.
    if (settings.token) throw error;
    const response = await fetch(RAW + PLAN_FILE, { cache: 'no-store' }).catch(() => null);
    if (!response?.ok) throw error;
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  return { sha, ...JSON.parse(new TextDecoder().decode(await decrypt(PLAN_FILE, bytes))) };
}

const writePlan = async sha => {
  const document = { version: 1, updatedAt: plan.updatedAt, workouts: plan.workouts };
  await put(PLAN_FILE, await encrypt(PLAN_FILE, new TextEncoder().encode(JSON.stringify(document))), sha);
};

// Merkt sich, welche Videos vollständig im gemeinsamen Speicher liegen.
const shared = new Set(JSON.parse(localStorage.getItem('shared-videos') ?? '[]'));
const saveShared = () => localStorage.setItem('shared-videos', JSON.stringify([...shared]));
export const isShared = video => shared.has(video.id);
/** Wartet noch ein Video auf die Übertragung? Dann lohnt sich ein früherer neuer Versuch. */
export let isIncomplete = false;

const partName = (video, index) => `videos/${video.id}.${index}`;

async function uploadVideos() {
  const listing = await request('videos');
  const files = new Map((listing.status === 404 ? [] : await listing.json()).map(file => [file.path, file.sha]));
  const videos = videoList();
  shared.clear();
  for (const video of videos) {
    const missing = Array.from({ length: video.parts }, (_, i) => i).filter(i => !files.has(partName(video, i)));
    const blob = missing.length ? await getVideo(video.id) : null;
    if (missing.length && !blob) { isIncomplete = true; continue; }
    for (const index of missing) {
      progressText(`Video wird übertragen (${index + 1} von ${video.parts})`);
      const name = partName(video, index);
      const part = await blob.slice(index * PART_SIZE, (index + 1) * PART_SIZE).arrayBuffer();
      await put(name, await encrypt(name, part));
    }
    shared.add(video.id);
    saveShared();
    notify('status');
  }
  saveShared();
  const used = new Set(videos.map(video => video.id));
  for (const [path, sha] of files) {
    if (!used.has(path.slice('videos/'.length).split('.')[0]))
      await request(path, { method: 'DELETE', body: JSON.stringify({ message: 'Aufgeräumt', sha }) });
  }
}

async function readPart(name) {
  const direct = await fetch(RAW + name).catch(() => null);
  if (direct?.ok) return new Uint8Array(await direct.arrayBuffer());
  const response = await request(name, { accept: 'application/vnd.github.raw+json' });
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

async function downloadVideos() {
  const existing = new Set(await videoIds());
  let failure = null;
  for (const video of videoList()) {
    if (existing.has(video.id)) continue;
    try {
      const parts = [];
      for (let index = 0; index < video.parts; index++) {
        progressText('Video wird geladen');
        const bytes = await readPart(partName(video, index));
        if (!bytes) break;
        parts.push(await decrypt(partName(video, index), bytes));
      }
      // Noch nicht vollständig hochgeladen: beim nächsten Abgleich wieder versuchen.
      if (parts.length !== video.parts) { isIncomplete = true; continue; }
      await putVideo(video.id, new Blob(parts, { type: video.type }));
      notify('video');
    } catch (error) {
      // Ein Video mit Fehler soll die anderen nicht aufhalten.
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

export const describeVideo = (id, blob) => ({
  id, type: blob.type || 'video/mp4', parts: Math.max(1, Math.ceil(blob.size / PART_SIZE)),
});

// MARK: Abgleich

function progressText(text) {
  status.detail = text;
  notify('status');
}

let current = Promise.resolve();
let queued = false;

/** Läuft nie doppelt. Weitere Aufrufe werden zu einem einzigen zusammengefasst. */
export function synchronize() {
  if (queued) return current;
  queued = true;
  current = current.then(async () => {
    queued = false;
    if (settings.role === 'off') return;
    status.working = true;
    notify('status');
    try {
      await performSync();
      status.problem = null;
      settings.lastSync = Date.now();
      saveSettings();
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error);
      status.problem = error instanceof Problem ? error.message : 'Der Abgleich hat nicht geklappt.';
    }
    status.working = false;
    status.detail = null;
    notify('status');
  });
  return current;
}

async function performSync() {
  isIncomplete = false;
  for (let attempt = 0; ; attempt++) {
    const remote = await readPlan();
    if (remote && remote.updatedAt > plan.updatedAt) {
      replacePlan(remote);
      notify('plan');
    } else if (settings.role === 'publish' && (!remote || remote.updatedAt < plan.updatedAt)) {
      try {
        await writePlan(remote?.sha);
      } catch (error) {
        // Ein anderes Gerät war schneller: neu lesen und die neuere Fassung behalten.
        if ([409, 422].includes(error.status) && attempt < 2) continue;
        throw error;
      }
    } else if (settings.role === 'receive' && !remote) {
      throw new Problem('Unter diesem Link gibt es noch keinen Plan.');
    }
    break;
  }
  if (settings.role === 'publish') await uploadVideos();
  await downloadVideos();
  await cleanUp(videoList().map(video => video.id));
}

let pending;
onPlanEdit(() => {
  if (settings.role !== 'publish') return;
  clearTimeout(pending);
  pending = setTimeout(flush, 1500);
});
export function flush() {
  if (!pending) return;
  clearTimeout(pending);
  pending = null;
  synchronize();
}

// MARK: Einrichten

/** Schaltet das Bearbeiten frei. Ohne vorhandenen Schlüssel wird ein neuer Plan angelegt. */
export async function startPublishing(token) {
  const before = { ...settings };
  settings.token = token.trim();
  try {
    const listing = await request(PLAN_FILE);
    if (!settings.key) {
      if (listing.status !== 404)
        throw new Problem('Es gibt schon einen geteilten Plan. Füge zuerst seinen Link unter „Workouts empfangen“ ein.');
      settings.key = createKey();
    }
    settings.role = 'publish';
    if (!plan.updatedAt && listing.status === 404) savePlan();
    clearTimeout(pending);
    pending = null;
    await synchronize();
    if (status.problem) throw new Problem(status.problem);
    saveSettings();
  } catch (error) {
    Object.assign(settings, before);
    saveSettings();
    status.problem = null;
    throw error;
  }
}

export async function startReceiving(key) {
  const before = { ...settings };
  Object.assign(settings, { role: 'receive', key, token: null, lastSync: null });
  // Der geteilte Plan ersetzt den eigenen auf jeden Fall.
  const updatedAt = plan.updatedAt;
  plan.updatedAt = 0;
  await synchronize();
  if (!settings.lastSync) {
    const message = status.problem;
    plan.updatedAt = updatedAt;
    Object.assign(settings, before);
    saveSettings();
    status.problem = null;
    throw new Problem(message);
  }
}

export function stopSharing() {
  Object.assign(settings, { role: 'off', key: null, token: null, lastSync: null });
  saveSettings();
  status.problem = null;
}
