import { getState } from '../state.js';
import { goBack, navigate } from '../router.js';
import { getSettings, saveSettings, clear } from '../storage.js';
import { signOut, currentUser } from '../auth.js';
import { CONFIG, apiConfigured, liveConfigured, supabaseConfigured, satelliteConfigured } from '../config.js';
import { icon, esc, toast, notice, modal } from '../ui.js';

function toggleRow(id, label, checked, hint = '') {
  return `<label class="list-row" for="${id}">
    ${icon('settings')}
    <span>${esc(label)}${hint ? `<span class="sub">${esc(hint)}</span>` : ''}</span>
    <input class="switch right" type="checkbox" id="${id}" ${checked ? 'checked' : ''}>
  </label>`;
}

function statusRow(label, ok, detail) {
  return `<div class="list-row">
    ${icon(ok ? 'check' : 'warning')}
    <span>${esc(label)}<span class="sub">${esc(detail)}</span></span>
    <span class="val"><span class="tag ${ok ? 'verified' : 'est'}">${ok ? 'কনফিগার' : 'নেই'}</span></span>
  </div>`;
}

export async function render(view) {
  const settings = await getSettings();
  const user = await currentUser().catch(() => null);

  view.innerHTML = `<div class="page" aria-label="সেটিংস">
    <div class="page-head">
      <button class="back-btn" id="backBtn" aria-label="ফিরে যান">${icon('back')}</button>
      <h1>ভাষা ও সেটিংস</h1>
    </div>

    <div class="list-group">
      ${toggleRow('voiceToggle', 'কণ্ঠ নির্দেশনা', settings.voiceGuidance, 'নেভিগেশনে বাংলা ভয়েস')}
      ${toggleRow('shareToggle', 'লোকেশন শেয়ার', settings.shareLocation, 'Rider Mode-এ GPS পাঠানো')}
      <button class="list-row" id="langRow">${icon('globe')}<span>ভাষা</span><span class="val">বাংলা ${icon('chevron')}</span></button>
      <button class="list-row" id="emergencyRow">${icon('phone')}<span>ইমার্জেন্সি কন্ট্যাক্ট</span>
        <span class="val">${settings.emergencyContact ? esc(settings.emergencyContact) : 'নেই'}${icon('chevron')}</span></button>
    </div>

    <div class="section-title"><span>অ্যাকাউন্ট</span></div>
    <div class="list-group">
      <button class="list-row" id="accountRow">${icon('profile')}<span>${user ? esc(user.email || 'সাইন ইন') : 'গেস্ট ব্যবহারকারী'}<span class="sub">${user ? 'ইমেইল দিয়ে সাইন ইন' : 'সিঙ্ক চালু করতে সাইন ইন করুন'}</span></span>
        <span class="val">${user ? 'সাইন আউট' : 'সাইন ইন'}${icon('chevron')}</span></button>
      <button class="list-row" id="privacyRow">${icon('lock')}<span>প্রাইভেসি<span class="sub">কী ডেটা পাঠানো হয়</span></span><span class="val">${icon('chevron')}</span></button>
    </div>

    <div class="section-title"><span>সার্ভিস অবস্থা</span></div>
    <div class="list-group">
      ${statusRow('Render API', apiConfigured, apiConfigured ? CONFIG.transitApiBase : 'VITE_TRANSIT_API_BASE সেট করুন')}
      ${statusRow('Supabase Auth', supabaseConfigured, supabaseConfigured ? 'সংযোগের জন্য প্রস্তুত' : 'VITE_SUPABASE_URL ও ANON_KEY সেট করুন')}
      ${statusRow('Live Worker', liveConfigured, liveConfigured ? CONFIG.liveApiBase : 'VITE_LIVE_API_BASE সেট করুন')}
      ${statusRow('Map style', Boolean(CONFIG.mapStyleUrl), CONFIG.mapStyleUrl || 'নেই')}
      ${statusRow('Satellite', satelliteConfigured, satelliteConfigured ? 'licensed provider' : 'VITE_MAP_SATELLITE_STYLE_URL সেট করুন')}
    </div>

    <div class="section-title"><span>ডেটা</span></div>
    <div class="list-group">
      <button class="list-row" id="clearRow">${icon('warning')}<span>লোকাল ডেটা মুছুন<span class="sub">সংরক্ষিত স্থান, ক্যাশ, রিপোর্ট কিউ</span></span><span class="val">${icon('chevron')}</span></button>
    </div>

    <p class="hint-line">CHOLWAY 1.0 · অফলাইন-প্রথম · ${getState().online ? 'অনলাইন' : 'অফলাইন'}</p>
  </div>`;

  view.querySelector('#backBtn').addEventListener('click', () => goBack('profile'));

  view.querySelector('#voiceToggle').addEventListener('change', async (event) => {
    await saveSettings({ voiceGuidance: event.target.checked });
    toast(event.target.checked ? 'কণ্ঠ নির্দেশনা চালু' : 'কণ্ঠ নির্দেশনা বন্ধ');
  });
  view.querySelector('#shareToggle').addEventListener('change', async (event) => {
    await saveSettings({ shareLocation: event.target.checked });
    toast(event.target.checked ? 'লোকেশন শেয়ার চালু — Rider Mode-এ প্রযোজ্য' : 'লোকেশন শেয়ার বন্ধ');
  });
  view.querySelector('#langRow').addEventListener('click', () => {
    modal({ title: 'ভাষা', body: '<div class="list-group"><div class="list-row"><span>বাংলা</span><span class="val">চালু '+icon('check')+'</span></div><div class="list-row"><span>English</span><span class="val">এখনো নেই</span></div></div>', confirmText: 'ঠিক আছে', cancelText: 'বন্ধ' });
  });
  view.querySelector('#emergencyRow').addEventListener('click', async () => {
    const result = await modal({
      title: 'ইমার্জেন্সি কন্ট্যাক্ট',
      body: `<div class="stack-sm" data-modal-form>
        <label class="field"><span>নাম</span><input class="input" name="name" value="${esc(settings.emergencyName || '')}"></label>
        <label class="field"><span>ফোন</span><input class="input" name="phone" inputmode="tel" value="${esc(settings.emergencyContact || '')}"></label>
      </div>`,
      confirmText: 'সংরক্ষণ'
    });
    if (!result) return;
    await saveSettings({ emergencyName: result.name || null, emergencyContact: result.phone || null });
    toast('সংরক্ষণ হয়েছে', 'good');
    render(view);
  });
  view.querySelector('#accountRow').addEventListener('click', async () => {
    if (!user) return navigate('auth');
    const ok = await modal({ title: 'সাইন আউট করবেন?', body: '<p>লোকাল ডেটা থাকবে।</p>', confirmText: 'সাইন আউট' });
    if (!ok) return;
    await signOut();
    toast('সাইন আউট হয়েছে');
    render(view);
  });
  view.querySelector('#privacyRow').addEventListener('click', () => {
    modal({
      title: 'প্রাইভেসি',
      body: `<p>• লোকেশন শুধু GPS থেকে নেওয়া হয়, আপনার অনুমতি ছাড়া নয়।</p>
        <p>• Rider Mode অনলাইন থাকলে অবস্থান সার্ভারে যায়।</p>
        <p>• রিপোর্ট, ভোট ও সংরক্ষিত স্থান Supabase-এ আপনার অ্যাকাউন্টের সাথে থাকে।</p>
        <p>• কোনো বিজ্ঞাপন বা থার্ড-পার্টি ট্র্যাকার নেই।</p>`,
      confirmText: 'বুঝেছি',
      cancelText: 'বন্ধ'
    });
  });
  view.querySelector('#clearRow').addEventListener('click', async () => {
    const ok = await modal({ title: 'সব লোকাল ডেটা মুছবেন?', body: '<p>সংরক্ষিত স্থান, সাম্প্রতিক, ক্যাশ, কিউ ও ডাউনলোড মুছে যাবে। এটি ফেরানো যাবে না।</p>', confirmText: 'মুছুন', danger: true });
    if (!ok) return;
    for (const store of ['places', 'recents', 'queue', 'cache', 'downloads', 'votes', 'rides']) {
      await clear(store);
    }
    toast('লোকাল ডেটা মুছে ফেলা হয়েছে', 'good');
    navigate('home', {}, { replace: true });
  });
}
