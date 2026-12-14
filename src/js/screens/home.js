import { getState, setState } from '../state.js';
import { navigate } from '../router.js';
import { showMap, initMap, setMode, resetNorth, zoomIn, zoomOut, locate, clearMarkers, showStops, showIncidents, showUserPosition, lastPosition, getMode, onMapStatus } from '../map.js';
import { loadDataset, datasetInfo, allStops, serviceAlerts } from '../transit.js';
import { permissionState, GEO, getPosition, permissionHelp, accuracyText, supported } from '../location.js';
import { savedPlaces, recents, addRecent } from '../storage.js';
import { fetchReports } from '../community.js';
import { mapModeSwitch, mapTools, alertStrip, datasetNotice } from '../components.js';
import { icon, esc, toast, modal, notice, emptyState } from '../ui.js';
import { t } from '../i18n.js';

let layers = { incidents: true, stops: true };
let incidentsCache = [];
let permission = GEO.PROMPT;

function nearestPlace(position) {
  if (!position) return null;
  let best = null;
  for (const stop of allStops()) {
    const dLat = (stop.lat - position.lat) * 111320;
    const dLon = (stop.lon - position.lon) * 111320 * Math.cos((position.lat * Math.PI) / 180);
    const distance = Math.hypot(dLat, dLon);
    if (!best || distance < best.distance) best = { stop, distance };
  }
  return best && best.distance < 600 ? best.stop : null;
}

function locationCard() {
  if (permission === GEO.GRANTED) return '';
  if (permission === GEO.DENIED) {
    return `<div class="loc-card">
      <div class="loc-head">${icon('lock')}<span>${esc(t('home.locationDeniedTitle'))}</span></div>
      <p>${esc(t('home.locationDeniedBody'))}</p>
      <div class="loc-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-loc-help>${esc(t('home.locationHelp'))}</button>
      </div>
    </div>`;
  }
  if (!supported()) {
    return `<div class="loc-card"><div class="loc-head">${icon('info')}<span>${esc(t('error.locationUnsupported'))}</span></div></div>`;
  }
  return `<div class="loc-card">
    <div class="loc-head">${icon('locate')}<span>${esc(t('home.locationCardTitle'))}</span></div>
    <p>${esc(t('home.locationCardBody'))}</p>
    <div class="loc-actions">
      <button type="button" class="btn btn-primary btn-sm" data-loc-enable>${esc(t('home.enableLocation'))}</button>
    </div>
  </div>`;
}

function sheetHtml(saved, recent, position) {
  const place = nearestPlace(position);
  const title = place?.name || (position ? t('home.currentLocation') : t('home.defaultArea'));
  let subtitle = t('home.locationOff');
  if (position) {
    const accuracy = accuracyText(position.accuracy);
    subtitle = accuracy ? `${t('home.locationOn')} · ${accuracy}` : t('home.locationOn');
  } else if (permission === GEO.DENIED) subtitle = t('home.locationDeniedTitle');
  else if (permission === GEO.GRANTED) subtitle = t('home.locating');

  const savedRows = [...saved, ...recent.filter((r) => !saved.some((s) => s.name === r.name))]
    .slice(0, 2)
    .map(
      (item) => `<button type="button" class="list-row" data-place="${esc(item.name)}" data-lat="${item.lat}" data-lon="${item.lon}">
        ${icon(item.label === 'home' ? 'home' : item.label === 'office' ? 'flag' : 'clock')}
        <span>${esc(item.name)}<span class="sub">${esc(item.label === 'home' ? t('profile.home') : item.label === 'office' ? t('profile.office') : t('profile.recent'))}</span></span>
        <span class="val">${icon('chevron')}</span>
      </button>`
    )
    .join('');

  return `
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="sheet-head">
      <div>
        <div class="place-title">${esc(title)}</div>
        <div class="place-sub">${esc(subtitle)}</div>
      </div>
    </div>
    ${locationCard()}
    <div class="chip-row mt-sm">
      <button type="button" class="chip" data-quick="stop">${icon('bus')} ${esc(t('home.quickStop'))}</button>
      <button type="button" class="chip" data-quick="hospital">${icon('plus')} ${esc(t('home.quickHospital'))}</button>
      <button type="button" class="chip" data-quick="market">${icon('flag')} ${esc(t('home.quickMarket'))}</button>
    </div>
    ${savedRows ? `<div class="section-title"><span>${esc(t('home.savedRecent'))}</span><button type="button" class="text-btn tiny" data-goto="saved">${esc(t('app.seeAll'))}</button></div><div class="list">${savedRows}</div>` : `<p class="hint-line">${esc(t('home.savedEmpty'))}</p>`}
    ${datasetNotice(datasetInfo())}
    <button type="button" class="btn btn-primary btn-block mt" id="homeFind">${esc(t('home.findRoute'))}</button>`;
}

