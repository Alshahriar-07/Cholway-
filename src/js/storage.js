/**
 * IndexedDB persistence with a localStorage fallback.
 * All local, offline-capable data lives here: saved places, recents,
 * report queue, cached transport data, downloads, local votes and settings.
 */
const DB_NAME = 'cholway';
const DB_VERSION = 1;
const STORES = ['places', 'recents', 'queue', 'cache', 'downloads', 'votes', 'rides', 'settings'];

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('indexeddb-unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('indexeddb-error'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function fallbackKey(store) {
  return `cholway:${store}`;
}

function localAll(store) {
  try {
    const raw = localStorage.getItem(fallbackKey(store));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function localWrite(store, rows) {
  try {
    localStorage.setItem(fallbackKey(store), JSON.stringify(rows));
  } catch {
    /* storage full or blocked */
  }
}

export async function put(store, item) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(item);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    return item;
  } catch {
    const rows = localAll(store);
    const index = rows.findIndex((r) => r.id === item.id);
    if (index < 0) rows.push(item);
    else rows[index] = item;
    localWrite(store, rows);
    return item;
  }
}

export async function get(store, id) {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return localAll(store).find((r) => r.id === id) || null;
  }
}

export async function all(store) {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return localAll(store);
  }
}

export async function remove(store, id) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localWrite(store, localAll(store).filter((r) => r.id !== id));
  }
}

export async function clear(store) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    localWrite(store, []);
  }
}

/* ---------- keyed cache helpers ---------- */
export async function cacheGet(id) {
  const row = await get('cache', id);
  return row ? row.value : null;
}

export async function cacheSet(id, value, meta = {}) {
  return put('cache', { id, value, updatedAt: new Date().toISOString(), ...meta });
}

/* ---------- settings ---------- */
const DEFAULT_SETTINGS = {
  id: 'app',
  language: 'bn',
  voiceGuidance: true,
  shareLocation: false,
  emergencyContact: null,
  emergencyName: null,
  largeText: false,
  reducedMotion: false,
  riderVehicle: 'motorcycle',
  riderArea: 'গাজীপুর',
  riderRadiusKm: 10,
  updatedAt: null
};

export async function getSettings() {
  const row = await get('settings', 'app');
  return { ...DEFAULT_SETTINGS, ...(row || {}) };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await put('settings', next);
  return next;
}

/* ---------- saved places / recents ---------- */
export async function savedPlaces() {
  const rows = await all('places');
  return rows.sort((a, b) => (a.label === 'home' ? -1 : b.label === 'office' ? -1 : 0));
}

export async function savePlace(place) {
  return put('places', { ...place, createdAt: place.createdAt || new Date().toISOString() });
}

export async function deletePlace(id) {
  return remove('places', id);
}

export async function addRecent(place) {
  if (!place || !Number.isFinite(place.lat)) return;
  const id = place.id || `${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
  await put('recents', { id, name: place.name, lat: place.lat, lon: place.lon, type: place.type || 'place', usedAt: new Date().toISOString() });
  const rows = (await all('recents')).sort((a, b) => (a.usedAt < b.usedAt ? 1 : -1));
  for (const row of rows.slice(12)) await remove('recents', row.id);
}

export async function recents() {
  return (await all('recents')).sort((a, b) => (a.usedAt < b.usedAt ? 1 : -1));
}

/* ---------- report queue ---------- */
export async function queueReport(report) {
  return put('queue', {
    id: report.id || crypto.randomUUID(),
    kind: 'report',
    payload: report,
    state: 'pending',
    attempts: 0,
    createdAt: report.createdAt || new Date().toISOString()
  });
}

export async function queueVote(vote) {
  return put('votes', {
    id: vote.id || `${vote.reportId}:${vote.vote}`,
    kind: 'vote',
    payload: vote,
    state: 'pending',
    attempts: 0,
    createdAt: new Date().toISOString()
  });
}

export async function pendingItems() {
  const [queue, votes] = await Promise.all([all('queue'), all('votes')]);
  return { queue, votes, total: queue.length + votes.length };
}

export async function markSynced(store, id, remoteId) {
  const row = await get(store, id);
  if (!row) return;
  if (store === 'queue') {
    await put('queue', { ...row, state: 'synced', remoteId, syncedAt: new Date().toISOString() });
  } else {
    await remove(store, id);
  }
}

export async function markFailed(store, id, message) {
  const row = await get(store, id);
  if (!row) return;
  await put(store, { ...row, attempts: (row.attempts || 0) + 1, state: 'failed', error: String(message || '').slice(0, 200) });
}
