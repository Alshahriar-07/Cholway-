/**
 * Public geographic data from OpenStreetMap.
 *
 * Only OpenStreetMap contributors' data is used here, through the public
 * Overpass API. The data is openly licensed (ODbL), is cached in IndexedDB,
 * and is always labelled as unverified: OpenStreetMap does not confirm that a
 * stop is in service, and this app never claims that it does.
 *
 * Rules kept by this module:
 * - One small query per area, no polling, no bulk downloads.
 * - Coordinates and names are validated before they are stored or shown.
 * - Every record carries its source and the time it was fetched.
 * - Failures keep the previous cache and never fall back to invented data.
 */
import { cacheGet, cacheSet } from './storage.js';
import { getState } from './state.js';

// Public Overpass instances, tried in order. If one refuses or fails, the next
// is tried once. No retry loop, so a refused host is not hammered.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const NOMINATIM_MIN_GAP_MS = 1100;
const CACHE_ID = 'osmNearbyStops';
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SAME_AREA_METERS = 600;
const MAX_RADIUS_METERS = 3000;
const DEFAULT_RADIUS_METERS = 1200;
const REQUEST_TIMEOUT_MS = 12000;
let lastNominatimAt = 0;
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function haversine(a, b) {
  if (!a || !b) return null;
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

function validPoint(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && lat !== 0 && Math.abs(lon) <= 180 && lon !== 0;
}

function cleanText(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function stopKind(tags = {}) {
  if (tags.railway === 'station' || tags.railway === 'halt') return 'rail';
  if (tags.highway === 'bus_stop' || tags.public_transport === 'platform') return 'bus';
  return 'stop';
}

/** Convert one Overpass element into a validated record, or null. */
function toRecord(element, origin) {
  if (!element || (element.type !== 'node' && element.type !== 'way' && element.type !== 'relation')) return null;
  const lat = Number(element.lat ?? element.center?.lat);
  const lon = Number(element.lon ?? element.center?.lon);
  if (!validPoint(lat, lon)) return null;
  const tags = element.tags || {};
  const name = cleanText(tags['name:en']) || cleanText(tags.name) || cleanText(tags['name:bn']);
  if (!name) return null;
  const id = `osm:${element.type}/${element.id}`;
  return {
    id,
    name,
    lat,
    lon,
    type: 'stop',
    kind: stopKind(tags),
    operator: cleanText(tags.operator) || null,
    ref: cleanText(tags.ref) || null,
    distance: origin ? haversine(origin, { lat, lon }) : null,
    source: 'OpenStreetMap',
    sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    license: 'ODbL-1.0',
    verified: false
  };
}

function buildQuery(lat, lon, radius) {
  const around = `(around:${Math.round(radius)},${lat.toFixed(5)},${lon.toFixed(5)})`;
  return `[out:json][timeout:10];(
node["highway"="bus_stop"]${around};
node["public_transport"="platform"]${around};
node["railway"="station"]${around};
way["highway"="bus_stop"]${around};
way["public_transport"="platform"]${around};
);out center 60;`;
}

export function publicDataAvailable() {
  return getState().online && typeof fetch === 'function';
}

function isFresh(entry, at = Date.now()) {
  return Boolean(entry?.updatedAt) && at - new Date(entry.updatedAt).getTime() < CACHE_MAX_AGE_MS;
}

/**
 * Nearby public transport stops from OpenStreetMap.
 * Resolves with `{ rows, source, updatedAt, attribution, stale }`.
 * `source` is 'osm', 'cache' or 'none'. Rows are always unverified.
 */
export async function nearbyPublicStops({ lat, lon, radius = DEFAULT_RADIUS_METERS, force = false, signal = null } = {}) {
  if (!validPoint(lat, lon)) {
    return { rows: [], source: 'none', updatedAt: null, attribution: OSM_ATTRIBUTION, stale: false };
  }
  const origin = { lat, lon };
  const safeRadius = Math.min(Math.max(Number(radius) || DEFAULT_RADIUS_METERS, 200), MAX_RADIUS_METERS);

  let cached = null;
  try {
    cached = await cacheGet(CACHE_ID);
  } catch {
    cached = null;
  }
  const cachedCenter = cached?.center;
  const sameArea = Boolean(cachedCenter) && (haversine(origin, cachedCenter) ?? 1e9) < SAME_AREA_METERS;
  const cachedRows = (Array.isArray(cached?.rows) ? cached.rows : []).filter((row) => validPoint(row.lat, row.lon));

  if (cached && sameArea && !force && isFresh(cached)) {
    return {
      rows: cachedRows,
      source: 'cache',
      updatedAt: cached.updatedAt || null,
      attribution: OSM_ATTRIBUTION,
      stale: false
    };
  }

  if (!publicDataAvailable() || typeof AbortController === 'undefined') {
    return {
      rows: cacheRows(cachedRows, origin),
      source: cachedRows.length ? 'cache' : 'none',
      updatedAt: cached?.updatedAt || null,
      attribution: OSM_ATTRIBUTION,
      stale: Boolean(cachedRows.length)
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', forwardAbort, { once: true });
  }
  try {
    const payload = await queryOverpass(origin, safeRadius, controller.signal);
    const seen = new Set();
    const rows = (Array.isArray(payload?.elements) ? payload.elements : [])
      .map((element) => toRecord(element, origin))
      .filter((row) => {
        if (!row || seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      })
      .sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9))
      .slice(0, 40);

    const updatedAt = new Date().toISOString();
    await cacheSet(CACHE_ID, { rows, center: origin, radius: safeRadius, updatedAt, attribution: OSM_ATTRIBUTION }).catch(() => {});
    return { rows, source: 'osm', updatedAt, attribution: OSM_ATTRIBUTION, stale: false };
  } catch (err) {
    if (controller.signal.aborted && signal?.aborted) throw err;
    // Keep what we already had. Never invent a stop.
    return {
      rows: cacheRows(cachedRows, origin),
      source: cachedRows.length ? 'cache' : 'none',
      updatedAt: cached?.updatedAt || null,
      attribution: OSM_ATTRIBUTION,
      stale: Boolean(cachedRows.length)
    };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

/** Try each public Overpass instance once. Throws when all refuse. */
async function queryOverpass(origin, radius, signal) {
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: `data=${encodeURIComponent(buildQuery(origin.lat, origin.lon, radius))}`,
        signal
      });
      if (!res.ok) throw new Error(`overpass-${res.status}`);
      const text = await res.text();
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error('overpass-not-json');
      }
      if (!payload || !Array.isArray(payload.elements)) throw new Error('overpass-bad-payload');
      return payload;
    } catch (err) {
      lastError = err;
      if (signal.aborted) break;
    }
  }
  throw lastError || new Error('overpass-unavailable');
}

