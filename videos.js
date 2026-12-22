// Eigene Übungsvideos liegen als Dateien in IndexedDB und laufen dadurch auch offline.
let database;
const open = () => database ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('workouts', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('videos');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => { database = null; reject(request.error); };
});

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('videos', mode);
    const request = action(transaction.objectStore('videos'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

const urls = new Map();
export const getVideo = id => run('readonly', store => store.get(id));
export const videoIds = () => run('readonly', store => store.getAllKeys());
export const putVideo = (id, blob) => run('readwrite', store => store.put(blob, id));

export async function removeVideo(id) {
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
  await run('readwrite', store => store.delete(id));
}

export async function videoUrl(id) {
  if (!urls.has(id)) {
    const blob = await getVideo(id);
    if (!blob) return null;
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  }
  return urls.get(id);
}

/** Entfernt Videos, die in keiner Übung mehr vorkommen. */
export async function cleanUp(keep) {
  const used = new Set(keep);
  for (const id of await videoIds()) if (!used.has(id)) await removeVideo(id);
}
