import { loadDataset, datasetInfo, refreshDataset } from '../transit.js';
import { all, put, remove } from '../storage.js';
import { getState } from '../state.js';
import { goBack } from '../router.js';
import { icon, esc, toast, notice, bn, relativeTime, emptyState } from '../ui.js';

const REGIONS = [
  { id: 'dhaka', name: 'ঢাকা জেলা', bbox: [23.65, 90.28, 23.92, 90.52] },
  { id: 'gazipur', name: 'গাজীপুর জেলা', bbox: [23.92, 90.3, 24.12, 90.55] },
  { id: 'narayanganj', name: 'নারায়ণগঞ্জ জেলা', bbox: [23.52, 90.4, 23.75, 90.65] },
  { id: 'narsingdi', name: 'নরসিংদী জেলা', bbox: [23.82, 90.6, 24.05, 90.85] }
];

function inBox(item, bbox) {
  return item.lat >= bbox[0] && item.lat <= bbox[2] && item.lon >= bbox[1] && item.lon <= bbox[3];
}

function bytesText(bytes) {
  if (!bytes) return 'তথ্য নেই';
  if (bytes < 1024) return `${bn(bytes)} বাইট`;
  if (bytes < 1024 * 1024) return `${bn((bytes / 1024).toFixed(1))} কিলোবাইট`;
  return `${bn((bytes / 1024 / 1024).toFixed(1))} মেগাবাইট`;
}

