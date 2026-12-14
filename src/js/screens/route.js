import { getState, setState } from '../state.js';
import { navigate, goBack } from '../router.js';
import { showMap, initMap, showJourney, fitCoords, lastPosition, showUserPosition } from '../map.js';
import { loadDataset, typeLabel } from '../transit.js';
import { legList, modeChip } from '../components.js';
import { icon, esc, fareText, durationText, distanceText, toast, notice, emptyState, dateText } from '../ui.js';
import { api } from '../api.js';
import { apiConfigured } from '../config.js';
import { t } from '../i18n.js';

export async function render(view) {
  const journey = getState().journey;
  if (!journey) {
    view.innerHTML = `<div class="page">
      <div class="page-head"><button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button><h1 class="page-title">${esc(t('route.title'))}</h1></div>
      ${emptyState(t('route.noRoute'), t('route.noRouteHint'), 'route')}
      <button type="button" class="btn btn-primary btn-block mt" id="toNav">${esc(t('home.findRoute'))}</button>
    </div>`;
    view.querySelector('#back').addEventListener('click', () => goBack('navigation'));
    view.querySelector('#toNav').addEventListener('click', () => navigate('navigation'));
    return;
  }

  view.classList.add('map-on');
  showMap();
  initMap();
  const { data } = await loadDataset();
  const stopsById = (id) => (data.stops || []).find((s) => s.id === id) || null;
  const from = journey.fromPoint || null;
  const to = journey.toPoint || null;

  showJourney({ ...journey, fromPoint: from, toPoint: to }, stopsById);
  const position = lastPosition();
  if (position) showUserPosition(position);
  const legs = journey.legs || [];

  const fareRows = legs
    .filter((l) => l.mode !== 'walk')
    .map((l) => `<div class="fare-line"><span>${esc(t(`mode.${l.mode}`))} · ${esc(l.routeName || typeLabel('stop'))}</span><b>${fareText(l.fareBdt)}</b></div>`)
    .join('');

  const verification = journey.verified
    ? `${t('app.verified')} · ${journey.lastVerifiedAt ? t('route.lastVerified', { date: dateText(journey.lastVerifiedAt) }) : t('route.neverVerified')}`
    : t('route.neverVerified');
  const source = (journey.legs || []).find((l) => l.source)?.source;

  view.innerHTML = `<section class="map-screen" aria-label="${esc(t('route.title'))}">
    <button type="button" class="back-btn float-back" id="backToRoutes" aria-label="${esc(t('route.allRoutes'))}">${icon('back')}</button>
    <div class="sheet tall" id="routeSheet">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="route-head">
        <div>
          <div class="route-time">${durationText(journey.totalMinutes)}</div>
          <div class="route-meta">${esc(journey.transfers === 0 ? t('nav.direct') : t(journey.transfers === 1 ? 'nav.transfers' : 'nav.transfersPlural', { n: journey.transfers }))} · ${esc(distanceText(journey.walkMeters))} ${esc(t('mode.walk'))}</div>
        </div>
        <div class="route-fare">${fareText(journey.fareComplete ? journey.totalFare : null)}</div>
      </div>
      <div class="mode-row">${legs.map((l) => modeChip(l)).join(`<span class="mode-sep" aria-hidden="true">${icon('chevron', '', 12)}</span>`)}</div>
      ${legList(journey)}
      ${fareRows ? `<div class="fare-box">${fareRows}<div class="divider"></div><div class="fare-line"><span>${esc(t('route.total'))}</span><b>${fareText(journey.fareComplete ? journey.totalFare : null)}</b></div></div>` : ''}
      <div class="between mt-sm">
        <span class="tag ${journey.verified ? 'ok' : 'warn'}">${esc(journey.verified ? t('app.verified') : t('app.estimated'))}</span>
        <span class="muted tiny">${esc(verification)}</span>
      </div>
      ${source ? `<p class="hint-line">${esc(t('data.source', { source }))}</p>` : ''}
      <button type="button" class="btn btn-primary btn-block mt" id="startNav">${esc(t('route.start'))}</button>
      ${apiConfigured ? `<button type="button" class="btn btn-secondary btn-block mt-sm" id="aiExplain">${icon('sparkles')} ${esc(t('route.aiExplain'))}</button>` : ''}
      <div id="aiOut"></div>
      <button type="button" class="text-btn mt-sm" id="reportWrong">${esc(t('route.reportWrong'))}</button>
    </div>
  </section>`;

  view.querySelector('#backToRoutes').addEventListener('click', () => goBack('navigation'));
  view.querySelector('#startNav').addEventListener('click', () => navigate('nav3d'));
  view.querySelector('#reportWrong').addEventListener('click', () => {
    setState({
      reportPrefill: {
        type: 'transport_issue',
        description: `Route: ${journey.legs.map((l) => l.routeName).filter(Boolean).join(', ')}`
      }
    });
    navigate('report');
  });

  view.querySelector('#aiExplain')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const out = view.querySelector('#aiOut');
    button.disabled = true;
    button.textContent = t('route.aiThinking');
    try {
      const result = await api.explain({ journey });
      out.innerHTML = notice(`${esc(result.text)}<br><span class="tiny">${esc(t('route.aiNote'))}</span>`, 'info', 'shield');
    } catch (err) {
      out.innerHTML = notice(esc(err.message || t('error.aiNotConfigured')), 'warn');
    } finally {
      button.disabled = false;
      button.textContent = t('route.aiExplain');
    }
  });
}
