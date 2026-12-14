import { getState, setState } from '../state.js';
import { navigate } from '../router.js';
import { showMap, initMap, setMode, resetNorth, zoomIn, zoomOut, locate, clearMarkers, showStops, showIncidents, showUserPosition, lastPosition, getMode } from '../map.js';
import { loadDataset, datasetInfo, allStops, serviceAlerts } from '../transit.js';
import { permissionState, onPermissionChange, insecureOrigin, GEO, permissionHelp, accuracyText, supported } from '../location.js';
import { savedPlaces, recents, addRecent } from '../storage.js';
import { fetchReports } from '../community.js';
import { mapModeSwitch, mapTools, alertStrip, datasetNotice } from '../components.js';
import { icon, esc, toast, modal, notice, emptyState } from '../ui.js';
import { createSheet } from '../sheet.js';
import { t } from '../i18n.js';

let layers = { incidents: true, stops: true };
let incidentsCache = [];
let permission = GEO.PROMPT;
let sheetController = null;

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

/** One short line that says what the location state is right now. */
function locationLine(position) {
  if (position) {
    const accuracy = accuracyText(position.accuracy);
    return accuracy ? `${t('home.locationOn')} · ${accuracy}` : t('home.locationOn');
  }
  if (permission === GEO.INSECURE) return t('home.insecureTitle');
  if (permission === GEO.DENIED) return t('home.locationDeniedTitle');
  if (permission === GEO.UNSUPPORTED) return t('error.locationUnsupported');
  if (permission === GEO.GRANTED) return t('home.locating');
  return t('home.locationOff');
}

function locationCard() {
  if (permission === GEO.GRANTED) return '';
  if (permission === GEO.INSECURE) {
    return `<div class="loc-card">
      <div class="loc-head">${icon('lock')}<span>${esc(t('home.insecureTitle'))}</span></div>
      <p>${esc(t('home.insecureBody'))}</p>
      <div class="loc-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-loc-help>${esc(t('home.locationHelp'))}</button>
      </div>
    </div>`;
  }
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
  return `<div class="loc-card loc-card--inline">
    <div class="grow">
      <div class="loc-head">${icon('locate')}<span>${esc(t('home.locationCardTitle'))}</span></div>
      <p>${esc(t('home.locationCardBody'))}</p>
    </div>
    <button type="button" class="btn btn-primary btn-sm" data-loc-enable>${esc(t('home.enableLocation'))}</button>
  </div>`;
}

function placeTitle(position) {
  const place = nearestPlace(position);
  if (place?.name) return place.name;
  if (position) return t('home.currentLocation');
  return t('home.defaultArea');
}

function savedRows(saved, recent) {
  return [...saved, ...recent.filter((r) => !saved.some((s) => s.name === r.name))]
    .slice(0, 4)
    .map(
      (item) => `<button type="button" class="list-row" data-place="${esc(item.name)}" data-lat="${item.lat}" data-lon="${item.lon}">
        ${icon(item.label === 'home' ? 'home' : item.label === 'office' ? 'flag' : 'clock')}
        <span>${esc(item.name)}<span class="sub">${esc(item.label === 'home' ? t('profile.home') : item.label === 'office' ? t('profile.office') : t('profile.recent'))}</span></span>
        <span class="val">${icon('chevron')}</span>
      </button>`
    )
    .join('');
}

/** The always-visible part of the sheet: title, status, quick actions. */
function gripHtml(position) {
  return `
    <button type="button" class="sheet-handle-btn" data-sheet-toggle aria-expanded="false" aria-controls="sheetBody" aria-label="${esc(t('home.sheetExpand'))}">
      <span class="sheet-handle" aria-hidden="true"></span>
    </button>
    <div class="sheet-head">
      <div class="grow">
        <div class="place-title" id="sheetTitle">${esc(placeTitle(position))}</div>
        <div class="place-sub" id="sheetSub">${esc(locationLine(position))}</div>
      </div>
      <span class="sheet-chev" aria-hidden="true">${icon('chevron-down', '', 18)}</span>
    </div>
    <div class="chip-row sheet-quick">
      <button type="button" class="chip" data-quick="stop">${icon('bus')} ${esc(t('home.quickStop'))}</button>
      <button type="button" class="chip" data-quick="hospital">${icon('hospital')} ${esc(t('home.quickHospital'))}</button>
      <button type="button" class="chip" data-quick="market">${icon('flag')} ${esc(t('home.quickMarket'))}</button>
    </div>`;
}

