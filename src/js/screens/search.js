import { searchPlaces, browsePlaces, typeLabel, loadDataset, datasetInfo } from '../transit.js';
import { addRecent, recents, savePlace } from '../storage.js';
import { icon, esc, toast, emptyState, skeletonRows, notice, relativeTime } from '../ui.js';
import { navigate, goBack } from '../router.js';
import { setState } from '../state.js';
import { lastPosition } from '../map.js';
import { nearbyPublicStops, searchPublicPlaces, OSM_ATTRIBUTION } from '../publicdata.js';
import { t, getLocale } from '../i18n.js';

const FILTERS = [
  { id: 'all', labelKey: 'search.all', types: null },
  { id: 'place', labelKey: 'search.places', types: ['area', 'market', 'hospital', 'landmark', 'office', 'place'] },
  { id: 'stop', labelKey: 'search.stops', types: ['stop'] }
];

function suggestions() {
  return [t('search.suggestion1'), t('search.suggestion2'), t('search.suggestion3')];
}

function normaliseName(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Remove duplicates by id, then by name + near-identical coordinates. */
function dedupe(rows) {
  const ids = new Set();
  const keys = new Set();
  return rows.filter((row) => {
    if (!row || row.id == null) return false;
    if (ids.has(row.id)) return false;
    const key = `${normaliseName(row.name)}:${Number(row.lat).toFixed(3)}:${Number(row.lon).toFixed(3)}`;
    if (keys.has(key)) return false;
    ids.add(row.id);
    keys.add(key);
    return true;
  });
}

export async function render(view, params = {}) {
  const target = params.target || 'to';
  const saveLabel = params.label || null;
  let filter = params.types?.includes('stop') ? 'stop' : 'all';
  let filterTypes = params.types || null;
  let timer = null;
  let runId = 0;
  let osmController = null;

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
    <div id="searchResults" class="mt-sm" aria-live="polite"></div>
  </section>`;

  const input = view.querySelector('#searchInput');
  const results = view.querySelector('#searchResults');

  function cancelOsm() {
    if (osmController) {
      osmController.abort();
      osmController = null;
    }
  }

  view.querySelector('#backBtn').addEventListener('click', () => {
    cancelOsm();
    goBack('home');
  });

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

  function currentTypes() {
    const selected = FILTERS.find((f) => f.id === filter);
    return filterTypes || selected?.types || null;
  }

  async function run(query, { explicit = false } = {}) {
    const id = ++runId;
    const value = String(query || '').trim();
    const types = currentTypes();
    cancelOsm();

    if (!value) {
      if (filterTypes) {
        results.innerHTML = skeletonRows(4);
        const rows = await browsePlaces({ types: filterTypes, limit: 24 });
        if (id !== runId) return;
        if (!rows.length) {
          results.innerHTML = emptyState(t('search.emptyTitle'), t('search.noData'), 'search');
          return;
        }
        results.innerHTML = `<div class="list">${rows.map(rowHtml).join('')}</div>`;
        bind(rows);
        return;
      }
      await renderIdle(id);
      return;
    }

    results.innerHTML = skeletonRows(3);
    try {
      await loadDataset();
      const rows = dedupe(await searchPlaces(value, { types, limit: 16 }));
      if (id !== runId) return;
      if (rows.length) {
        results.innerHTML = `<div class="list">${rows.map(rowHtml).join('')}</div>
          <button type="button" class="text-btn tiny" id="osmMore">${esc(t('search.osmMore'))}</button>`;
        bind(rows);
        results.querySelector('#osmMore')?.addEventListener('click', () => loadPublicResults(value, id));
        return;
      }
      // OpenStreetMap's usage policy disables search-as-you-type. A public
      // request is made only for an explicit search (Enter or the button).
      if (explicit) {
        if (value.length < 3) {
          results.innerHTML = notice(esc(t('search.tooShort')), '', 'search');
          return;
        }
        await loadPublicResults(value, id);
        return;
      }
      results.innerHTML = `${notice(esc(t('search.osmHint')), '', 'search')}
        <button type="button" class="btn btn-secondary btn-block mt-sm" id="osmSearch">${icon('search')} ${esc(t('search.osmButton'))}</button>`;
      results.querySelector('#osmSearch')?.addEventListener('click', () => loadPublicResults(value, id, { explicit: true }));
    } catch (err) {
      if (id !== runId) return;
      results.innerHTML = `${notice(esc(err?.message || t('search.errorTitle')), 'error')}
        <button type="button" class="btn btn-secondary btn-block mt-sm" id="retrySearch">${esc(t('search.retry'))}</button>`;
      results.querySelector('#retrySearch')?.addEventListener('click', () => run(input.value, { explicit }));
    }
  }

  /** Places from OpenStreetMap when the local dataset has no match. */
  async function loadPublicResults(query, id, { explicit = false } = {}) {
    if (id !== runId) return;
    cancelOsm();
    osmController = new AbortController();
    const controller = osmController;
    results.innerHTML = skeletonRows(2);

    let result;
    try {
      result = await searchPublicPlaces(query, {
        limit: 8,
        near: lastPosition(),
        signal: controller.signal,
        language: getLocale()
      });
    } catch (err) {
      if (controller.signal.aborted || id !== runId || input.value.trim() !== query) return;
      results.innerHTML = `${notice(esc(err?.message || t('search.errorTitle')), 'error')}
        <button type="button" class="btn btn-secondary btn-block mt-sm" id="osmRetry">${esc(t('search.osmButton'))}</button>`;
      results.querySelector('#osmRetry')?.addEventListener('click', () => loadPublicResults(query, id, { explicit: true }));
      return;
    } finally {
      if (osmController === controller) osmController = null;
    }

    if (controller.signal.aborted || id !== runId || !results.isConnected || input.value.trim() !== query) return;
    const rows = dedupe(result.rows || []);
    if (!rows.length) {
      results.innerHTML = emptyState(
        t('search.emptyTitle'),
        result.source === 'none' ? t('search.osmUnavailable') : t('search.emptyHint'),
        'search'
      );
      if (explicit) {
        results.insertAdjacentHTML(
          'beforeend',
          `<button type="button" class="btn btn-secondary btn-block mt-sm" id="osmRetry">${esc(t('search.osmButton'))}</button>`
        );
        results.querySelector('#osmRetry')?.addEventListener('click', () => loadPublicResults(query, id, { explicit: true }));
      }
      return;
    }
    results.innerHTML = `<div class="section-title"><span>${esc(t('search.osmTitle'))}</span></div>
      <div class="list">${rows.map(rowHtml).join('')}</div>
      <p class="hint-line">${esc(t('search.osmNote'))}</p>
      <p class="hint-line">${esc(OSM_ATTRIBUTION)}${result.updatedAt ? ` · ${esc(t('data.lastUpdated', { time: relativeTime(result.updatedAt) }))}` : ''}</p>`;
    bind(rows);
  }

  async function renderIdle(id) {
    await loadDataset();
    if (id !== runId) return;
    const [recent, info] = await Promise.all([recents(), Promise.resolve(datasetInfo())]);
    if (id !== runId) return;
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
        run(input.value, { explicit: true });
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
    timer = setTimeout(() => run(input.value), 250);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      clearTimeout(timer);
      run(input.value, { explicit: true });
    }
  });

  const initial = params.query || '';
  if (initial) input.value = initial;
  input.focus({ preventScroll: true });
  run(initial);

  return () => {
    clearTimeout(timer);
    cancelOsm();
    runId += 1;
  };
}
