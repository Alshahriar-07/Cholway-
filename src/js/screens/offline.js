import { datasetInfo, refreshDataset } from '../transit.js';
import { all, put, remove, clear } from '../storage.js';
import { loadDataset } from '../transit.js';
import { icon, esc, toast, relativeTime, notice, emptyState } from '../ui.js';
import { navigate } from '../router.js';
import { t } from '../i18n.js';

const AREAS = [
  { id: 'dhaka', labelKey: 'offline.dhaka' },
  { id: 'gazipur', labelKey: 'offline.gazipur' },
  { id: 'narayanganj', labelKey: 'offline.narayanganj' },
  { id: 'narsingdi', labelKey: 'offline.narsingdi' }
];

async function storageText() {
  try {
    if (navigator.storage?.estimate) {
      const { usage } = await navigator.storage.estimate();
      const mb = (usage || 0) / (1024 * 1024);
      return mb < 1 ? `${Math.round(usage / 1024)} KB` : `${mb.toFixed(1)} MB`;
    }
  } catch {
    /* not supported */
  }
  return '—';
}

export async function render(view) {
  const [downloads, info, storage] = await Promise.all([all('downloads'), Promise.resolve(datasetInfo()), storageText()]);
  const downloaded = new Set(downloads.map((row) => row.id));

  function areaRow(area) {
    const row = downloads.find((d) => d.id === area.id);
    return `<div class="list-row">
      ${icon('globe')}
      <span class="grow">${esc(t(area.labelKey))}<span class="sub">${row ? `${esc(t('offline.cachedValue', { n: row.routes }))} · ${esc(relativeTime(row.updatedAt))}` : esc(t('offline.noData'))}</span></span>
      ${row
        ? `<button type="button" class="icon-btn" data-delete="${area.id}" aria-label="${esc(t('offline.delete'))}">${icon('trash')}</button>`
        : `<button type="button" class="btn btn-secondary btn-sm" data-download="${area.id}" data-label="${esc(t(area.labelKey))}">${esc(t('offline.download'))}</button>`}
    </div>`;
  }

  view.innerHTML = `<div class="page" aria-label="${esc(t('offline.title'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <h1 class="page-title">${esc(t('offline.title'))}</h1>
    </div>
    <p class="muted">${esc(t('offline.subtitle'))}</p>
    <p class="hint-line">${esc(t('offline.storage', { size: storage }))}</p>

    <div class="section-title"><span>${esc(t('offline.downloaded'))}</span></div>
    ${downloads.length
      ? `<div class="list">${downloads.map((row) => `<div class="list-row">${icon('download')}<span class="grow">${esc(row.name || row.id)}<span class="sub">${esc(t('offline.cachedValue', { n: row.routes }))} · ${esc(relativeTime(row.updatedAt))}</span></span><button type="button" class="icon-btn" data-delete="${esc(row.id)}" aria-label="${esc(t('offline.delete'))}">${icon('trash')}</button></div>`).join('')}</div>`
      : `<p class="hint-line">${esc(t('offline.noDownloads'))}</p>`}

    <div class="section-title"><span>${esc(t('offline.more'))}</span></div>
    <div class="list">${AREAS.map(areaRow).join('')}</div>

    ${info.hasData ? '' : notice(esc(t('data.none')), 'warn')}
    <button type="button" class="btn btn-secondary btn-block mt" id="refresh">${icon('refresh')} ${esc(t('offline.refresh'))}</button>
    <p class="hint-line">${esc(t('offline.note'))}</p>
  </div>`;

  view.querySelector('#back').addEventListener('click', () => navigate('settings'));

  view.querySelectorAll('[data-download]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const { data } = await loadDataset({ force: true });
        const routes = data?.routes?.length || 0;
        if (!routes) {
          toast(t('offline.noData'), 'bad');
          button.disabled = false;
          return;
        }
        await put('downloads', {
          id: button.dataset.download,
          name: button.dataset.label,
          routes,
          stops: data.stops?.length || 0,
          updatedAt: new Date().toISOString()
        });
        toast(t('offline.downloadedToast', { area: button.dataset.label }), 'good');
        navigate('offline', {}, { replace: true });
      } catch (err) {
        button.disabled = false;
        toast(err.message, 'bad');
      }
    });
  });

  view.querySelectorAll('[data-delete]').forEach((button) => {
    button.addEventListener('click', async () => {
      await remove('downloads', button.dataset.delete);
      toast(t('offline.deleted'));
      navigate('offline', {}, { replace: true });
    });
  });

  view.querySelector('#refresh').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      const { data } = await refreshDataset();
      toast(t('offline.updated', { n: data?.routes?.length || 0 }), 'good');
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      event.currentTarget.disabled = false;
    }
  });
}
