import { planRoutes, loadDataset, datasetInfo } from '../transit.js';
import { journeyCard, datasetNotice } from '../components.js';
import { icon, esc, toast, notice, skeletonRows, emptyState } from '../ui.js';
import { navigate } from '../router.js';
import { setState, getState } from '../state.js';
import { lastPosition, locate } from '../map.js';
import { t } from '../i18n.js';
import { SORT_CRITERIA } from '../../../shared/routing-engine.js';

const MODE_FILTERS = [
  { id: 'all', labelKey: 'nav.filterAll', modes: [] },
  { id: 'bus', labelKey: 'nav.filterBus', modes: ['bus', 'minibus'] },
  { id: 'cng', labelKey: 'nav.filterCng', modes: ['rickshaw', 'cng', 'leguna'] },
  { id: 'car', labelKey: 'nav.filterCar', modes: ['car'] },
  { id: 'walk', labelKey: 'nav.filterWalk', modes: [] }
];

const SORT_KEYS = {
  cheapest: 'nav.sortCheapest',
  fastest: 'nav.sortFastest',
  leastWalking: 'nav.sortWalk',
  fewestTransfers: 'nav.sortChanges'
};

function sortJourneys(journeys, criterion) {
  const copy = [...journeys];
  copy.sort((a, b) => {
    if (criterion === 'cheapest') return (a.fareComplete ? a.totalFare : Infinity) - (b.fareComplete ? b.totalFare : Infinity) || a.totalMinutes - b.totalMinutes;
    if (criterion === 'fastest') return a.totalMinutes - b.totalMinutes;
    if (criterion === 'leastWalking') return a.walkMeters - b.walkMeters || a.totalMinutes - b.totalMinutes;
    return a.transfers - b.transfers || a.totalMinutes - b.totalMinutes;
  });
  return copy;
}

