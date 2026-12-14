import { api, ApiError } from './api.js';
import { cacheGet, cacheSet } from './storage.js';
import { planJourneys } from '../../shared/routing-engine.js';
import { getState } from './state.js';
import { t } from './i18n.js';

const CACHE_ID = 'transit';
let memory = null;
let currentSource = 'bundled';
let currentUpdatedAt = null;
let refreshing = null;
const listeners = new Set();

/** Called after a background refresh replaces the dataset. */
export function onDatasetChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  listeners.forEach((fn) => {
    try {
      fn(datasetInfo());
    } catch {
      /* a listener must never break data loading */
    }
  });
}

const TYPE_KEYS = {
  stop: 'type.stop',
  area: 'type.area',
  hospital: 'type.hospital',
  market: 'type.market',
  landmark: 'type.landmark',
  office: 'type.office',
  road: 'type.road',
  place: 'type.place'
};

export function typeLabel(type) {
  return t(TYPE_KEYS[type] || 'type.place');
}

function normalise(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function prepare(data) {
  const stops = (data?.stops || []).map((stop) => ({ ...stop, entryType: 'stop' }));
  const places = (data?.places || []).map((place) => ({ ...place, entryType: place.type || 'place' }));
  const entries = [...stops, ...places].map((item) => ({
    id: item.id,
    name: item.name,
    nameEn: item.nameEn || '',
    aliases: item.aliases || [],
    lat: Number(item.lat),
    lon: Number(item.lon),
    type: item.entryType,
    search: normalise([item.name, item.nameEn, ...(item.aliases || [])].join(' '))
  }));
  return {
    version: data?.version || null,
    area: data?.area || null,
    updatedAt: data?.updatedAt || null,
    notice: data?.notice || null,
    stops,
    places,
    routes: data?.routes || [],
    serviceAlerts: data?.serviceAlerts || [],
    entries
  };
}

const EMPTY = prepare({});

function adopt(dataset, source) {
  memory = prepare(dataset);
  currentSource = source;
  currentUpdatedAt = new Date().toISOString();
  return memory;
}

async function fetchRemote() {
  if (!api.configured || !getState().online) return null;
  const remote = await api.transit();
  if (!remote || !Array.isArray(remote.stops)) return null;
  await cacheSet(CACHE_ID, remote, { version: remote.version || null }).catch(() => {});
  return remote;
}

/** Fetch fresh records once, in the background, without blocking the screen. */
function refreshInBackground() {
  if (refreshing) return refreshing;
  if (!api.configured || !getState().online) return null;
  refreshing = fetchRemote()
    .then((remote) => {
      if (!remote) return;
      adopt(remote, 'api');
      notify();
    })
    .catch(() => {
      /* keep the cached dataset; the caller shows the last sync time */
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * Data lifecycle: cached records first, then a fresh fetch when online.
 * Cached content shows immediately and is never replaced by invented data.
 */
export async function loadDataset({ force = false } = {}) {
  if (memory && !force) {
    refreshInBackground();
    return { data: memory, source: currentSource };
  }

  if (force) {
    const remote = await fetchRemote().catch(() => null);
    if (remote) return { data: adopt(remote, 'api'), source: currentSource };
  }

  const cached = await cacheGet(CACHE_ID);
  if (cached && Array.isArray(cached.stops)) {
    adopt(cached, 'cache');
    refreshInBackground();
    return { data: memory, source: currentSource };
  }

  try {
    const res = await fetch('/data/transit.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('dataset unavailable');
    const bundled = await res.json();
    adopt(bundled, 'bundled');
    await cacheSet(CACHE_ID, bundled, { version: bundled.version || null }).catch(() => {});
    refreshInBackground();
    return { data: memory, source: currentSource };
  } catch {
    memory = EMPTY;
    currentSource = 'none';
    currentUpdatedAt = null;
    return { data: memory, source: currentSource };
  }
}

export function currentDataset() {
  return memory;
}

export async function refreshDataset() {
  return loadDataset({ force: true });
}

export function datasetInfo() {
  const routes = memory?.routes || [];
  return {
    count: routes.length,
    version: memory?.version || null,
    updatedAt: memory?.updatedAt || null,
    syncedAt: currentUpdatedAt,
    area: memory?.area || null,
    source: currentSource,
    hasData: routes.length > 0,
    verifiedAll: routes.length > 0 && routes.every((route) => route.verified === true),
    verifiedCount: routes.filter((route) => route.verified === true).length
  };
}

function score(entry, term) {
  const name = normalise(entry.name);
  const nameEn = normalise(entry.nameEn);
  if (name === term || nameEn === term) return 100;
  if (name.startsWith(term) || nameEn.startsWith(term)) return 80;
  if (entry.search.includes(term)) return 45;
  return 0;
}

/** Search stops, places, roads and addresses in the loaded dataset. */
export async function searchPlaces(query, { limit = 12, types = null } = {}) {
  const { data } = await loadDataset();
  const term = normalise(query);
  if (!term) return [];
  const words = term.split(' ').filter(Boolean);
  const results = [];
  for (const entry of data.entries) {
    if (types && types.length && !types.includes(entry.type)) continue;
    let total = 0;
    for (const word of words) {
      const part = score(entry, word);
      if (!part) {
        total = 0;
        break;
      }
      total += part;
    }
    if (total > 0) results.push({ ...entry, score: total });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function browsePlaces({ types = null, limit = 24 } = {}) {
  const { data } = await loadDataset();
  return data.entries
    .filter((entry) => !types || !types.length || types.includes(entry.type))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function defaultOrigin() {
  const { position } = getState();
  if (position) return { name: t('nav.myLocation'), lat: position.lat, lon: position.lon, type: 'gps' };
  return null;
}

/** Plan journeys with the API when available, otherwise locally. */
export async function planRoutes({ from, to, criterion = 'cheapest', modes = [] } = {}) {
  if (!from || !to) return { journeys: [], source: 'none' };
  if (api.configured && getState().online) {
    try {
      const payload = await api.plan({
        from: { name: from.name, lat: from.lat, lon: from.lon },
        to: { name: to.name, lat: to.lat, lon: to.lon },
        criterion,
        modes
      });
      if (Array.isArray(payload?.journeys)) return { journeys: payload.journeys, source: 'api' };
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
    }
  }
  const { data } = await loadDataset();
  return { journeys: planJourneys({ data, from, to, criterion, modes }), source: 'local' };
}

export function getStopById(id) {
  if (!id || !memory) return null;
  return memory.stops.find((stop) => stop.id === id) || null;
}

export function allStops() {
  return memory?.stops || [];
}

export function serviceAlerts() {
  return memory?.serviceAlerts || [];
}
