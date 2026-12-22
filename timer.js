// Pausentimer. Rechnet mit der Endzeit und stimmt deshalb auch nach einer Unterbrechung.
const saved = (() => { try { return JSON.parse(localStorage.getItem('timer')); } catch { return null; } })();
export const timer = { duration: 60, end: null, remaining: null, ...saved };
const save = () => localStorage.setItem('timer', JSON.stringify(timer));

export const presets = [20, 30, 45, 60, 90, 120];
export const isTimerRunning = () => timer.end !== null;
export const isTimerIdle = () => timer.end === null && timer.remaining === null;
export const remaining = (now = Date.now()) =>
  timer.end !== null ? Math.min(Math.max(0, (timer.end - now) / 1000), timer.duration) : timer.remaining ?? timer.duration;

export function setDuration(seconds) {
  Object.assign(timer, { duration: Math.max(1, seconds), end: null, remaining: null });
  save();
}
export function startTimer() {
  unlockSound();
  Object.assign(timer, { end: Date.now() + remaining() * 1000, remaining: null });
  save();
}
export function pauseTimer() {
  Object.assign(timer, { remaining: remaining(), end: null });
  save();
}
export function resetTimer() {
  Object.assign(timer, { end: null, remaining: null });
  save();
}
/** Gibt `true` zurück, wenn der Timer gerade abgelaufen ist. */
export function checkTimer() {
  if (timer.end === null || Date.now() < timer.end) return false;
  const isFresh = Date.now() - timer.end < 2000;
  resetTimer();
  if (isFresh) playSound();
  return isFresh;
}

// MARK: Ton. iOS erlaubt ihn erst nach einem Tippen, deshalb wird er beim Start vorbereitet.
let audio;
function unlockSound() {
  try {
    // Laufende Musik soll weiterspielen.
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    audio ??= new AudioContext();
    if (audio.state !== 'running') audio.resume();
  } catch { /* Ohne Ton bleibt die Anzeige. */ }
}
function playSound() {
  if (!audio) return;
  audio.resume().then(() => {
    [0, 0.22, 0.44].forEach((offset, index) => {
      const start = audio.currentTime + offset;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = index === 2 ? 1175 : 880;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.5, start + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      tone.connect(volume).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.22);
    });
  }).catch(() => {});
}

// MARK: Bildschirm wach halten, solange ein Workout oder der Timer läuft.
let lock = null;
let wanted = false;
export async function keepAwake(on) {
  wanted = on;
  if (!on) { lock?.release(); lock = null; return; }
  if (lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try {
    const next = await navigator.wakeLock.request('screen');
    if (!wanted || lock) return next.release();
    lock = next;
    next.addEventListener('release', () => { if (lock === next) lock = null; });
  } catch { /* Zum Beispiel im Stromsparmodus nicht erlaubt. */ }
}