export async function render(view, params = {}) {
  const state = getState();
  const position = lastPosition();
  if (!state.from && position) {
    setState({ from: { name: t('nav.myLocation'), lat: position.lat, lon: position.lon, type: 'gps' } });
  }

  view.innerHTML = `<div class="page" aria-label="${esc(t('nav.title'))}">
    <div class="page-head">
      <h1 class="page-title">${esc(t('nav.title'))}</h1>
      <span class="spacer"></span>
      <button type="button" class="text-btn tiny" id="locateOrigin">${icon('locate')} ${esc(t('nav.myLocation'))}</button>
    </div>

    <div class="field-panel">
      <button type="button" class="field-row" id="fromRow">
        <span class="dot"></span><span class="lbl">${esc(t('nav.origin'))}</span>
        <span id="fromValue" class="value ${state.from ? '' : 'empty'}">${esc(state.from?.name || t('nav.chooseOrigin'))}</span>
        ${icon('chevron')}
      </button>
      <button type="button" class="field-row" id="toRow">
        <span class="dot end"></span><span class="lbl">${esc(t('nav.dest'))}</span>
        <span id="toValue" class="value ${state.to ? '' : 'empty'}">${esc(state.to?.name || t('nav.chooseDest'))}</span>
        ${icon('chevron')}
      </button>
    </div>

    <div class="filters" role="group" aria-label="Transport type">
      ${MODE_FILTERS.map((f, i) => `<button type="button" class="chip" data-mode-filter="${f.id}" aria-pressed="${i === 0}">${esc(t(f.labelKey))}</button>`).join('')}
    </div>

    <div class="sort" role="tablist" aria-label="Sort routes">
      ${SORT_CRITERIA.map((c) => `<button type="button" role="tab" data-sort="${c.id}" aria-selected="${c.id === (state.criterion || 'cheapest')}">${esc(t(SORT_KEYS[c.id] || 'nav.sortCheapest'))}</button>`).join('')}
    </div>

    <div id="planResults" class="mt-sm"></div>
  </div>`;

  const fromValue = view.querySelector('#fromValue');
  const toValue = view.querySelector('#toValue');
  const results = view.querySelector('#planResults');
  let criterion = state.criterion || 'cheapest';
  let modeFilter = 'all';
  let expanded = null;

  view.querySelector('#fromRow').addEventListener('click', () => navigate('search', { target: 'from' }));
  view.querySelector('#toRow').addEventListener('click', () => navigate('search', { target: 'to' }));
  view.querySelector('#locateOrigin').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      const pos = await locate();
      setState({ position: pos, from: { name: t('nav.myLocation'), lat: pos.lat, lon: pos.lon, type: 'gps' } });
      fromValue.textContent = t('nav.myLocation');
      fromValue.classList.remove('empty');
      plan();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      event.currentTarget.disabled = false;
    }
  });

  view.querySelectorAll('[data-mode-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      modeFilter = button.dataset.modeFilter;
      view.querySelectorAll('[data-mode-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modeFilter === modeFilter)));
      plan();
    });
  });

  view.querySelectorAll('[data-sort]').forEach((button) => {
    button.addEventListener('click', () => {
      criterion = button.dataset.sort;
      setState({ criterion });
      view.querySelectorAll('[data-sort]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sort === criterion)));
      plan();
    });
  });

  function filtered(journeys) {
    if (modeFilter === 'walk') return journeys.filter((j) => j.legs.every((l) => l.mode === 'walk'));
    const modes = MODE_FILTERS.find((f) => f.id === modeFilter)?.modes || [];
    return modes.length ? journeys.filter((j) => j.legs.some((l) => l.mode !== 'walk' && modes.includes(l.mode))) : journeys;
  }

  function paint(journeys, source) {
    const list = filtered(journeys);
    if (!list.length) {
      results.innerHTML = emptyState(t('nav.emptyFilterTitle'), t('nav.emptyFilterBody'), 'route');
      return;
    }
    setState({ journeys: list });
    results.innerHTML = `
      ${datasetNotice(datasetInfo())}
      <div class="route-list mt-sm">${sortJourneys(list, criterion).map((j) => journeyCard(j, { expanded: expanded === j.id })).join('')}</div>
      <p class="hint-line">${esc(t('nav.engineNote', { source: source === 'api' ? 'server' : 'device' }))}</p>`;
    results.querySelectorAll('[data-expand]').forEach((button) => {
      button.addEventListener('click', () => {
        expanded = expanded === button.dataset.expand ? null : button.dataset.expand;
        paint(getState().journeys, source);
      });
    });
    results.querySelectorAll('[data-start]').forEach((button) => {
      button.addEventListener('click', () => startJourney(getState().journeys.find((j) => j.id === button.dataset.start)));
    });
    results.querySelectorAll('[data-details]').forEach((button) => {
      button.addEventListener('click', () => {
        const journey = getState().journeys.find((j) => j.id === button.dataset.details);
        if (journey) {
          setState({ journey });
          navigate('route');
        }
      });
    });
  }

  function startJourney(journey) {
    if (!journey) return;
    setState({ journey });
    navigate('route');
  }

  async function plan() {
    const current = getState();
    if (!current.from || !current.to) {
      results.innerHTML = `${notice(esc(t('nav.pickPlaces')), 'warn')}
        <button type="button" class="btn btn-secondary btn-block mt" id="pickDest">${icon('search')} ${esc(t('nav.chooseDest'))}</button>`;
      results.querySelector('#pickDest')?.addEventListener('click', () => navigate('search', { target: 'to' }));
      return;
    }
    fromValue.textContent = current.from.name;
    toValue.textContent = current.to.name;
    fromValue.classList.remove('empty');
    toValue.classList.remove('empty');
    results.innerHTML = skeletonRows(3);
    try {
      await loadDataset();
      const modes = MODE_FILTERS.find((f) => f.id === modeFilter)?.modes || [];
      const { journeys, source } = await planRoutes({ from: current.from, to: current.to, criterion, modes });
      if (!journeys.length) {
        results.innerHTML = datasetNotice(datasetInfo());
        results.insertAdjacentHTML('beforeend', emptyState(t('nav.noRoutesTitle'), t('nav.noRoutesBody'), 'route'));
        return;
      }
      const withPoints = journeys.map((j) => ({ ...j, fromPoint: current.from, toPoint: current.to }));
      expanded = withPoints[0]?.id || null;
      setState({ journeys: withPoints });
      paint(withPoints, source);
    } catch (err) {
      results.innerHTML = notice(esc(err.message || t('error.server')), 'error');
    }
  }

  await loadDataset();
  await plan();
  if (params.autoplan && getState().from && getState().to) await plan();
}
