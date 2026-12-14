import { savedPlaces, deletePlace, recents } from '../storage.js';
import { navigate } from '../router.js';
import { setState } from '../state.js';
import { icon, esc, toast, emptyState, modal } from '../ui.js';
import { t } from '../i18n.js';

export async function render(view) {
  const [places, recent] = await Promise.all([savedPlaces(), recents()]);

  function rowHtml(row) {
    const label = row.label === 'home' ? t('profile.home') : row.label === 'office' ? t('profile.office') : t('profile.recent');
    return `<div class="list-row">
      ${icon(row.label === 'home' ? 'home' : row.label === 'office' ? 'flag' : 'clock')}
      <button type="button" class="grow" data-use="${esc(row.id)}" style="text-align:start">
        <span>${esc(row.name)}<span class="sub">${esc(label)}</span></span>
      </button>
      <button type="button" class="icon-btn" data-del="${esc(row.id)}" aria-label="${esc(t('app.delete'))}">${icon('trash')}</button>
    </div>`;
  }

  view.innerHTML = `<div class="page" aria-label="${esc(t('profile.savedTitle'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <h1 class="page-title">${esc(t('profile.savedTitle'))}</h1>
      <span class="spacer"></span>
      <button type="button" class="text-btn tiny" id="addPlace">${icon('plus')} ${esc(t('profile.addPlace'))}</button>
    </div>
    ${places.length ? `<div class="list">${places.map(rowHtml).join('')}</div>` : emptyState(t('profile.emptySaved'), t('profile.emptyRecent'), 'pin')}
    <div class="section-title"><span>${esc(t('profile.recent'))}</span></div>
    ${recent.length ? `<div class="list">${recent.slice(0, 8).map((row) => `<button type="button" class="list-row" data-recent="${esc(row.id)}">${icon('clock')}<span>${esc(row.name)}<span class="sub">${esc(t('profile.recent'))}</span></span>${icon('chevron')}</button>`).join('')}</div>` : `<p class="hint-line">${esc(t('profile.emptyRecent'))}</p>`}
    <p class="hint-line">${esc(t('profile.localNote'))}</p>
  </div>`;

  view.querySelector('#back').addEventListener('click', () => navigate('profile'));
  view.querySelector('#addPlace').addEventListener('click', async () => {
    const result = await modal({
      title: t('profile.addPlace'),
      body: `<div class="stack-sm">
        <label class="list-row"><span>${esc(t('profile.home'))}</span><input type="radio" name="label" value="home" class="right" checked></label>
        <label class="list-row"><span>${esc(t('profile.office'))}</span><input type="radio" name="label" value="office" class="right"></label>
      </div>`,
      confirmText: t('app.save')
    });
    if (!result) return;
    if (result.label === 'office') navigate('search', { target: 'to', label: 'office' });
    else navigate('search', { target: 'to', label: 'home' });
  });

  view.querySelectorAll('[data-use]').forEach((button) => {
    button.addEventListener('click', () => {
      const row = places.find((p) => p.id === button.dataset.use);
      if (!row) return;
      setState({ to: { name: row.name, lat: row.lat, lon: row.lon } });
      navigate('navigation');
    });
  });

  view.querySelectorAll('[data-del]').forEach((button) => {
    button.addEventListener('click', async () => {
      const ok = await modal({ title: t('app.delete'), body: `<p>${esc(t('profile.emptySaved'))}</p>`, confirmText: t('app.delete'), danger: true });
      if (!ok) return;
      await deletePlace(button.dataset.del);
      toast(t('profile.deleted'));
      navigate('saved', {}, { replace: true });
    });
  });

  view.querySelectorAll('[data-recent]').forEach((button) => {
    button.addEventListener('click', () => {
      const row = recent.find((r) => r.id === button.dataset.recent);
      if (!row) return;
      setState({ to: { name: row.name, lat: row.lat, lon: row.lon } });
      navigate('navigation');
    });
  });
}