/** The scrollable part, shown when the sheet is expanded. */
function bodyHtml(saved, recent, position) {
  const rows = savedRows(saved, recent);
  return `
    ${locationCard()}
    ${rows
      ? `<div class="section-title"><span>${esc(t('home.savedRecent'))}</span><button type="button" class="text-btn tiny" data-goto="saved">${esc(t('app.seeAll'))}</button></div><div class="list">${rows}</div>`
      : `<div class="section-title"><span>${esc(t('home.savedRecent'))}</span></div><p class="hint-line">${esc(t('home.savedEmpty'))}</p>`}
    <div class="mt-sm">${datasetNotice(datasetInfo())}</div>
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
  sheetController?.destroy();

  await loadDataset();
  let position = lastPosition();
  const [saved, recent, reportResult] = await Promise.all([
    savedPlaces(),
    recents(),
    fetchReports({ lat: position?.lat, lon: position?.lon, limit: 12 }).catch(() => ({ rows: [] }))
  ]);
  incidentsCache = reportResult.rows || [];
  permission = await permissionState();

  const alert = serviceAlerts()[0];
  view.innerHTML = `<section class="map-screen" aria-label="${esc(t('tab.home'))}">
    ${mapModeSwitch(getMode())}
    ${alert ? alertStrip(alert.title) : alertStrip('')}
    ${mapTools()}
    <div class="sheet sheet--home" id="homeSheet" role="region" aria-label="${esc(t('home.sheetLabel'))}">
      <div class="sheet-grip" data-sheet-grip>
        ${gripHtml(position)}
      </div>
      <div class="sheet-body" data-sheet-body id="sheetBody">
        ${bodyHtml(saved, recent, position)}
      </div>
    </div>
  </section>`;

  const sheet = view.querySelector('#homeSheet');
  const body = view.querySelector('#sheetBody');
  const grip = view.querySelector('[data-sheet-grip]');

  sheetController = createSheet(sheet, {
    initial: 'collapsed',
    onChange: (state) => {
      const toggle = sheet.querySelector('[data-sheet-toggle]');
      toggle?.setAttribute('aria-label', state === 'collapsed' ? t('home.sheetExpand') : t('home.sheetCollapse'));
    }
  });

  function paintSheet(nextPosition) {
    const title = view.querySelector('#sheetTitle');
    const sub = view.querySelector('#sheetSub');
    if (title) title.textContent = placeTitle(nextPosition);
    if (sub) sub.textContent = locationLine(nextPosition);
    if (body) body.innerHTML = bodyHtml(saved, recent, nextPosition);
    sheetController?.refresh();
  }

  paintLayers(incidentsCache, position);

  if (permission === GEO.GRANTED && !position) {
    locate({ center: true })
      .then((pos) => {
        position = pos;
        setState({ position: pos });
        showUserPosition(pos, { center: true });
        paintSheet(pos);
        paintLayers(incidentsCache, pos);
      })
      .catch(() => {});
  }

  const stopPermissionWatch = onPermissionChange(async (next) => {
    if (next === permission) return;
    permission = next;
    paintSheet(lastPosition());
  });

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

  async function enableLocation(button) {
    if (insecureOrigin()) {
      modal({ title: t('home.insecureTitle'), body: `<p>${esc(t('home.insecureHelp'))}</p>`, confirmText: t('app.done'), cancelText: '' });
      return;
    }
    if (button) button.disabled = true;
    try {
      const pos = await locate({ center: true });
      permission = GEO.GRANTED;
      setState({ position: pos });
      showUserPosition(pos, { center: true });
      paintSheet(pos);
      paintLayers(incidentsCache, pos);
      toast(t('home.locationGranted'), 'good');
    } catch (err) {
      permission = err.code === GEO.DENIED ? GEO.DENIED : err.code === GEO.INSECURE ? GEO.INSECURE : GEO.UNAVAILABLE;
      paintSheet(lastPosition());
      toast(err.message || t('error.locationUnavailable'), 'bad');
      if (permission === GEO.DENIED || permission === GEO.INSECURE) {
        modal({
          title: t(permission === GEO.DENIED ? 'home.locationDeniedTitle' : 'home.insecureTitle'),
          body: `<p>${esc(permissionHelp())}</p>`,
          confirmText: t('app.done'),
          cancelText: ''
        });
      }
    } finally {
      if (button) button.disabled = false;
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

  function bindSheetContent() {
    // Delegated once on the sheet so re-rendered content keeps working.
    sheet?.addEventListener('click', (event) => {
      if (event.target.closest('[data-loc-enable]')) {
        enableLocation(event.target.closest('[data-loc-enable]'));
      }
      if (event.target.closest('[data-loc-help]')) {
        modal({ title: t('home.locationDeniedTitle'), body: `<p>${esc(permissionHelp())}</p>`, confirmText: t('app.done'), cancelText: '' });
      }
      if (event.target.closest('#homeFind')) navigate('navigation');
      if (event.target.closest('[data-goto="saved"]')) navigate('saved');
      const placeButton = event.target.closest('[data-place]');
      if (placeButton) {
        const place = { name: placeButton.dataset.place, lat: Number(placeButton.dataset.lat), lon: Number(placeButton.dataset.lon) };
        addRecent(place);
        setState({ to: place });
        navigate('navigation');
      }
      const quick = event.target.closest('[data-quick]');
      if (quick) {
        const types = { stop: ['stop'], hospital: ['hospital'], market: ['market'] }[quick.dataset.quick] || null;
        navigate('search', { target: 'to', types });
      }
    });
  }

  bindSheetContent();

  return () => {
    sheetController?.destroy();
    sheetController = null;
    stopPermissionWatch();
  };
}

export { emptyState, notice };
