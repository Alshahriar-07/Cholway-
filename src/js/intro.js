/**
 * Short app launch intro. Runs once per session, respects reduced motion and
 * never blocks the app if animation or storage fails.
 */
const SESSION_KEY = 'cholway.introShown';

function reducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function alreadyShown() {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markShown() {
  try {
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    /* storage blocked */
  }
}

export function showIntro(label) {
  if (alreadyShown()) return Promise.resolve();
  markShown();

  const reduced = reducedMotion();
  const host = document.createElement('div');
  host.className = `intro${reduced ? ' intro--reduced' : ''}`;
  host.setAttribute('role', 'presentation');
  host.innerHTML = `
    <div class="intro-inner">
      <img class="intro-logo" src="/assets/icon.png" alt="" width="64" height="64" decoding="async">
      <div class="intro-word">CHOLWAY</div>
      <div class="intro-tag">${label || 'Navigate with confidence'}</div>
      <div class="intro-track" aria-hidden="true"><span></span></div>
    </div>`;
  document.body.append(host);
  document.body.classList.add('intro-running');

  const finish = () => {
    host.classList.add('intro--done');
    document.body.classList.remove('intro-running');
    setTimeout(() => host.remove(), reduced ? 20 : 260);
  };

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      finish();
      resolve();
    }, reduced ? 120 : 1150);
    host.addEventListener('click', () => {
      clearTimeout(timer);
      finish();
      resolve();
    });
    window.addEventListener('error', () => {
      clearTimeout(timer);
      finish();
      resolve();
    }, { once: true });
  });
}
