import { REPORT_TYPES, createReport } from '../community.js';
import { getState } from '../state.js';
import { permissionState, GEO, locate, permissionHelp } from '../location.js';
import { accuracyText } from '../location.js';
import { icon, esc, toast, notice, modal } from '../ui.js';
import { navigate } from '../router.js';
import { t } from '../i18n.js';

export async function render(view) {
  const prefill = getState().reportPrefill || {};
  let type = prefill.type || 'accident';
  let position = getState().position || null;
  let photo = null;
  const permission = await permissionState();

  view.innerHTML = `<div class="page" aria-label="${esc(t('report.title'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <h1 class="page-title">${esc(t('report.title'))}</h1>
    </div>

    <div class="section-title"><span>${esc(t('report.what'))}</span></div>
    <div class="report-grid" role="group" aria-label="${esc(t('report.what'))}">
      ${REPORT_TYPES.map((item) => `<button type="button" class="report-type" data-type="${item.id}" aria-pressed="${item.id === type}">${icon(item.icon, '', 16)}<br>${esc(t(item.labelKey))}</button>`).join('')}
    </div>

    <div class="panel mt">
      <div class="between">
        <div class="loc-head row">${icon('pin')}<span>${esc(t('report.location'))}</span></div>
        <button type="button" class="text-btn tiny" id="locateBtn">${esc(permission === GEO.DENIED ? t('home.locationHelp') : t('home.enableLocation'))}</button>
      </div>
      <p class="muted tiny" id="locValue">${esc(
        position ? `${accuracyText(position.accuracy) || t('report.locationFound')}` : permission === GEO.DENIED ? t('error.locationDenied') : t('report.locationUnknown')
      )}</p>
      <p class="hint-line">${esc(t('report.noLocationNote'))}</p>
    </div>

    <label class="field mt">
      <span>${esc(t('report.description'))}</span>
      <textarea class="textarea" id="desc" maxlength="240" placeholder="${esc(t('report.descriptionPlaceholder'))}">${esc(prefill.description || '')}</textarea>
    </label>

    <div class="mt">
      <span class="muted tiny">${esc(t('report.photo'))}</span>
      <button type="button" class="photo-btn mt-sm" id="photoBtn">${icon('camera')} ${esc(t('report.addPhoto'))}</button>
      <div id="photoOut"></div>
      <input type="file" id="photoInput" accept="image/*" capture="environment" hidden>
    </div>

    <button type="button" class="btn btn-primary btn-block mt" id="submit">${esc(t('report.submit'))}</button>
    <p class="hint-line">${esc(t('report.offlineNote'))}</p>
  </div>`;

  view.querySelector('#back').addEventListener('click', () => navigate('community'));

  view.querySelectorAll('[data-type]').forEach((button) => {
    button.addEventListener('click', () => {
      type = button.dataset.type;
      view.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
    });
  });

  async function requestLocation() {
    const value = view.querySelector('#locValue');
    value.textContent = t('home.locating');
    try {
      const pos = await locate();
      position = pos;
      value.textContent = `${t('report.locationFound')} · ${accuracyText(pos.accuracy)}`;
      toast(t('report.locationFound'), 'good');
    } catch (err) {
      value.textContent = err.message;
      if (err.code === GEO.DENIED) {
        await modal({ title: t('home.locationDeniedTitle'), body: `<p>${esc(permissionHelp())}</p>`, confirmText: t('app.done'), cancelText: '' });
      }
    }
  }

  view.querySelector('#locateBtn').addEventListener('click', requestLocation);

  view.querySelector('#photoBtn').addEventListener('click', () => view.querySelector('#photoInput').click());
  view.querySelector('#photoInput').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      toast(t('report.photoTooBig'), 'bad');
      return;
    }
    try {
      photo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error(t('report.photoError')));
        reader.readAsDataURL(file);
      });
      view.querySelector('#photoOut').innerHTML = `<div class="photo-preview"><img src="${photo}" alt=""><span>${esc(t('report.photoAttached'))}</span></div>`;
    } catch (err) {
      toast(err.message, 'bad');
    }
  });

  view.querySelector('#submit').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const description = view.querySelector('#desc').value.trim();
    if (description.length < 5) {
      toast(t('report.descTooShort'), 'bad');
      return;
    }
    if (!position) {
      const ok = await modal({ title: t('report.noLocationTitle'), body: `<p>${esc(t('report.noLocationBody'))}</p>`, confirmText: t('report.submitAnyway') });
      if (!ok) return;
    }
    button.disabled = true;
    try {
      const result = await createReport({
        type,
        description,
        lat: position?.lat ?? null,
        lon: position?.lon ?? null,
        photo
      });
      if (result.duplicate) {
        toast(t('community.voteSaved'));
      } else if (result.queued) {
        toast(t('report.queued'), 'good');
      } else {
        toast(t('report.submitted'), 'good');
      }
      navigate('community', {}, { replace: true });
    } catch (err) {
      button.disabled = false;
      if (err.code === 'AUTH_REQUIRED') {
        toast(t('app.signInRequired'), 'bad');
        navigate('auth');
        return;
      }
      toast(err.message || t('error.network'), 'bad');
    }
  });
}
