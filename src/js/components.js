import { icon } from './icons.js';
import { t, num } from './i18n.js';
import { esc, fareText, durationText, distanceText, notice } from './ui.js';

export function modeText(mode) {
  const key = `mode.${mode}`;
  const label = t(key);
  return label === key ? mode : label;
}

export function modeIcon(mode) {
  if (mode === 'walk') return 'walk';
  if (mode === 'rickshaw' || mode === 'cng' || mode === 'leguna') return 'cng';
  if (mode === 'car') return 'car';
  return 'bus';
}

export function mapModeSwitch(active) {
  return `<div class="map-mode" role="group" aria-label="${esc(t('home.mapMode'))}">
    <button type="button" data-mode="simple" aria-pressed="${active === 'simple'}">${esc(t('home.simple'))}</button>
    <button type="button" data-mode="satellite" aria-pressed="${active === 'satellite'}">${esc(t('home.satellite'))}</button>
    <button type="button" data-mode="3d" aria-pressed="${active === '3d'}">${esc(t('home.3d'))}</button>
  </div>`;
}

export function mapTools({ locate = true } = {}) {
  return `<div class="map-tools" role="group" aria-label="Map controls">
    ${locate ? `<button type="button" class="map-tool" data-tool="locate" aria-label="${esc(t('home.recenter'))}">${icon('locate')}</button>` : ''}
    <button type="button" class="map-tool" data-tool="compass" aria-label="${esc(t('home.resetNorth'))}">${icon('compass')}</button>
    <button type="button" class="map-tool" data-tool="zoom-in" aria-label="${esc(t('home.zoomIn'))}">${icon('plus')}</button>
    <button type="button" class="map-tool" data-tool="zoom-out" aria-label="${esc(t('home.zoomOut'))}">${icon('minus')}</button>
    <button type="button" class="map-tool" data-tool="layers" aria-label="${esc(t('home.layersTitle'))}">${icon('layers')}</button>
  </div>`;
}

export function alertStrip(text) {
  if (!text) return `<div class="alert-strip">${icon('info')}<span>${esc(t('home.noAlerts'))}</span></div>`;
  return `<div class="alert-strip">${icon('warning')}<span>${esc(text)}</span></div>`;
}

export function modeChip(leg) {
  return `<span class="mode-chip ${esc(leg.mode)}">${icon(modeIcon(leg.mode), '', 14)}${esc(modeText(leg.mode))}</span>`;
}

export function legList(journey) {
  const legs = journey?.legs || [];
  if (!legs.length) return '';
  return `<div class="legs">${legs
    .map((leg, index) => {
      const isWalk = leg.mode === 'walk';
      const title = isWalk
        ? `${t('mode.walk')} · ${distanceText(leg.distanceM)}`
        : `${num(index + 1)}. ${esc(leg.boardName || t('nav.origin'))} → ${esc(leg.exitName || t('nav.dest'))}`;
      const sub = isWalk
        ? durationText(leg.minutes)
        : `${esc(leg.routeName || modeText(leg.mode))} · ${durationText(leg.minutes)}`;
      return `<div class="leg ${esc(leg.mode)}">
        <span class="leg-bar" aria-hidden="true"></span>
        <div>
          <div class="leg-title">${title}</div>
          <div class="leg-sub">${sub}</div>
        </div>
        <div class="leg-fare">${isWalk ? '' : fareText(leg.fareBdt)}</div>
      </div>`;
    })
    .join('')}</div>`;
}

export function journeyCard(journey, { expanded = false } = {}) {
  const modes = (journey.legs || []).map((leg) => modeChip(leg)).join(`<span class="mode-sep" aria-hidden="true">${icon('chevron', '', 12)}</span>`);
  const transferText =
    journey.transfers === 0 ? t('nav.direct') : t(journey.transfers === 1 ? 'nav.transfers' : 'nav.transfersPlural', { n: num(journey.transfers) });
  const walkText = journey.walkMeters > 20 ? distanceText(journey.walkMeters) : t('nav.walkNone');
  const statusTag = journey.verified
    ? `<span class="tag ok">${esc(t('app.verified'))}</span>`
    : `<span class="tag warn">${esc(t('app.estimated'))}</span>`;
  return `<article class="route-card" data-journey="${esc(journey.id)}">
    <div class="route-head">
      <div>
        <div class="route-time">${durationText(journey.totalMinutes)}</div>
        <div class="route-meta">${esc(transferText)} · ${esc(walkText)}</div>
      </div>
      <div class="route-fare">${fareText(journey.fareComplete ? journey.totalFare : null)}</div>
    </div>
    <div class="mode-row">${modes}</div>
    ${expanded ? legList(journey) : ''}
    <div class="between mt-sm">
      ${statusTag}
      <button type="button" class="text-btn" data-expand="${esc(journey.id)}">
        ${esc(expanded ? t('nav.hide') : t('nav.expand'))}${icon('chevron', '', 14)}
      </button>
    </div>
    ${expanded
      ? `<button type="button" class="btn btn-primary btn-block mt-sm" data-start="${esc(journey.id)}">${esc(t('nav.start'))}</button>
         <button type="button" class="text-btn" data-details="${esc(journey.id)}">${esc(t('nav.details'))}</button>`
      : ''}
  </article>`;
}

export function datasetNotice(info) {
  if (!info?.hasData) return notice(esc(t('data.none')), 'warn', 'info');
  if (info.verifiedAll) return notice(`${esc(t('data.verifiedAll'))} · ${esc(t('data.count', { n: num(info.count) }))}`, 'info', 'shield');
  return notice(`${esc(t('data.count', { n: num(info.count) }))}. ${esc(t('data.unverified'))}`, '', 'info');
}