function paintLayers(rows, position) {
  clearMarkers();
  if (layers.stops) {
    const stops = allStops();
    const anchor = position || { lat: 23.8103, lon: 90.4125 };
    const near = stops
      .map((s) => ({ ...s, d: Math.hypot((s.lat - anchor.lat) * 111, (s.lon - anchor.lon) * 102) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 16);
    if (near.length) showStops(near);
  }
  if (layers.incidents && rows.length) showIncidents(rows);
  if (position) showUserPosition(position);
}

export async function render(view) {
  view.classList.add('map-on');
  showMap();
  initMap();

  onMapStatus((status, detail) => {
    const el = document.getElementById('mapStatus');
    if (!el) return;
    if (status === 'fallback') el.textContent = detail || t('home.mapOffline');
    else if (status === 'unconfigured') el.textContent = t('home.mapMissing');
    else el.textContent = getState().online ? t('data.mapProvider') : t('app.offline');
  });

  await loadDataset();
  let position = lastPosition();
  const [saved, recent, reportResult] = await Promise.all([
    savedPlaces(),
    recents(),
    fetchReports({ lat: position?.lat, lon: position?.lon, limit: 12 }).catch(() => ({ rows: [] }))
  ]);
  incidentsCache = reportResult.rows || [];
  permission = await permissionState();

  if (permission === GEO.GRANTED && !position) {
    getPosition({ timeout: 9000 })
      .then((pos) => {
        position = pos;
        setState({ position: pos });
        showUserPosition(pos, { center: true });
        const sheet = document.querySelector('#homeSheet');
        if (sheet) {
          sheet.innerHTML = sheetHtml(saved, recent, pos);
          bindSheet(sheet, view, saved, recent);
        }
        paintLayers(incidentsCache, pos);
      })
      .catch(() => {});
  }

  const alert = serviceAlerts()[0];
  view.innerHTML = `<section class="map-screen" aria-label="${esc(t('tab.home'))}">
    ${mapModeSwitch(getMode())}
    ${alert ? alertStrip(alert.title) : alertStrip('')}
    ${mapTools()}
    <div class="map-status" id="mapStatus">${esc(getState().online ? t('data.mapProvider') : t('app.offline'))}</div>
    <div class="sheet" id="homeSheet">${sheetHtml(saved, recent, position)}</div>
  </section>`;

  paintLayers(incidentsCache, position);
  bindSheet(view.querySelector('#homeSheet'), view, saved, recent);

  view.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      const result = setMode(button.dataset.mode);
      if (!result.ok) {
        toast(result.reason, 'bad');
      }
      view.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === getMode())));
      setState({ mapMode: getMode() });
    });
  });

  const rerenderSheet = async (pos) => {
    const [savedNow, recentNow] = await Promise.all([savedPlaces(), recents()]);
    const sheet = view.querySelector('#homeSheet');
    if (!sheet) return;
    sheet.innerHTML = sheetHtml(savedNow, recentNow, pos);
    bindSheet(sheet, view, savedNow, recentNow);
  };

  async function enableLocation(button) {
    if (button) button.disabled = true;
    try {
      const pos = await locate({ center: true });
      permission = GEO.GRANTED;
      setState({ position: pos });
      showUserPosition(pos, { center: true });
      await rerenderSheet(pos);
      paintLayers(incidentsCache, pos);
      toast(t('home.locationGranted'), 'good');
    } catch (err) {
      permission = err.code === GEO.DENIED ? GEO.DENIED : GEO.UNAVAILABLE;
      await rerenderSheet(lastPosition());
      toast(err.message || t('error.locationUnavailable'), 'bad');
    }
  }

  view.querySelector('[data-tool="compass"]')?.addEventListener('click', resetNorth);
  view.querySelector('[data-tool="zoom-in"]')?.addEventListener('click', zoomIn);
  view.querySelector('[data-tool="zoom-out"]')?.addEventListener('click', zoomOut);
  view.querySelector('[data-tool="locate"]')?.addEventListener('click', (event) => enableLocation(event.currentTarget));
  view.querySelector('[data-tool="layers"]')?.addEventListener('click', async () => {
    await modal({
      title: t('home.layersTitle'),
      body: `<div class="stack-sm">
        <label class="list-row"><span>${esc(t('home.layerIncidents'))}</span><input type="checkbox" id="lyInc" class="right" ${layers.incidents ? 'checked' : ''}></label>
        <label class="list-row"><span>${esc(t('home.layerStops'))}</span><input type="checkbox" id="lyStop" class="right" ${layers.stops ? 'checked' : ''}></label>
      </div>`,
      confirmText: t('app.apply')
    });
    layers.incidents = !!document.querySelector('#lyInc')?.checked;
    layers.stops = !!document.querySelector('#lyStop')?.checked;
    paintLayers(incidentsCache, lastPosition());
  });

  view.querySelector('#homeSheet')?.addEventListener('click', (event) => {
    if (event.target.closest('[data-loc-enable]')) {
      enableLocation(event.target.closest('[data-loc-enable]'));
    }
    if (event.target.closest('[data-loc-help]')) {
      modal({ title: t('home.locationDeniedTitle'), body: `<p>${esc(permissionHelp())}</p>`, confirmText: t('app.done'), cancelText: '' });
    }
  });

  function bindSheet(sheet, root, savedNow, recentNow) {
    if (!sheet) return;
    sheet.querySelector('#homeFind')?.addEventListener('click', () => navigate('navigation'));
    sheet.querySelector('[data-goto="saved"]')?.addEventListener('click', () => navigate('saved'));
    sheet.querySelectorAll('[data-place]').forEach((button) => {
      button.addEventListener('click', () => {
        const place = { name: button.dataset.place, lat: Number(button.dataset.lat), lon: Number(button.dataset.lon) };
        addRecent(place);
        setState({ to: place });
        navigate('navigation');
      });
    });
    sheet.querySelectorAll('[data-quick]').forEach((button) => {
      const map = { stop: ['stop'], hospital: ['hospital'], market: ['market'] };
      navigate('search', { target: 'to', types: map[button.dataset.quick] || null });
    });
  }
}

export { emptyState, notice };