export async function render(view) {
  view.innerHTML = `<div class="page" aria-label="অফলাইন ম্যাপ">
    <div class="page-head">
      <button class="back-btn" id="backBtn" aria-label="ফিরে যান">${icon('back')}</button>
      <h1>অফলাইন ম্যাপ</h1>
    </div>
    <p class="muted">নেট ছাড়াই ব্যবহারের জন্য স্টপ, রুট ও ভাড়ার ডেটা ডাউনলোড করুন।</p>
    <div id="storageLine" class="hint-line"></div>
    <div id="downloaded"></div>
    <div class="section-title"><span>আরও এলাকা</span></div>
    <div class="list-group" id="regions"></div>
    <div class="list-group mt">
      <button class="list-row" id="refreshData">${icon('refresh')}<span>সর্বশেষ ডেটা নামান</span><span class="val">${getState().online ? 'অনলাইন' : 'অফলাইন'}</span></button>
      <button class="list-row" id="cacheStatus">${icon('shield')}<span>ক্যাশ করা ডেটাসেট</span><span class="val" id="cacheCount">তথ্য নেই</span></button>
    </div>
    ${notice('পাবলিক টাইল সার্ভার থেকে ম্যাপ টাইল বাল্ক ডাউনলোড করা হয় না। প্যাকেজে স্টপ, রুট, ভাড়া ও অ্যাপ ডেটা থাকে — পূর্ণ ম্যাপ ইমেজারির জন্য licensed offline package দরকার।', 'warn')}
  </div>`;

  view.querySelector('#backBtn').addEventListener('click', () => goBack('profile'));

  const downloadedHost = view.querySelector('#downloaded');
  const regionsHost = view.querySelector('#regions');
  const storageLine = view.querySelector('#storageLine');

  async function storageUsage() {
    try {
      if (navigator.storage?.estimate) {
        const { usage } = await navigator.storage.estimate();
        storageLine.textContent = `অ্যাপ ডেটা ব্যবহার: ${bytesText(usage)}`;
      }
    } catch {
      storageLine.textContent = '';
    }
  }

  async function paint() {
    const rows = (await all('downloads')).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    if (!rows.length) {
      downloadedHost.innerHTML = notice('এখনো কোনো এলাকা ডাউনলোড করা হয়নি।', '', 'download');
    } else {
      downloadedHost.innerHTML = `<div class="section-title"><span>ডাউনলোড করা এলাকা</span></div>
        <div class="list-group">${rows
          .map(
            (row) => `<div class="list-row">
              ${icon('download')}
              <span>${esc(row.name)}<span class="sub">${bn(row.routeCount)} রুট · ${bn(row.stopCount)} স্টপ · ${bytesText(row.bytes)} · ${esc(relativeTime(row.createdAt))}</span></span>
              <button class="val" data-del="${esc(row.id)}" aria-label="${esc(row.name)} ডাউনলোড মুছুন">${icon('close')}</button>
            </div>`
          )
          .join('')}</div>`;
      downloadedHost.querySelectorAll('[data-del]').forEach((button) => {
        button.addEventListener('click', async () => {
          await remove('downloads', button.dataset.del);
          toast('প্যাকেজ মুছে ফেলা হয়েছে');
          paint();
          storageUsage();
        });
      });
    }

    const have = new Set(rows.map((r) => r.id));
    regionsHost.innerHTML = REGIONS.map(
      (region) => `<button class="list-row" data-region="${region.id}" ${have.has(region.id) ? 'aria-disabled="true"' : ''}>
        ${icon('download')}<span>${esc(region.name)}</span>
        <span class="val">${have.has(region.id) ? 'সংরক্ষিত' : 'নামান'}${icon('chevron')}</span>
      </button>`
    ).join('');
    regionsHost.querySelectorAll('[data-region]').forEach((button) => {
      button.addEventListener('click', () => download(button.dataset.region, button));
    });
  }

  async function download(regionId, button) {
    const region = REGIONS.find((r) => r.id === regionId);
    if (!region || button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    const progress = document.createElement('div');
    progress.className = 'bar-track';
    progress.innerHTML = '<div class="bar-fill"></div>';
    button.after(progress);
    const fill = progress.firstElementChild;
    const setProgress = (percent) => {
      fill.style.width = `${percent}%`;
    };

    try {
      setProgress(8);
      const { data, source } = await loadDataset({ force: false });
      setProgress(35);
      const stops = (data.stops || []).filter((s) => inBox(s, region.bbox));
      const places = (data.places || []).filter((p) => inBox(p, region.bbox));
      const stopIds = new Set(stops.map((s) => s.id));
      const routes = (data.routes || []).filter((r) => (r.stops || []).every((id) => stopIds.has(id)) && (r.stops || []).length > 1);
      setProgress(62);
      if (!stops.length) throw new Error('এই এলাকার কোনো ডেটা এখনো ডেটাসেটে নেই');
      const payload = { region: region.name, bbox: region.bbox, stops, places, routes, version: data.version || null, source };
      const bytes = new Blob([JSON.stringify(payload)]).size;
      await new Promise((resolve) => setTimeout(resolve, 180));
      setProgress(82);
      await put('downloads', {
        id: region.id,
        name: region.name,
        bbox: region.bbox,
        routeCount: routes.length,
        stopCount: stops.length,
        bytes,
        version: data.version || null,
        source,
        createdAt: new Date().toISOString(),
        data: payload
      });
      setProgress(100);
      toast(`${region.name} সংরক্ষিত হয়েছে`, 'good');
      setTimeout(() => progress.remove(), 500);
      paint();
      storageUsage();
    } catch (err) {
      progress.remove();
      button.removeAttribute('aria-disabled');
      toast(err.message, 'bad');
    }
  }

  view.querySelector('#refreshData').addEventListener('click', async () => {
    try {
      await refreshDataset();
      const info = datasetInfo();
      view.querySelector('#cacheCount').textContent = `${bn(info.count)} রুট`;
      toast(`ডেটাসেট আপডেট হয়েছে (${info.count} রুট)`, 'good');
    } catch (err) {
      toast(err.message, 'bad');
    }
  });
  view.querySelector('#cacheStatus').addEventListener('click', () => {
    const info = datasetInfo();
    toast(info.count ? `${bn(info.count)} রুট · ${info.version || 'ভার্সন নেই'}` : 'ক্যাশ খালি');
  });

  const info = datasetInfo();
  view.querySelector('#cacheCount').textContent = `${bn(info.count)} রুট`;
  await paint();
  storageUsage();
}
