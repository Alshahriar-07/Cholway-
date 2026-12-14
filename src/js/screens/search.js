import { searchPlaces, browsePlaces, typeLabel, loadDataset, datasetInfo } from '../transit.js';
import { addRecent, recents, savePlace } from '../storage.js';
import { icon, esc, toast, emptyState, skeletonRows, notice, relativeTime } from '../ui.js';
import { navigate, goBack } from '../router.js';
import { setState } from '../state.js';
import { lastPosition } from '../map.js';
import { nearbyPublicStops, searchPublicPlaces, OSM_ATTRIBUTION } from '../publicdata.js';
import { t } from '../i18n.js';

const FILTERS = [
  { id: 'all', labelKey: 'search.all', types: null },
  { id: 'place', labelKey: 'search.places', types: ['area', 'market', 'hospital', 'landmark', 'office', 'place'] },
  { id: 'stop', labelKey: 'search.stops', types: ['stop'] }
];

function suggestions() {
  return [t('search.suggestion1'), t('search.suggestion2'), t('search.suggestion3')];
}

export async function render(view, params = {}) {
  const target = params.target || 'to';
  const saveLabel = params.label || null;
  let filter = params.types?.includes('stop') ? 'stop' : 'all';
  let filterTypes = params.types || null;
  let timer = null;

  view.innerHTML = `<section class="page" aria-label="${esc(t('search.title'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="backBtn" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <input class="input" id="searchInput" type="search" autocomplete="off" enterkeyhint="search"
        placeholder="${esc(t('search.placeholder'))}" aria-label="${esc(t('search.placeholder'))}">
    </div>
    <p class="hint-line">${esc(
      saveLabel === 'home' ? t('search.saveHome') : saveLabel === 'office' ? t('search.saveOffice') : target === 'from' ? t('search.pickOrigin') : t('search.pickDest')
    )}</p>
    <div class="filters" role="group" aria-label="Filter results">
      ${FILTERS.map((f) => `<button type="button" class="chip plain" data-filter="${f.id}" aria-pressed="${f.id === filter}">${esc(t(f.labelKey))}</button>`).join('')}
    </div>
    <div id="searchResults" class="mt-sm"></div>
  </section>`;

  const input = view.querySelector('#searchInput');
  const results = view.querySelector('#searchResults');

  view.querySelector('#backBtn').addEventListener('click', () => goBack('home'));

  view.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      filter = button.dataset.filter;
      filterTypes = null;
      view.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
      run(input.value);
    });
  });

  function rowHtml(row) {
    const unverified = row.verified === false;
    return `<button type="button" class="suggestion-row" data-id="${esc(row.id)}">
      <span class="pin">${icon(row.type === 'stop' ? 'bus' : 'pin')}</span>
      <span>
        <span class="name">${esc(row.name)}</span>
        <span class="kind">${esc(typeLabel(row.type))}${row.nameEn ? ` · ${esc(row.nameEn)}` : ''}${row.address ? ` · ${esc(row.address)}` : ''}${row.distance != null ? ` · ${esc(`${row.distance} m`)}` : ''}${unverified ? ` · ${esc(t('app.unverified'))}` : ''}</span>
      </span>
      <span class="go">${icon('chevron')}</span>
    </button>`;
  }

  function bind(rows) {
    results.querySelectorAll('[data-id]').forEach((button) => {
      button.addEventListener('click', () => select(rows.find((r) => r.id === button.dataset.id)));
    });
  }

  async function select(row) {
    if (!row) return;
    const place = { name: row.name, lat: row.lat, lon: row.lon, type: row.type, id: row.id };
    await addRecent(place);
    if (saveLabel) {
      await savePlace({ id: saveLabel, label: saveLabel, name: place.name, lat: place.lat, lon: place.lon });
      toast(t(saveLabel === 'home' ? 'profile.addHome' : 'profile.addOffice'), 'good');
      navigate('saved', {}, { replace: true });
      return;
    }
    if (target === 'ride_pickup') {
      setState({ ridePickup: place });
      navigate('ride', {}, { replace: true });
      return;
    }
    if (target === 'ride_destination') {
      setState({ rideDestination: place });
      navigate('ride', {}, { replace: true });
      return;
    }
    if (target === 'from') setState({ from: place });
    else setState({ to: place });
    navigate('navigation', { autoplan: true }, { replace: true });
  }

  async function run(query) {
    const selected = FILTERS.find((f) => f.id === filter);
    const types = filterTypes || selected?.types || null;
    if (!query.trim()) {
      if (filterTypes) {
        results.innerHTML = skeletonRows(4);
        const rows = await browsePlaces({ types: filterTypes, limit: 24 });
        if (!rows.length) {
          results.innerHTML = emptyState(t('search.emptyTitle'), t('search.noData'), 'search');
          return;
        }
        results.innerHTML = `<div class="list">${rows.map(rowHtml).join('')}</div>`;
        bind(rows);
        return;
      }
      renderIdle();
      return;
    }
    results.innerHTML = skeletonRows(3);
    try {
      await loadDataset();
      const rows = await searchPlaces(query, { types, limit: 16 });
      if (!rows.length) {
        await loadPublicResults(query);
        return;
      }
      results.innerHTML = `<div class="list">${rows.map(rowHtml).join('')}</div>
        <button type="button" class="text-btn tiny" id="osmMore">${esc(t('search.osmMore'))}</button>`;
      bind(rows);
      results.querySelector('#osmMore')?.addEventListener('click', () => loadPublicResults(query));
    } catch {
      results.innerHTML = notice(esc(t('search.errorTitle')), 'error');
    }
  }

  /** Places from OpenStreetMap when the local dataset has no match. */
  async function loadPublicResults(query) {
    results.innerHTML = skeletonRows(2);
    const result = await searchPublicPlaces(query, { limit: 8, near: lastPosition() });
    if (!results.isConnected || input.value.trim() !== query) return;
    if (!result.rows.length) {
      results.innerHTML = emptyState(t('search.emptyTitle'), t('search.emptyHint'), 'search');
      return;
    }
    results.innerHTML = `<div class="section-title"><span>${esc(t('search.osmTitle'))}</span></div>
      <div class="list">${result.rows.map(rowHtml).join('')}</div>
      <p class="hint-line">${esc(t('search.osmNote'))}</p>
      <p class="hint-line">${esc(OSM_ATTRIBUTION)}${result.updatedAt ? ` · ${esc(t('data.lastUpdated', { time: relativeTime(result.updatedAt) }))}` : ''}</p>`;
    results.querySelectorAll('[data-id]').forEach((button) => {
      button.addEventListener('click', () => select(result.rows.find((row) => row.id === button.dataset.id)));
    });
  }

  async function renderIdle() {
    const [recent, info] = await Promise.all([recents(), Promise.resolve(datasetInfo())]);
    const position = lastPosition();
    results.innerHTML = `
      ${recent.length
        ? `<div class="section-title"><span>${esc(t('search.recent'))}</span></div>
           <div class="list">${recent.slice(0, 6).map((row) => `<button type="button" class="suggestion-row" data-recent="${esc(row.id)}">
            <span class="pin">${icon('clock')}</span><span><span class="name">${esc(row.name)}</span><span class="kind">${esc(t('profile.recent'))}</span></span>
            <span class="go">${icon('chevron')}</span></button>`).join('')}</div>`
        : ''}
      ${info.hasData ? '' : notice(esc(t('search.noData')), 'warn')}
      ${info.syncedAt ? `<p class="hint-line">${esc(t('data.lastUpdated', { time: relativeTime(info.syncedAt) }))}</p>` : ''}
      <div class="section-title"><span>${esc(t('search.suggestions'))}</span></div>
      <div class="list">${suggestions().map((q) => `<button type="button" class="list-row" data-query="${esc(q)}"><span>${esc(q)}</span><span class="val">${icon('chevron')}</span></button>`).join('')}</div>
      ${position ? `<div class="section-title"><span>${esc(t('data.publicStops'))}</span></div><div id="publicStops">${skeletonRows(2)}</div>` : ''}`;
    results.querySelectorAll('[data-recent]').forEach((button) => {
      button.addEventListener('click', () => {
        const row = recent.find((r) => r.id === button.dataset.recent);
        if (row) select({ ...row, type: row.type || 'place' });
      });
    });
    results.querySelectorAll('[data-query]').forEach((button) => {
      button.addEventListener('click', () => {
        input.value = button.dataset.query;
        run(input.value);
      });
    });
    if (position) loadPublicStops(position);
  }

  /** OpenStreetMap stops near the device. Always labelled as unverified. */
  async function loadPublicStops(position) {
    const host = view.querySelector('#publicStops');
    if (!host) return;
    const result = await nearbyPublicStops({ lat: position.lat, lon: position.lon });
    if (!host.isConnected) return;
    if (!result.rows.length) {
      const message = result.source === 'none' ? t('data.publicStopsUnavailable') : t('data.publicStopsEmpty');
      host.outerHTML = `<p class="hint-line">${esc(message)}</p>`;
      return;
    }
    host.innerHTML = `<div class="list">${result.rows.slice(0, 8).map(rowHtml).join('')}</div>
      <p class="hint-line">${esc(t('data.publicStopsNote'))}</p>
      <p class="hint-line">${esc(OSM_ATTRIBUTION)}${result.updatedAt ? ` · ${esc(t('data.lastUpdated', { time: relativeTime(result.updatedAt) }))}` : ''}</p>`;
    host.querySelectorAll('[data-id]').forEach((button) => {
      button.addEventListener('click', () => select(result.rows.find((row) => row.id === button.dataset.id)));
    });
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value), 200);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') run(input.value);
  });

  const initial = params.query || '';
  if (initial) input.value = initial;
  input.focus({ preventScroll: true });
  run(initial);
}
