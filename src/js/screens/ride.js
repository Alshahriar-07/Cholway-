import { getState, setState } from '../state.js';
import { navigate } from '../router.js';
import { lastPosition, locate } from '../map.js';
import { savedPhone, savePhone, normalizePhone } from '../auth.js';
import { promptForPhone } from '../account.js';
import { VEHICLES, estimateFare, pricingConfigured, tariffNote } from '../pricing.js';
import { requestRide, rideStatus, cancelRide, rideAvailability, rideStatusLabel, liveTrackingAvailable } from '../ride.js';
import { apiConfigured } from '../config.js';
import { put } from '../storage.js';
import { icon, esc, toast, fareText, notice, modal } from '../ui.js';
import { t } from '../i18n.js';

let pollTimer = null;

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

function stopPolling() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
}

export async function render(view) {
  stopPolling();
  const state = getState();
  const position = lastPosition();
  if (!state.ridePickup && position) {
    setState({ ridePickup: { name: t('nav.myLocation'), lat: position.lat, lon: position.lon } });
  }
  const pickup = getState().ridePickup;
  const destination = getState().rideDestination;
  const distance = haversine(pickup, destination);
  let vehicle = state.rideVehicle || 'motorcycle';
  let contactPhone = (await savedPhone()) || '';
  const availability = rideAvailability();

  function quote() {
    return distance ? estimateFare(vehicle, distance) : null;
  }

  function bodyHtml() {
    const q = quote();
    return `<div class="page" aria-label="${esc(t('ride.title'))}">
      <div class="page-head"><h1 class="page-title">${esc(t('ride.title'))}</h1></div>
      ${!availability.available ? notice(esc(availability.reason), 'warn', 'offline') : ''}
      ${pricingConfigured ? '' : notice(esc(t('ride.fareUnavailable')), '', 'info')}

      <div class="field-panel">
        <button type="button" class="field-row" id="pickupRow">
          <span class="dot"></span><span class="lbl">${esc(t('ride.pickup'))}</span>
          <span class="value ${pickup ? '' : 'empty'}">${esc(pickup?.name || t('ride.choosePickup'))}</span>${icon('chevron')}
        </button>
        <button type="button" class="field-row" id="destRow">
          <span class="dot end"></span><span class="lbl">${esc(t('ride.dest'))}</span>
          <span class="value ${destination ? '' : 'empty'}">${esc(destination?.name || t('ride.chooseDest'))}</span>${icon('chevron')}
        </button>
      </div>

      ${state.user
        ? `<label class="field mt-sm"><span>${esc(t('ride.contactPhone'))}</span>
            <input class="input" id="contactPhone" type="tel" inputmode="tel" autocomplete="tel"
              value="${esc(contactPhone)}" placeholder="${esc(t('ride.contactPhoneHint'))}">
            <span class="hint-line">${esc(t('ride.contactPhoneNote'))}</span>
          </label>`
        : ''}

      <div class="vehicle-grid mt">
        ${VEHICLES.map((v) => `<button type="button" class="vehicle" data-vehicle="${v.id}" aria-pressed="${v.id === vehicle}">
          ${icon(v.icon)}<span>${esc(t(v.labelKey))}</span><small>${q ? '' : esc(t('ride.fareUnavailable'))}</small>
        </button>`).join('')}
      </div>

      <div class="panel mt">
        <div class="between">
          <div>
            <div class="muted tiny">${esc(pricingConfigured ? t('ride.estimateNote') : t('ride.fareUnavailable'))}</div>
            <div class="route-fare" style="text-align:start">${q ? `${fareText(q.low)}–${fareText(q.high)}` : esc(t('ride.fareUnavailable'))}</div>
          </div>
          ${distance ? `<span class="tag">${esc(`${(distance / 1000).toFixed(1)} km`)}</span>` : ''}
        </div>
        <p class="hint-line">${esc(t('ride.priceNote'))}${tariffNote() ? ` · ${esc(tariffNote())}` : ''}</p>
      </div>

      <div id="rideStatus" class="mt-sm"></div>
      ${!state.user ? `<button type="button" class="btn btn-secondary btn-block mt" id="rideSignIn">${esc(t('ride.signIn'))}</button>` : ''}
      <button type="button" class="btn btn-primary btn-block mt" id="bookBtn" ${!availability.available || !destination || !state.user ? 'disabled' : ''}>
        ${esc(t('ride.book', { vehicle: t(VEHICLES.find((v) => v.id === vehicle)?.labelKey || 'ride.car') }))}
      </button>
    </div>`;
  }

  view.innerHTML = bodyHtml();

  function bindPhone() {
    const input = view.querySelector('#contactPhone');
    if (!input) return;
    input.addEventListener('change', async () => {
      const raw = input.value.trim();
      contactPhone = raw;
      if (!raw) return;
      if (!normalizePhone(raw)) {
        toast(t('phone.invalid'), 'bad');
        return;
      }
      try {
        contactPhone = await savePhone(raw);
        input.value = contactPhone;
        toast(t('profile.phoneSaved'), 'good');
      } catch {
        /* the ride can still be booked; the number is saved when possible */
      }
    });
  }

  function bind() {
    bindPhone();
    view.querySelector('#pickupRow').addEventListener('click', () => navigate('search', { target: 'ride_pickup' }));
    view.querySelector('#destRow').addEventListener('click', () => navigate('search', { target: 'ride_destination' }));
    view.querySelector('#rideSignIn')?.addEventListener('click', () => navigate('auth'));
    view.querySelectorAll('[data-vehicle]').forEach((button) => {
      button.addEventListener('click', () => {
        vehicle = button.dataset.vehicle;
        setState({ rideVehicle: vehicle });
        view.querySelectorAll('[data-vehicle]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vehicle === vehicle)));
        view.innerHTML = bodyHtml();
        bind();
      });
    });
    view.querySelector('#bookBtn')?.addEventListener('click', (event) => book(event.currentTarget));
  }

  async function book(button) {
    const status = view.querySelector('#rideStatus');
    let phone = normalizePhone(contactPhone);
    if (!phone) {
      // Ask once for the number a rider must call. It is stored in the profile
      // and reused; the ride itself carries it so the rider never has to guess.
      const saved = await promptForPhone({ force: true }).catch(() => null);
      phone = normalizePhone(saved || view.querySelector('#contactPhone')?.value || '');
      if (!phone) {
        status.innerHTML = notice(esc(t('ride.phoneRequired')), 'warn', 'phone');
        return;
      }
      contactPhone = phone;
      const input = view.querySelector('#contactPhone');
      if (input) input.value = phone;
    }

    button.disabled = true;
    const q = quote();
    status.innerHTML = notice(esc(t('ride.searchingTitle')), 'info', 'clock');
    try {
      const payload = await requestRide({ pickup, destination, vehicle, quote: q, contactPhone: phone });
      const ride = payload?.ride || payload;
      const id = ride?.id;
      if (!id) throw new Error(t('error.server'));
      await put('rides', {
        id,
        kind: 'ride',
        payload: { pickup, destination, vehicle, quote: q, contactPhone: phone },
        status: ride.status || 'requested',
        createdAt: new Date().toISOString()
      });
      setState({ activeRide: ride });
      renderActive(ride);
      poll(id);
    } catch (err) {
      status.innerHTML = notice(esc(err.message || t('error.network')), 'error');
      button.disabled = false;
    }
  }

  function renderActive(ride) {
    const status = view.querySelector('#rideStatus');
    if (!status || !ride) return;
    const driver = ride.driver || null;
    status.innerHTML = `<div class="panel">
      <div class="between"><strong>${esc(rideStatusLabel(ride.status))}</strong><span class="tag warn">${esc(t('app.estimated'))}</span></div>
      <p class="muted tiny">${esc(t('ride.id'))}: ${esc(ride.id)}</p>
      ${driver
        ? `<div class="divider"></div>
           <div class="list">
             <div class="list-row">${icon('profile')}<span>${esc(driver.name || t('ride.driver'))}<span class="sub">${esc(t('ride.driver'))}</span></span></div>
             ${driver.vehicle ? `<div class="list-row">${icon('car')}<span>${esc(driver.vehicle)}<span class="sub">${esc(t('ride.vehicle'))}</span></span></div>` : ''}
             ${driver.plate ? `<div class="list-row">${icon('car')}<span>${esc(driver.plate)}<span class="sub">${esc(t('ride.plate'))}</span></span></div>` : ''}
             ${driver.phone ? `<a class="list-row" href="tel:${esc(driver.phone)}">${icon('phone')}<span>${esc(driver.phone)}<span class="sub">${esc(t('ride.phone'))}</span></span></a>` : ''}
           </div>`
        : `<p class="hint-line">${esc(ride.status === 'searching' || ride.status === 'requested' ? t('ride.searchingBody') : t('ride.noDriver'))}</p>`}
      <p class="hint-line">${esc(liveTrackingAvailable() ? t('ride.searchingBody') : t('ride.liveUnavailable'))}</p>
      <button type="button" class="btn btn-secondary btn-block" id="cancelRideBtn">${esc(t('ride.cancel'))}</button>
    </div>`;
    status.querySelector('#cancelRideBtn')?.addEventListener('click', async () => {
      const ok = await modal({ title: t('ride.cancelTitle'), body: `<p>${esc(t('ride.cancelBody'))}</p>`, confirmText: t('ride.cancelConfirm'), danger: true });
      if (!ok) return;
      try {
        await cancelRide(ride.id);
        toast(t('ride.cancelled'));
        setState({ activeRide: null });
        stopPolling();
        navigate('ride', {}, { replace: true });
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
    if (['completed', 'cancelled', 'expired', 'no_driver'].includes(ride.status)) {
      stopPolling();
      setState({ activeRide: null });
    }
  }

  function poll(id) {
    stopPolling();
    pollTimer = setTimeout(async () => {
      if (getState().page !== 'ride') return;
      try {
        const payload = await rideStatus(id);
        const ride = payload?.ride || payload;
        if (ride) {
          setState({ activeRide: ride });
          renderActive(ride);
          if (!['completed', 'cancelled', 'expired', 'no_driver'].includes(ride.status)) poll(id);
        }
      } catch (err) {
        if (err?.code === 'AUTH_REQUIRED' || err?.status === 401 || err?.status === 404) {
          stopPolling();
          return;
        }
        poll(id);
      }
    }, 5000);
  }

  bind();

  const active = getState().activeRide;
  if (active) {
    renderActive(active);
    poll(active.id);
  }

  if (!pickup) {
    locate().then((pos) => {
      setState({ ridePickup: { name: t('nav.myLocation'), lat: pos.lat, lon: pos.lon } });
      navigate('ride', {}, { replace: true });
    }).catch(() => {});
  }
  if (!apiConfigured) view.querySelector('#bookBtn')?.setAttribute('disabled', 'true');
}
