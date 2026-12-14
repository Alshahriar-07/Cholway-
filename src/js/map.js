import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CONFIG, mapConfigured, satelliteConfigured } from './config.js';
import { getPosition, watchPosition } from './location.js';
import { t } from './i18n.js';
import { esc } from './ui.js';

const FALLBACK_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'fallback-bg', type: 'background', paint: { 'background-color': '#ECEBE6' } }]
};

const DEFAULT_CENTER = [90.4125, 23.8103]; // Dhaka, a neutral starting view — not a device position

let map = null;
let ready = false;
let fallback = false;
let mapState = 'unconfigured'; // ready | fallback | unconfigured | error
let mode = 'simple';
let markers = [];
let stopWatcher = null;
let currentPosition = null;
let statusListener = () => {};
let resizeObserver = null;

export function onMapStatus(fn) {
  statusListener = fn;
}
function report(status, detail = '') {
  mapState = status;
  statusListener(status, detail);
}

export function initMap() {
  const container = document.getElementById('map');
  if (!container) return null;
  if (map) return map;

  if (!mapConfigured) {
    mapState = 'unconfigured';
    container.innerHTML = `<div class="map-unavailable">
      <strong>${esc(t('home.mapMissing'))}</strong>
      <span>${esc(t('home.mapMissingHint'))}</span>
    </div>`;
    report('unconfigured');
    return null;
  }

  try {
    map = new maplibregl.Map({
      container,
      style: CONFIG.mapStyleUrl,
      center: DEFAULT_CENTER,
      zoom: 11.6,
      minZoom: 3,
      maxZoom: 19,
      attributionControl: true,
      keyboard: true,
      dragPan: true,
      scrollZoom: true,
      doubleClickZoom: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchZoomRotate: true,
      touchPitch: false,
      cooperativeGestures: false,
      fadeDuration: 120
    });
    map.touchZoomRotate.disableRotation();
    const canvas = map.getCanvas();
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Map. Use arrow keys to pan, plus and minus to zoom.');

    map.on('load', () => {
      ready = true;
      report('ready');
    });
    map.on('error', (event) => {
      const message = String(event?.error?.message || '').toLowerCase();
      if (!fallback && (message.includes('style') || message.includes('sprite') || message.includes('glyph') || message.includes('fetch'))) {
        fallback = true;
        try {
          map.setStyle(FALLBACK_STYLE);
        } catch {
          /* keep the empty map */
        }
        report('fallback', t('home.mapOffline'));
      }
    });
    map.on('move', () => {
      const center = map.getCenter();
      if (!container) return;
      container.dataset.center = `${center.lng.toFixed(5)},${center.lat.toFixed(5)}`;
      container.dataset.zoom = map.getZoom().toFixed(2);
      container.dataset.bearing = map.getBearing().toFixed(0);
    });

    if (typeof ResizeObserver !== 'undefined' && !resizeObserver) {
      resizeObserver = new ResizeObserver(() => map?.resize());
      resizeObserver.observe(container);
    }
    return map;
  } catch {
    mapState = 'error';
    report('error', t('error.mapTiles'));
    return null;
  }
}

export function showMap() {
  const layer = document.getElementById('mapLayer');
  if (layer) layer.hidden = false;
  initMap();
  requestAnimationFrame(() => map?.resize());
}

export function hideMap() {
  const layer = document.getElementById('mapLayer');
  if (layer) layer.hidden = true;
}

export function mapStatus() {
  return mapState;
}
export function isFallback() {
  return fallback;
}
export function getMode() {
  return mode;
}
export function mapReady() {
  return Boolean(map && ready);
}

export function zoomIn() {
  map?.zoomIn({ duration: 200 });
}
export function zoomOut() {
  map?.zoomOut({ duration: 200 });
}

export function setMode(next) {
  if (!map) return { ok: false, reason: t('home.mapMissing') };
  if (next === 'satellite') {
    if (!satelliteConfigured) {
      mode = map.getStyle()?.name === 'satellite' ? 'simple' : mode;
      return { ok: false, reason: t('home.satelliteUnavailable') };
    }
    map.setStyle(CONFIG.satelliteStyleUrl);
    map.easeTo({ pitch: 0, bearing: 0, duration: 280 });
    mode = 'satellite';
    return { ok: true };
  }
  if (next === '3d') {
    if (fallback) return { ok: false, reason: t('home.mapOffline') };
    map.easeTo({ pitch: 55, bearing: -16, duration: 380 });
    if (CONFIG.terrainSourceUrl) {
      try {
        if (!map.getSource('terrain')) {
          map.addSource('terrain', { type: 'raster-dem', url: CONFIG.terrainSourceUrl, tileSize: 256 });
        }
        map.setTerrain({ source: 'terrain', exaggeration: 1.1 });
      } catch {
        /* terrain optional */
      }
    }
    mode = '3d';
    return { ok: true };
  }
  if (map.getTerrain && map.getTerrain()) map.setTerrain(null);
  if (mapConfigured) map.setStyle(CONFIG.mapStyleUrl);
  map.easeTo({ pitch: 0, bearing: 0, duration: 300 });
  mode = 'simple';
  return { ok: true };
}

export function resetNorth() {
  map?.easeTo({ bearing: 0, pitch: mode === '3d' ? 55 : 0, duration: 240 });
}

