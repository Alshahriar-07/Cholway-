import { getState, setState } from '../state.js';
import { navigate } from '../router.js';
import { loadProfile, signOut, savedPhone, savePhone } from '../auth.js';
import { getSettings, saveSettings, savedPlaces, all } from '../storage.js';
import { icon, esc, toast, modal, emptyState, relativeTime } from '../ui.js';
import { t, setLocale, getLocale } from '../i18n.js';

export async function render(view) {
  const state = getState();
  let profile = null;
  try {
    profile = await loadProfile();
  } catch {
    profile = null;
  }
  const [settings, places, rides, phone] = await Promise.all([getSettings(), savedPlaces(), all('rides'), savedPhone()]);
  const name = profile?.display_name || state.user?.email?.split('@')[0] || t('profile.guest');
  const initial = String(name).trim().charAt(0).toUpperCase() || 'C';

  const savedRows = [
    places.find((p) => p.label === 'home'),
    places.find((p) => p.label === 'office')
  ].filter(Boolean);

  view.innerHTML = `<div class="page" aria-label="${esc(t('profile.title'))}">
    <div class="profile-head">
      <span class="avatar">${esc(initial)}</span>
      <div class="grow">
        <div class="profile-name">${esc(name)}</div>
        <div class="profile-role">${esc(state.user ? t('profile.contributor') : t('profile.guestNote'))}</div>
      </div>
      ${state.user
        ? `<button type="button" class="text-btn tiny" id="signOut">${esc(t('profile.signOut'))}</button>`
        : `<button type="button" class="btn btn-secondary btn-sm" id="signIn">${esc(t('profile.signIn'))}</button>`}
    </div>

    <div class="profile-actions">
      <button type="button" data-add="home">${icon('home')} ${esc(places.some((p) => p.label === 'home') ? t('profile.home') : t('profile.addHome'))}</button>
      <button type="button" data-add="office">${icon('flag')} ${esc(places.some((p) => p.label === 'office') ? t('profile.office') : t('profile.addOffice'))}</button>
    </div>

    <div class="section-title"><span>${esc(t('profile.savedTitle'))}</span><button type="button" class="text-btn tiny" id="savedAll">${esc(t('app.seeAll'))}</button></div>
    ${savedRows.length
      ? `<div class="list">${savedRows.map((row) => `<button type="button" class="list-row" data-place="${esc(row.name)}" data-lat="${row.lat}" data-lon="${row.lon}">
          ${icon(row.label === 'home' ? 'home' : 'flag')}<span>${esc(row.name)}<span class="sub">${esc(row.label === 'home' ? t('profile.home') : t('profile.office'))}</span></span>${icon('chevron')}
        </button>`).join('')}</div>`
      : `<p class="hint-line">${esc(t('home.savedEmpty'))}</p>`}

    <div class="section-title"><span>${esc(t('profile.rideHistory'))}</span></div>
    ${rides.length
      ? `<div class="list">${rides.slice(0, 5).map((row) => `<div class="list-row">${icon('ride')}<span>${esc(row.payload?.destination?.name || t('ride.dest'))}<span class="sub">${esc(relativeTime(row.createdAt))}</span></span><span class="val">${esc(row.status || '')}</span></div>`).join('')}</div>`
      : emptyState(t('profile.historyEmpty'), '', 'ride')}

    <div class="section-title"><span>${esc(t('settings.title'))}</span></div>
    <div class="list">
      <button type="button" class="list-row" data-goto="saved">${icon('pin')}<span>${esc(t('profile.savedTitle'))}</span>${icon('chevron')}</button>
      <button type="button" class="list-row" data-goto="offline">${icon('download')}<span>${esc(t('profile.downloads'))}</span>${icon('chevron')}</button>
      <button type="button" class="list-row" data-goto="rider">${icon('route')}<span>${esc(t('profile.riderDashboard'))}</span>${icon('chevron')}</button>
      <button type="button" class="list-row" id="emergency">${icon('emergency')}<span>${esc(settings.emergencyContact || t('profile.emergency'))}</span>${icon('chevron')}</button>
      ${state.user
        ? `<button type="button" class="list-row" id="phoneRow">${icon('phone')}<span>${esc(t('profile.phone'))}</span><span class="val">${esc(phone || t('profile.addPhone'))}</span>${icon('chevron')}</button>`
        : ''}
      <button type="button" class="list-row" id="language">${icon('languages')}<span>${esc(t('profile.language'))}</span><span class="val">${esc(getLocale() === 'bn' ? 'বাংলা' : 'English')}</span>${icon('chevron')}</button>
      <button type="button" class="list-row" data-goto="settings">${icon('settings')}<span>${esc(t('settings.privacy'))}</span>${icon('chevron')}</button>
    </div>
    <div class="between mt">
      <a class="emergency-btn grow" href="tel:999">${icon('emergency')} ${esc(t('app.emergency'))}</a>
    </div>
    <p class="hint-line">${esc(t('profile.localNote'))}</p>
  </div>`;

  view.querySelector('#signIn')?.addEventListener('click', () => navigate('auth'));
  view.querySelector('#signOut')?.addEventListener('click', async () => {
    const ok = await modal({ title: t('profile.signOutTitle'), body: `<p>${esc(t('profile.signOutBody'))}</p>`, confirmText: t('profile.signOut'), danger: true });
    if (!ok) return;
    await signOut();
    toast(t('profile.signedOut'));
    navigate('home');
  });

  view.querySelectorAll('[data-add]').forEach((button) => {
    button.addEventListener('click', () => navigate('search', { target: 'to', label: button.dataset.add }));
  });
  view.querySelector('#savedAll')?.addEventListener('click', () => navigate('saved'));
  view.querySelectorAll('[data-goto]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.goto));
  });
  view.querySelectorAll('[data-place]').forEach((button) => {
    button.addEventListener('click', () => {
      const place = { name: button.dataset.place, lat: Number(button.dataset.lat), lon: Number(button.dataset.lon) };
      setState({ to: place });
      navigate('navigation');
    });
  });

  view.querySelector('#phoneRow')?.addEventListener('click', async () => {
    const result = await modal({
      title: t('profile.phoneTitle'),
      body: `<div class="stack-sm">
        <label class="field"><span>${esc(t('profile.phone'))}</span>
          <input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(phone || '')}">
        </label>
        <p class="hint-line">${esc(t('profile.phoneNote'))}</p>
      </div>`,
      confirmText: t('app.save')
    });
    if (!result) return;
    try {
      await savePhone(result.phone);
      toast(t('profile.phoneSaved'), 'good');
      navigate('profile', {}, { replace: true });
    } catch (err) {
      toast(err.message || t('phone.invalid'), 'bad');
    }
  });

  view.querySelector('#language').addEventListener('click', async () => {
    const result = await modal({
      title: t('settings.langTitle'),
      body: `<div class="stack-sm">
        <label class="list-row"><span>English</span><input type="radio" name="locale" value="en" class="right" ${getLocale() === 'en' ? 'checked' : ''}></label>
        <label class="list-row"><span>বাংলা</span><input type="radio" name="locale" value="bn" class="right" ${getLocale() === 'bn' ? 'checked' : ''}></label>
        <p class="hint-line">${esc(t('settings.langNote'))}</p>
      </div>`,
      confirmText: t('app.apply')
    });
    if (result?.locale && result.locale !== getLocale()) {
      setLocale(result.locale);
      await saveSettings({ language: result.locale });
    }
  });

  view.querySelector('#emergency').addEventListener('click', async () => {
    const result = await modal({
      title: t('profile.emergencyTitle'),
      body: `<div class="stack-sm">
        <label class="field"><span>${esc(t('profile.name'))}</span><input class="input" name="name" value="${esc(settings.emergencyName || '')}" autocomplete="name"></label>
        <label class="field"><span>${esc(t('profile.phone'))}</span><input class="input" name="phone" inputmode="tel" value="${esc(settings.emergencyContact || '')}" autocomplete="tel"></label>
      </div>
      <p class="hint-line">${esc(t('app.emergencyNote'))}</p>`,
      confirmText: t('app.save')
    });
    if (!result) return;
    await saveSettings({ emergencyContact: result.phone || null, emergencyName: result.name || null });
    toast(t('profile.saved'), 'good');
    navigate('profile', {}, { replace: true });
  });
}

