import { getSettings, saveSettings, clear as clearStore } from '../storage.js';
import { getState } from '../state.js';
import { navigate } from '../router.js';
import { icon, esc, toast, modal, notice } from '../ui.js';
import { t, setLocale, getLocale } from '../i18n.js';
import { apiConfigured, liveConfigured, supabaseConfigured, mapConfigured } from '../config.js';

export async function render(view) {
  const settings = await getSettings();

  function statusRow(labelKey, ok) {
    return `<div class="list-row"><span class="grow">${esc(t(labelKey))}</span><span class="tag ${ok ? 'ok' : ''}">${esc(t(ok ? 'app.configured' : 'app.notConfigured'))}</span></div>`;
  }

  view.innerHTML = `<div class="page" aria-label="${esc(t('settings.title'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <h1 class="page-title">${esc(t('settings.title'))}</h1>
    </div>

    <div class="list">
      <label class="list-row">${icon('volume')}<span class="grow">${esc(t('settings.voice'))}<span class="sub">${esc(t('settings.voiceHint'))}</span></span><input type="checkbox" class="switch" id="voice" ${settings.voiceGuidance ? 'checked' : ''}></label>
      <label class="list-row">${icon('locate')}<span class="grow">${esc(t('settings.share'))}<span class="sub">${esc(t('settings.shareHint'))}</span></span><input type="checkbox" class="switch" id="share" ${settings.shareLocation ? 'checked' : ''}></label>
      <button type="button" class="list-row" id="language">${icon('languages')}<span class="grow">${esc(t('settings.language'))}</span><span class="val">${esc(getLocale() === 'bn' ? 'বাংলা' : 'English')}</span>${icon('chevron')}</button>
      <button type="button" class="list-row" id="emergency">${icon('emergency')}<span class="grow">${esc(t('settings.emergency'))}</span><span class="val">${esc(settings.emergencyContact || '—')}</span>${icon('chevron')}</button>
    </div>

    <div class="section-title"><span>${esc(t('settings.account'))}</span></div>
    <div class="list">
      <button type="button" class="list-row" id="account">${icon('profile')}<span class="grow">${esc(getState().user?.email || t('settings.guest'))}<span class="sub">${esc(getState().user ? t('settings.signedIn') : t('settings.guestHint'))}</span></span>${icon('chevron')}</button>
      <button type="button" class="list-row" id="privacy">${icon('shield')}<span class="grow">${esc(t('settings.privacy'))}<span class="sub">${esc(t('settings.privacyHint'))}</span></span>${icon('chevron')}</button>
    </div>

    <div class="section-title"><span>${esc(t('settings.services'))}</span></div>
    <div class="list">
      ${statusRow('settings.mapStyle', mapConfigured)}
      ${statusRow('settings.api', apiConfigured)}
      ${statusRow('settings.live', liveConfigured)}
      ${statusRow('settings.auth', supabaseConfigured)}
      ${import.meta.env.DEV ? `<button type="button" class="list-row" id="diagnostics">${icon('shield')}<span class="grow">${esc(t('settings.diagnostics'))}<span class="sub">${esc(t('settings.diagnosticsHint'))}</span></span>${icon('chevron')}</button>` : ''}
    </div>

    <div class="section-title"><span>${esc(t('settings.data'))}</span></div>
    <div class="list">
      <button type="button" class="list-row" id="clearData">${icon('trash')}<span class="grow">${esc(t('settings.clear'))}<span class="sub">${esc(t('settings.clearHint'))}</span></span>${icon('chevron')}</button>
    </div>

    <p class="hint-line">${esc(t('settings.version', { state: getState().online ? t('app.online') : t('app.offline') }))}</p>
  </div>`;

  view.querySelector('#back').addEventListener('click', () => navigate('profile'));

  view.querySelector('#voice').addEventListener('change', async (event) => {
    await saveSettings({ voiceGuidance: event.target.checked });
  });
  view.querySelector('#share').addEventListener('change', async (event) => {
    await saveSettings({ shareLocation: event.target.checked });
  });

  view.querySelector('#language').addEventListener('click', async () => {
    const result = await modal({
      title: t('settings.langTitle'),
      body: `<div class="stack-sm">
        <label class="list-row"><span>English</span><input type="radio" name="locale" value="en" class="right" ${getLocale() === 'en' ? 'checked' : ''}></label>
        <label class="list-row"><span>বাংলা</span><input type="radio" name="locale" value="bn" class="right" ${getLocale() === 'bn' ? 'checked' : ''}></label>
      </div><p class="hint-line">${esc(t('settings.langNote'))}</p>`,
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
        <label class="field"><span>${esc(t('profile.name'))}</span><input class="input" name="name" value="${esc(settings.emergencyName || '')}"></label>
        <label class="field"><span>${esc(t('profile.phone'))}</span><input class="input" name="phone" inputmode="tel" value="${esc(settings.emergencyContact || '')}"></label>
      </div>`,
      confirmText: t('app.save')
    });
    if (!result) return;
    await saveSettings({ emergencyContact: result.phone || null, emergencyName: result.name || null });
    toast(t('profile.saved'), 'good');
    navigate('settings', {}, { replace: true });
  });

  view.querySelector('#account').addEventListener('click', () => navigate('auth'));
  view.querySelector('#diagnostics')?.addEventListener('click', () => navigate('diagnostics'));
  view.querySelector('#privacy').addEventListener('click', () => {
    modal({
      title: t('settings.privacyTitle'),
      body: `<p>${esc(t('settings.privacyP1'))}</p><p>${esc(t('settings.privacyP2'))}</p><p>${esc(t('settings.privacyP3'))}</p><p>${esc(t('settings.privacyP4'))}</p>`,
      confirmText: t('app.done'),
      cancelText: ''
    });
  });

  view.querySelector('#clearData').addEventListener('click', async () => {
    const ok = await modal({ title: t('settings.clearTitle'), body: `<p>${esc(t('settings.clearBody'))}</p>`, confirmText: t('app.delete'), danger: true });
    if (!ok) return;
    for (const store of ['places', 'recents', 'queue', 'cache', 'downloads', 'votes', 'rides']) {
      await clearStore(store);
    }
    try {
      localStorage.removeItem('cholway.locale');
    } catch {
      /* storage blocked */
    }
    toast(t('settings.clearDone'));
    setLocale('en');
    navigate('home', {}, { replace: true });
  });

  if (!apiConfigured) view.insertAdjacentHTML('afterbegin', notice(esc(`${t('settings.services')}: ${t('app.notConfigured')}`), 'warn'));
}
