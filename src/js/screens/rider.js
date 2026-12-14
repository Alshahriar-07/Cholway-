import { getState } from '../state.js';
import { navigate } from '../router.js';
import { getSettings, saveSettings } from '../storage.js';
import { api, live } from '../api.js';
import { apiConfigured, liveConfigured } from '../config.js';
import { locate } from '../map.js';
import { icon, esc, toast, notice, modal, emptyState, skeletonRows } from '../ui.js';
import { t } from '../i18n.js';

let pollTimer = null;

function stopPolling() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
}

export async function render(view) {
  stopPolling();
  const state = getState();
  const settings = await getSettings();
  let online = !!settings.riderOnline;
  let area = settings.riderArea || 'Dhaka';
  let radius = Number(settings.riderRadiusKm) || 10;
  let vehicle = settings.riderVehicle || 'motorcycle';
  const signedIn = !!state.user;
  // Rider requests and availability live on the REST API. The Worker is only
  // for live GPS streaming, so its absence must not disable Rider Mode.
  const configured = apiConfigured;

  view.innerHTML = `<div class="page" aria-label="${esc(t('rider.title'))}">
    <div class="page-head"><h1 class="page-title">${esc(t('rider.title'))}</h1></div>
    ${!configured ? notice(esc(t('rider.configure')), 'warn') : ''}
    ${configured && !liveConfigured ? notice(esc(t('rider.liveUnavailable')), '', 'info') : ''}
    ${!signedIn ? `${notice(esc(t('rider.signIn')), '')}<button type="button" class="btn btn-secondary btn-block mt-sm" id="riderSignIn">${esc(t('profile.signIn'))}</button>` : ''}

    <button type="button" class="rider-toggle ${online ? '' : 'off'} mt" id="toggle" ${configured && signedIn ? '' : 'disabled'}>
      ${esc(online ? t('rider.online') : t('rider.offline'))}
    </button>

    <div class="panel mt">
      <div class="between"><span class="muted">${esc(t('rider.area'))}</span><button type="button" class="text-btn" id="editArea">${esc(area)}</button></div>
      <div class="between"><span class="muted">${esc(t('rider.radius'))}</span><button type="button" class="text-btn" id="editRadius">${esc(`${radius} km`)}</button></div>
      <div class="between"><span class="muted">${esc(t('rider.vehicle'))}</span><button type="button" class="text-btn" id="editVehicle">${esc(t(vehicle === 'car' ? 'ride.car' : vehicle === 'cng' ? 'ride.cng' : 'rider.motorcycle'))}</button></div>
    </div>

    <div class="profile-actions mt">
      <div class="panel"><span class="muted tiny">${esc(t('rider.todayEarnings'))}</span><strong id="earnings">—</strong></div>
      <div class="panel"><span class="muted tiny">${esc(t('rider.todayRides'))}</span><strong id="rides">—</strong></div>
    </div>

    <div class="section-title"><span>${esc(t('rider.requests'))}</span></div>
    <div id="requests">${skeletonRows(2)}</div>
    <p class="hint-line">${esc(t('rider.note'))}</p>
  </div>`;

  view.querySelector('#riderSignIn')?.addEventListener('click', () => navigate('auth'));

  view.querySelector('#toggle').addEventListener('click', async () => {
    if (online) {
      online = false;
      await saveSettings({ riderOnline: false, shareLocation: false });
      await updateAvailability();
      if (liveConfigured) live.presence({ online: false }).catch(() => {});
      render(view);
      return;
    }
    const ok = await modal({ title: t('rider.locationTitle'), body: `<p>${esc(t('rider.locationBody'))}</p>`, confirmText: t('rider.enable') });
    if (!ok) return;
    try {
      const pos = await locate();
      // The REST API is authoritative for availability: it fails honestly when
      // the server has no service-role key instead of pretending to be online.
      await updateAvailability({ position: pos, strict: true });
      await saveSettings({ riderOnline: true, shareLocation: true, riderArea: area, riderRadiusKm: radius, riderVehicle: vehicle });
      online = true;
      if (liveConfigured) {
        live.presence({ online: true, area, lat: pos.lat, lon: pos.lon, vehicle }).catch(() => {});
        live.location({ lat: pos.lat, lon: pos.lon, heading: pos.heading, speed: pos.speed, at: pos.at }).catch(() => {});
      }
      toast(t('rider.online'), 'good');
      render(view);
    } catch (err) {
      toast(err.message || t('error.locationUnavailable'), 'bad');
    }
  });

  view.querySelector('#editArea').addEventListener('click', async () => {
    const result = await modal({ title: t('rider.areaPrompt'), body: `<input class="input" name="area" value="${esc(area)}">`, confirmText: t('app.save') });
    if (result?.area) {
      area = result.area;
      await saveSettings({ riderArea: area });
      render(view);
    }
  });
  view.querySelector('#editRadius').addEventListener('click', async () => {
    const result = await modal({ title: t('rider.radiusPrompt'), body: `<input class="input" name="radius" type="number" min="1" max="50" value="${radius}">`, confirmText: t('app.save') });
    if (result?.radius) {
      radius = Math.max(1, Math.min(50, Number(result.radius) || 10));
      await saveSettings({ riderRadiusKm: radius });
      render(view);
    }
  });
  view.querySelector('#editVehicle').addEventListener('click', async () => {
    const result = await modal({
      title: t('rider.vehiclePrompt'),
      body: `<div class="stack-sm">
        <label class="list-row"><span>${esc(t('rider.motorcycle'))}</span><input type="radio" name="vehicle" value="motorcycle" class="right" ${vehicle === 'motorcycle' ? 'checked' : ''}></label>
        <label class="list-row"><span>${esc(t('ride.cng'))}</span><input type="radio" name="vehicle" value="cng" class="right" ${vehicle === 'cng' ? 'checked' : ''}></label>
        <label class="list-row"><span>${esc(t('ride.car'))}</span><input type="radio" name="vehicle" value="car" class="right" ${vehicle === 'car' ? 'checked' : ''}></label>
      </div>`,
      confirmText: t('app.save')
    });
    if (result?.vehicle) {
      vehicle = result.vehicle;
      await saveSettings({ riderVehicle: vehicle });
      render(view);
    }
  });

  async function updateAvailability({ position = null, strict = false } = {}) {
    if (!configured || !signedIn) return;
    const payload = { online, area, radiusKm: radius, vehicle };
    if (position) {
      payload.lat = position.lat;
      payload.lon = position.lon;
    }
    if (strict) {
      await api.riderAvailability(payload);
      return;
    }
    await api.riderAvailability(payload).catch(() => {
      /* silent: the dashboard shows the connection state */
    });
  }

  async function loadDashboard() {
    const host = view.querySelector('#requests');
    if (!host) return;
    if (!configured || !signedIn) {
      host.innerHTML = emptyState(t('rider.configure'), '', 'route');
      return;
    }
    try {
      const data = await api.riderDashboard();
      const dashboard = data?.rider || data || {};
      const earnings = view.querySelector('#earnings');
      const rides = view.querySelector('#rides');
      // The API returns todayEarningsBdt/ridesToday. Older payloads used
      // todayEarnings/todayRides; accept both instead of showing a blank.
      const earningsValue = dashboard.todayEarningsBdt ?? dashboard.todayEarnings;
      const ridesValue = dashboard.ridesToday ?? dashboard.todayRides;
      if (earnings) earnings.textContent = earningsValue != null ? `৳${Number(earningsValue)}` : '—';
      if (rides) rides.textContent = ridesValue != null ? String(ridesValue) : '—';
      const requests = dashboard.requests || dashboard.openRequests || [];
      if (!requests.length) {
        host.innerHTML = emptyState(t('rider.noRequests'), '', 'clock');
        return;
      }
      host.innerHTML = `<div class="stack">${requests.map((request) => `<div class="request-card" data-request="${esc(request.id)}">
        <div class="between"><strong>${esc(request.pickup?.name || t('ride.pickup'))} → ${esc(request.destination?.name || t('ride.dest'))}</strong><span class="tag">${esc(request.vehicle || vehicle)}</span></div>
        <div class="request-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-decline="${esc(request.id)}">${esc(t('rider.decline'))}</button>
          <button type="button" class="btn btn-primary btn-sm" data-accept="${esc(request.id)}">${esc(t('rider.accept'))}</button>
        </div>
      </div>`).join('')}</div>`;
      host.querySelectorAll('[data-accept],[data-decline]').forEach((button) => {
        button.addEventListener('click', async () => {
          const id = button.dataset.accept || button.dataset.decline;
          const action = button.dataset.accept ? 'accept' : 'decline';
          button.disabled = true;
          try {
            await api.riderRespond(id, action);
            toast(t(action === 'accept' ? 'rider.accepted' : 'rider.declined'), 'good');
            await loadDashboard();
          } catch (err) {
            button.disabled = false;
            toast(err.message, 'bad');
          }
        });
      });
    } catch (err) {
      host.innerHTML = notice(
        esc(err?.code === 'RIDERS_NOT_CONFIGURED' ? t('rider.unavailable') : err.message || t('error.network')),
        'warn'
      );
    }
  }

  await loadDashboard();
  pollTimer = setInterval(() => {
    if (getState().page !== 'rider') {
      stopPolling();
      return;
    }
    loadDashboard();
  }, 30000);
}
