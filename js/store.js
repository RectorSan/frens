// Everything lives in this browser's IndexedDB. The name predates "Frens"; changing it would lose saved work.
const DB = 'friend-slides';
let opening;

function open() {
  opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('state');
      req.result.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const req = work(tx);
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const loadState = () => run('state', 'readonly', tx => tx.objectStore('state').get('current'));
export const saveState = state => run('state', 'readwrite', tx => tx.objectStore('state').put(state, 'current'));

// Stored as bytes, not Blobs: some Safari versions refuse Blobs in private windows.
export async function saveImage(id, blob) {
  const bytes = await blob.arrayBuffer();
  return run('images', 'readwrite', tx => tx.objectStore('images').put({ bytes, type: blob.type }, id));
}
export async function loadImage(id) {
  const rec = await run('images', 'readonly', tx => tx.objectStore('images').get(id));
  return rec && new Blob([rec.bytes], { type: rec.type });
}
export async function dropUnusedImages(used) {
  const keys = await run('images', 'readonly', tx => tx.objectStore('images').getAllKeys());
  const old = keys.filter(k => !used.has(k));
  if (old.length) await run('images', 'readwrite', tx => { old.forEach(k => tx.objectStore('images').delete(k)); });
}
export const clearAll = () => run(['state', 'images'], 'readwrite', tx => {
  tx.objectStore('state').clear();
  tx.objectStore('images').clear();
});
