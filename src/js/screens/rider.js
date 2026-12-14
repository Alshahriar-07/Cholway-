import { getState } from '../state.js';
import { navigate, goBack } from '../router.js';
import { live, api } from '../api.js';
import { getSession } from '../auth.js';
import { getSettings, saveSettings } from '../storage.js';
import { estimateFare } from '../../../shared/ride-pricing.js';
import { icon, esc, toast, notice, modal, bn, fareText } from '../ui.js';
import { lastPosition, locate } from '../map.js';

let poll = null;

function clearPoll() {
  if (poll) clearInterval(poll);
  poll = null;
}

export async function render(view) {
  clearPoll();
  const settings = await getSettings();
  const session = await getSession();
  let online = false;
  let dashboard = null;
  let requests = [];
  let busy = false;

  view.innerHTML = `<div class="page" aria-label="Rider Mode">
    <div class="page-head">
      <button class="back-btn" id="backBtn" aria-label="ফিরে যান">${icon('back')}</button>
      <h1>Rider Mode</h1>
    </div>
    <div id="riderNotice"></div>
    <button class="online-btn mt-sm" id="onlineBtn">অফলাইন আছেন</button>
    <div class="list-group mt">
      <div class="list-row"><span>আজকের আয়</span><span class="val" id="earnings">তথ্য নেই</span></div>
      <div class="list-row"><span>আজকের রাইড</span><span class="val" id="ridesCount">তথ্য নেই</span></div>
      <button class="list-row" data-edit="area"><span>এলাকা</span><span class="val">${esc(settings.riderArea)}${icon('chevron')}</span></button>
      <button class="list-row" data-edit="radius"><span>সার্ভিস রেডিয়াস</span><span class="val">${bn(settings.riderRadiusKm)} কি.মি.${icon('chevron')}</span></button>
      <button class="list-row" data-edit="vehicle"><span>বাহন</span><span class="val">${esc(settings.riderVehicle === 'motorcycle' ? 'মোটরসাইকেল' : settings.riderVehicle)}${icon('chevron')}</span></button>
    </div>
    <div id="requestHost" class="mt"></div>
    <p class="hint-line">Rider Mode বাস্তব সার্ভার ও GPS ছাড়া চালু হয় না। কোনো নকল ড্রাইভার বা ভুয়া অবস্থান দেখানো হয় না।</p>
  </div>`;

  const noticeHost = view.querySelector('#riderNotice');
  const onlineBtn = view.querySelector('#onlineBtn');
  const requestHost = view.querySelector('#requestHost');

  function paintOnline() {
    onlineBtn.textContent = online ? 'অনলাইনে আছেন' : 'অফলাইন আছেন';
    onlineBtn.classList.toggle('off', !online);
    onlineBtn.setAttribute('aria-pressed', String(online));
  }

  function paintRequests() {
    if (!requests.length) {
      requestHost.innerHTML = '';
      return;
    }
    requestHost.innerHTML = `<div class="section-title"><span>নতুন রিকোয়েস্ট</span><span class="hint">${bn(requests.length)}টি</span></div>
      ${requests
        .map(
          (r) => `<div class="request-card mt-sm" data-req="${esc(r.id)}">
            <div class="between"><b>${esc(r.pickup?.name || 'পিকআপ')} → ${esc(r.destination?.name || 'গন্তব্য')}</b>
            <span>${r.distanceMeters ? `${bn((r.distanceMeters / 1000).toFixed(1))} কি.মি.` : 'তথ্য নেই'}</span></div>
            <div class="muted tiny">${esc(r.vehicle || 'বাহন')} · প্রস্তাবিত ভাড়া ${fareText(r.quotedFareLow ?? null)}</div>
            <div class="request-actions">
              <button class="secondary-btn" data-decline="${esc(r.id)}">বাতিল</button>
              <button class="primary-btn" data-accept="${esc(r.id)}">গ্রহণ করুন</button>
            </div>
          </div>`
        )
        .join('')}`;
    requestHost.querySelectorAll('[data-accept]').forEach((button) => {
      button.addEventListener('click', () => respond(button.dataset.accept, true));
    });
    requestHost.querySelectorAll('[data-decline]').forEach((button) => {
      button.addEventListener('click', () => respond(button.dataset.decline, false));
    });
  }

  async function loadDashboard() {
    if (!session) return;
    try {
      const response = await api.riderDashboard();
      dashboard = response;
      view.querySelector('#earnings').textContent = dashboard.todayEarningsBdt != null ? fareText(dashboard.todayEarningsBdt) : 'তথ্য নেই';
      view.querySelector('#ridesCount').textContent = dashboard.ridesToday != null ? `${bn(dashboard.ridesToday)}টি` : 'তথ্য নেই';
      requests = dashboard.requests || [];
      online = !!dashboard.available;
      paintOnline();
      paintRequests();
    } catch {
      dashboard = null;
    }
  }

  async function respond(id, accept) {
    try {
      await api.riderRespond(id, accept ? 'accept' : 'decline');
      toast(accept ? 'রিকোয়েস্ট গ্রহণ করেছেন' : 'রিকোয়েস্ট বাতিল হয়েছে', accept ? 'good' : '');
      requests = requests.filter((r) => r.id !== id);
      paintRequests();
      loadDashboard();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  onlineBtn.addEventListener('click', async () => {
    if (busy) return;
    if (!session) {
      toast('Rider Mode চালু করতে সাইন ইন করুন', 'bad');
      navigate('auth');
      return;
    }
    if (!live.configured) {
      toast('Live সার্ভার কনফিগার করা হয়নি (VITE_LIVE_API_BASE)', 'bad');
      return;
    }
    busy = true;
    try {
      if (!online) {
        let position = lastPosition();
        if (!position) position = await locate({ center: false });
        const consent = await modal({
          title: 'লোকেশন শেয়ার',
          body: '<p>অনলাইন থাকলে আপনার GPS অবস্থান রাইড ম্যাচিংয়ের জন্য সার্ভারে যাবে। বন্ধ করলে যাওয়া বন্ধ হবে।</p>',
          confirmText: 'চালু করুন'
        });
        if (!consent) return;
        await live.presence({ online: true, lat: position.lat, lon: position.lon });
        await saveSettings({ shareLocation: true });
        online = true;
      } else {
        await live.presence({ online: false });
        await saveSettings({ shareLocation: false });
        online = false;
      }
      paintOnline();
      loadDashboard();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      busy = false;
    }
  });

  view.querySelectorAll('[data-edit]').forEach((button) => {
    button.addEventListener('click', async () => {
      const kind = button.dataset.edit;
      if (kind === 'area') {
        const result = await modal({
          title: 'সার্ভিস এলাকা',
          body: `<label class="field" data-modal-form><span>এলাকা</span><input class="input" name="area" value="${esc(settings.riderArea)}"></label>`,
          confirmText: 'সংরক্ষণ'
        });
        if (!result) return;
        await saveSettings({ riderArea: result.area || settings.riderArea });
      } else if (kind === 'radius') {
        const result = await modal({
          title: 'সার্ভিস রেডিয়াস (কি.মি.)',
          body: `<label class="field" data-modal-form><span>রেডিয়াস</span><input class="input" name="radius" type="number" min="1" max="60" value="${settings.riderRadiusKm}"></label>`,
          confirmText: 'সংরক্ষণ'
        });
        if (!result) return;
        const radius = Math.max(1, Math.min(60, Number(result.radius) || 10));
        await saveSettings({ riderRadiusKm: radius });
      } else {
        const result = await modal({
          title: 'বাহন',
          body: `<label class="field" data-modal-form><span>বাহন</span>
            <select class="select" name="vehicle">
              <option value="motorcycle" ${settings.riderVehicle === 'motorcycle' ? 'selected' : ''}>মোটরসাইকেল</option>
              <option value="cng" ${settings.riderVehicle === 'cng' ? 'selected' : ''}>CNG</option>
              <option value="car" ${settings.riderVehicle === 'car' ? 'selected' : ''}>কার</option>
            </select></label>`,
          confirmText: 'সংরক্ষণ'
        });
        if (!result) return;
        await saveSettings({ riderVehicle: result.vehicle });
      }
      render(view);
    });
  });

  view.querySelector('#backBtn').addEventListener('click', () => goBack('profile'));

  if (!session) {
    noticeHost.innerHTML = notice('Rider Mode-এ ড্রাইভার হিসেবে যোগ দিতে সাইন ইন করুন।', 'warn');
  } else if (!live.configured || !api.configured) {
    noticeHost.innerHTML = notice('Rider Mode চালু করতে VITE_TRANSIT_API_BASE ও VITE_LIVE_API_BASE কনফিগার করুন।', 'warn');
  }

  paintOnline();
  loadDashboard();
  if (session && api.configured) {
    poll = setInterval(loadDashboard, 8000);
  }
}