export function flyTo(lat, lon, zoom = 15) {
  if (!map || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
  map.flyTo({ center: [lon, lat], zoom, duration: 650 });
}

export function clearMarkers() {
  markers.forEach((marker) => marker.remove());
  markers = [];
}

function addMarker(lat, lon, className, label) {
  if (!map || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const el = document.createElement('div');
  el.className = className;
  if (label) el.setAttribute('aria-label', label);
  const marker = new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map);
  markers.push(marker);
  return marker;
}

export function showUserPosition(position, { center = false } = {}) {
  if (!position) return;
  currentPosition = position;
  addMarker(position.lat, position.lon, 'mk-user', t('home.currentLocation'));
  if (center && map) map.easeTo({ center: [position.lon, position.lat], zoom: Math.max(map.getZoom(), 14), duration: 550 });
}

export function showStops(stops = [], { limit = 40 } = {}) {
  if (!map) return;
  stops.slice(0, limit).forEach((stop) => {
    if (!Number.isFinite(Number(stop.lat))) return;
    addMarker(Number(stop.lat), Number(stop.lon), 'mk-stop', stop.name);
  });
}

export function showIncidents(rows = []) {
  if (!map) return;
  rows.slice(0, 40).forEach((row) => {
    if (row.lat == null || row.lon == null) return;
    addMarker(Number(row.lat), Number(row.lon), 'mk-incident', row.description || '');
  });
}

function journeyCoords(journey, stopById, from, to) {
  const coords = [];
  const push = (lat, lon) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const last = coords[coords.length - 1];
    if (last && last[0] === lon && last[1] === lat) return;
    coords.push([lon, lat]);
  };
  if (from) push(from.lat, from.lon);
  for (const leg of journey.legs || []) {
    if (leg.mode === 'walk') continue;
    const board = stopById(leg.boardStopId);
    const exit = stopById(leg.exitStopId);
    if (board) push(board.lat, board.lon);
    if (exit) push(exit.lat, exit.lon);
  }
  if (to) push(to.lat, to.lon);
  return coords;
}

export function showJourney(journey, stopById = () => null) {
  clearMarkers();
  if (!journey || !map) return;
  const from = journey.fromPoint;
  const to = journey.toPoint;
  const coords = journeyCoords(journey, stopById, from, to);

  for (const leg of journey.legs || []) {
    if (leg.mode === 'walk') continue;
    const board = stopById(leg.boardStopId);
    const exit = stopById(leg.exitStopId);
    if (board) addMarker(Number(board.lat), Number(board.lon), 'mk-stop', board.name);
    if (exit) addMarker(Number(exit.lat), Number(exit.lon), 'mk-stop', exit.name);
  }
  if (from) addMarker(from.lat, from.lon, 'mk-origin', t('nav.origin'));
  if (to) addMarker(to.lat, to.lon, 'mk-dest', t('nav.dest'));
  if (currentPosition) addMarker(currentPosition.lat, currentPosition.lon, 'mk-user', t('home.currentLocation'));

  if (coords.length < 2 || fallback) {
    if (coords.length) fitCoords(coords);
    return;
  }
  const geojson = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } };
  const apply = () => {
    try {
      if (!map.getSource('cholway-journey')) {
        map.addSource('cholway-journey', { type: 'geojson', data: geojson });
        map.addLayer({ id: 'journey-casing', type: 'line', source: 'cholway-journey', paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 } });
        map.addLayer({ id: 'journey-line', type: 'line', source: 'cholway-journey', paint: { 'line-color': '#F36523', 'line-width': 4 } });
      } else {
        map.getSource('cholway-journey').setData(geojson);
      }
      fitCoords(coords);
    } catch {
      /* style changed while drawing */
    }
  };
  if (ready) apply();
  else map.once('load', apply);
}

export function clearJourney() {
  if (!map) return;
  try {
    for (const id of ['journey-line', 'journey-casing']) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource('cholway-journey')) map.removeSource('cholway-journey');
  } catch {
    /* ignore */
  }
}

export function fitCoords(coords) {
  if (!map || !coords?.length) return;
  if (coords.length === 1) {
    map.easeTo({ center: coords[0], zoom: 14.5, duration: 550 });
    return;
  }
  const bounds = coords.reduce((box, coord) => box.extend(coord), new maplibregl.LngLatBounds(coords[0], coords[0]));
  const bottom = Math.round(Math.min(400, Math.max(160, window.innerHeight * 0.4)));
  map.fitBounds(bounds, { padding: { top: 110, bottom, left: 32, right: 32 }, maxZoom: 15, duration: 600 });
}

export function setPitchForNavigation() {
  map?.easeTo({ pitch: 58, bearing: map.getBearing(), duration: 420 });
}

/** Ask for one real device position. Must be called from a user gesture. */
export function locate({ center = true, zoom = 15 } = {}) {
  return getPosition().then((position) => {
    currentPosition = position;
    if (center) flyTo(position.lat, position.lon, zoom);
    return position;
  });
}

export function startWatch(onUpdate, onError) {
  if (stopWatcher) stopWatcher();
  stopWatcher = watchPosition(
    (position) => {
      currentPosition = position;
      onUpdate?.(position);
    },
    (err) => onError?.(err)
  );
  return stopWatcher;
}

export function stopWatch() {
  if (stopWatcher) stopWatcher();
  stopWatcher = null;
}

export function lastPosition() {
  return currentPosition;
}