/**
 * OpenStreetMap place search through Nominatim, for places that the local
 * dataset does not contain. One request at a time, at most about one per
 * second, cached for offline use. Results are unverified.
 */
export async function searchPublicPlaces(query, { limit = 8, near = null, signal = null, language = 'en' } = {}) {
  const term = cleanText(query);
  const empty = { rows: [], source: 'none', updatedAt: null, attribution: OSM_ATTRIBUTION, stale: false };
  if (term.length < 3) return empty;
  if (signal?.aborted) throw new DOMException('Search cancelled', 'AbortError');
  const bias = near && validPoint(Number(near.lat), Number(near.lon)) ? near : null;
  const biasKey = bias ? `${bias.lat.toFixed(1)},${bias.lon.toFixed(1)}` : 'none';
  const locale = language === 'bn' ? 'bn,en' : 'en,bn';
  const cacheId = `osmSearch:${term.toLowerCase()}:${biasKey}:${locale}`;
  let cached = null;
  try {
    cached = await cacheGet(cacheId);
  } catch {
    cached = null;
  }
  if (cached && isFresh(cached, Date.now())) {
    return { rows: cached.rows || [], source: 'cache', updatedAt: cached.updatedAt, attribution: OSM_ATTRIBUTION, stale: false };
  }
  if (!publicDataAvailable()) {
    return cached ? { rows: cached.rows || [], source: 'cache', updatedAt: cached.updatedAt, attribution: OSM_ATTRIBUTION, stale: true } : empty;
  }

  const wait = NOMINATIM_MIN_GAP_MS - (Date.now() - lastNominatimAt);
  if (wait > 0) await sleep(wait);
  if (signal?.aborted) throw new DOMException('Search cancelled', 'AbortError');
  lastNominatimAt = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', forwardAbort, { once: true });
  }
  try {
    const box = bias
      ? `&viewbox=${(bias.lon - 0.7).toFixed(4)},${(bias.lat + 0.7).toFixed(4)},${(bias.lon + 0.7).toFixed(4)},${(bias.lat - 0.7).toFixed(4)}&bounded=0`
      : '';
    const url = `${NOMINATIM_ENDPOINT}?format=jsonv2&addressdetails=1&limit=${Math.min(Math.max(limit, 1), 10)}&accept-language=${encodeURIComponent(locale)}&countrycodes=bd${box}&q=${encodeURIComponent(term)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    if (!res.ok) throw new Error(`nominatim-${res.status}`);
    const payload = await res.json();
    const rows = (Array.isArray(payload) ? payload : [])
      .map((row) => toPlace(row))
      .filter(Boolean)
      .slice(0, limit);
    const updatedAt = new Date().toISOString();
    await cacheSet(cacheId, { rows, query: term, updatedAt, attribution: OSM_ATTRIBUTION }).catch(() => {});
    return { rows, source: 'osm', updatedAt, attribution: OSM_ATTRIBUTION, stale: false };
  } catch (err) {
    if (controller.signal.aborted && signal?.aborted) throw err;
    return cached ? { rows: cached.rows || [], source: 'cache', updatedAt: cached.updatedAt, attribution: OSM_ATTRIBUTION, stale: true } : empty;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

function toPlace(row) {
  const lat = Number(row?.lat);
  const lon = Number(row?.lon);
  if (!validPoint(lat, lon)) return null;
  const display = cleanText(row.display_name);
  const name = cleanText(row.name) || display.split(',')[0] || '';
  if (!name) return null;
  const osmType = cleanText(row.osm_type) || 'node';
  return {
    id: `osm:${osmType}/${row.osm_id}`,
    name,
    lat,
    lon,
    type: 'place',
    kind: cleanText(row.category) || 'place',
    address: display || null,
    source: 'OpenStreetMap',
    sourceUrl: `https://www.openstreetmap.org/${osmType}/${row.osm_id}`,
    license: 'ODbL-1.0',
    verified: false
  };
}

function cacheRows(rows, origin) {
  return rows
    .map((row) => ({ ...row, distance: haversine(origin, row) }))
    .sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
}

/** Last successful OpenStreetMap fetch, for the "last updated" line. */
export async function publicDataStatus() {
  try {
    const cached = await cacheGet(CACHE_ID);
    if (!cached?.updatedAt) return null;
    return { updatedAt: cached.updatedAt, count: Array.isArray(cached.rows) ? cached.rows.length : 0, attribution: OSM_ATTRIBUTION };
  } catch {
    return null;
  }
}
