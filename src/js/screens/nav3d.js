import { getState } from '../state.js';
import { navigate, goBack } from '../router.js';
import { startWatch, stopWatch } from '../map.js';
import { icon, esc, toast, distanceText, modal, durationText } from '../ui.js';
import { t, localeTag, num } from '../i18n.js';

const MODE_KEYS = {
  walk: 'mode.walk',
  bus: 'mode.bus',
  minibus: 'mode.minibus',
  leguna: 'mode.leguna',
  cng: 'mode.cng',
  rickshaw: 'mode.rickshaw',
  car: 'mode.car',
  train: 'mode.train',
  ferry: 'mode.ferry',
  metro: 'mode.metro'
};

function modeName(mode) {
  return t(MODE_KEYS[mode] || 'nav.title');
}

function buildSteps(journey) {
  if (!journey) return [];
  const steps = [];
  for (const leg of journey.legs || []) {
    if (leg.mode === 'walk') {
      steps.push({
        title: leg.distanceM ? t('nav3d.walkTo', { distance: distanceText(leg.distanceM) }) : t('mode.walk'),
        detail: leg.exitName ? t('nav3d.walkDetail', { place: leg.exitName }) : t('nav.dest'),
        mode: 'walk'
      });
    } else {
      steps.push({
        title: t('nav3d.take', { mode: modeName(leg.mode) }),
        detail: t('nav3d.transitDetail', { from: leg.boardName || t('nav.origin'), to: leg.exitName || t('nav.dest') }),
        mode: leg.mode
      });
    }
  }
  steps.push({ title: t('nav3d.arrived'), detail: journey.toName || t('route.title'), mode: 'done' });
  return steps;
}

export async function render(view) {
  const journey = getState().journey;
  if (!journey) {
    view.innerHTML = `<div class="page"><div class="page-head"><button type="button" class="back-btn" id="b" aria-label="${esc(t('app.back'))}">${icon('back')}</button><h1 class="page-title">${esc(t('nav.title'))}</h1></div>
      <div class="notice warn">${esc(t('nav3d.noRoute'))}</div>
      <button type="button" class="btn btn-primary btn-block mt" id="go">${esc(t('home.findRoute'))}</button></div>`;
    view.querySelector('#b').addEventListener('click', () => goBack('home'));
    view.querySelector('#go').addEventListener('click', () => navigate('navigation'));
    return;
  }

  const steps = buildSteps(journey);
  let index = 0;
  let voice = true;

  view.innerHTML = `<section class="nav3d" aria-label="${esc(t('nav3d.voiceEnabled'))}">
    <div class="nav3d-card">
      <span class="turn">${icon(index === 0 ? 'nav' : 'turn', '', 30)}</span>
      <div class="grow">
        <div class="nav3d-distance" id="navTitle">${esc(steps[0].title)}</div>
        <div class="nav3d-text" id="navDetail">${esc(steps[0].detail)}</div>
      </div>
    </div>
    <div class="nav3d-stage">
      <p id="navStage">${esc(steps[0].mode === 'walk' ? t('nav3d.stepNote') : t('nav3d.vehicleNote'))}</p>
    </div>
    <div class="nav3d-speed" id="speedBox">${esc(t('nav3d.speed'))}: ${esc(t('nav3d.speedUnknown'))}</div>
    <div class="nav3d-bottom">
      <div class="remaining">
        <b>${durationText(journey.totalMinutes)}</b>
        <span>${esc(t('nav3d.totalTime'))} · ${esc(t('nav3d.remaining'))}</span>
      </div>
      <button type="button" class="nav3d-btn" id="voiceBtn" aria-label="${esc(t('nav3d.voiceOn'))}" aria-pressed="true">${icon('volume')}</button>
      <button type="button" class="nav3d-end" id="endBtn">${esc(t('nav3d.end'))}</button>
    </div>
    <div class="nav3d-steps">
      <button type="button" id="prevStep">${icon('chevron-left', '', 16)} ${esc(t('nav3d.prev'))}</button>
      <button type="button" id="nextStep">${esc(t('nav3d.next'))} ${icon('chevron', '', 16)}</button>
    </div>
  </section>`;

  const titleEl = view.querySelector('#navTitle');
  const detailEl = view.querySelector('#navDetail');
  const speedBox = view.querySelector('#speedBox');
  const voiceBtn = view.querySelector('#voiceBtn');

  function speak() {
    if (!voice || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const text = `${steps[index].title}. ${steps[index].detail}`;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = localeTag();
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
    } catch {
      /* speech is optional */
    }
  }

  function paint() {
    const step = steps[index];
    titleEl.textContent = step.title;
    detailEl.textContent = step.detail;
    const stage = view.querySelector('#navStage');
    if (step.mode === 'walk') stage.textContent = t('nav3d.stepNote');
    else if (step.mode === 'done') stage.textContent = journey.toName || '';
    else stage.textContent = t('nav3d.vehicleNote');
    speak();
  }

  view.querySelector('#nextStep').addEventListener('click', () => {
    if (index < steps.length - 1) {
      index += 1;
      paint();
    }
  });
  view.querySelector('#prevStep').addEventListener('click', () => {
    if (index > 0) {
      index -= 1;
      paint();
    }
  });

  voiceBtn.addEventListener('click', () => {
    voice = !voice;
    voiceBtn.setAttribute('aria-pressed', String(voice));
    voiceBtn.setAttribute('aria-label', t(voice ? 'nav3d.voiceOn' : 'nav3d.voiceOff'));
    voiceBtn.innerHTML = icon(voice ? 'volume' : 'volume-off');
    if (!voice && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    toast(t(voice ? 'nav3d.voiceEnabled' : 'nav3d.voiceDisabled'));
  });

  view.querySelector('#endBtn').addEventListener('click', async () => {
    const ok = await modal({ title: t('nav3d.endTitle'), body: `<p>${esc(t('nav3d.endBody'))}</p>`, confirmText: t('nav3d.endConfirm') });
    if (!ok) return;
    stopWatch();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    navigate('home');
  });

  startWatch(
    (position) => {
      if (position.speed != null && Number.isFinite(position.speed)) {
        speedBox.innerHTML = `${esc(t('nav3d.speed'))}: <b>${num(Math.round(position.speed * 3.6))}</b> km/h`;
      } else {
        speedBox.textContent = `${t('nav3d.speed')}: ${t('nav3d.speedUnknown')}`;
      }
    },
    (err) => {
      speedBox.textContent = `${t('nav3d.speed')}: ${t('nav3d.speedUnknown')}`;
      const stage = view.querySelector('#navStage');
      if (stage) stage.textContent = err.message;
    }
  );

  paint();
}
