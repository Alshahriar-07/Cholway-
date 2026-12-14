import { navigate } from '../router.js';
import { getState, setState } from '../state.js';
import {
  signInWithEmail,
  verifyEmailCode,
  signInWithPassword,
  signUpWithPassword,
  getSession,
  currentUser
} from '../auth.js';
import { supabaseConfigured } from '../config.js';
import { icon, esc, toast, notice } from '../ui.js';
import { t } from '../i18n.js';

export async function render(view) {
  let mode = 'code';
  let stage = 'identify';
  let email = '';

  view.innerHTML = `<div class="page" aria-label="${esc(t('auth.title'))}">
    <div class="page-head">
      <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
      <h1 class="page-title">${esc(t('auth.title'))}</h1>
    </div>

    ${!supabaseConfigured ? notice(esc(t('auth.notConfigured')), 'warn', 'lock') : ''}

    <div class="panel mt">
      <label class="field">
        <span>${esc(t('auth.email'))}</span>
        <input class="input" id="email" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com">
      </label>

      <div id="codeBlock" class="field hidden">
        <span>${esc(t('auth.code'))}</span>
        <input class="input" id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8">
      </div>

      <div id="passwordBlock" class="field hidden">
        <span>${esc(t('auth.password'))}</span>
        <input class="input" id="password" type="password" autocomplete="current-password">
      </div>

      <button type="button" class="btn btn-primary btn-block" id="primaryBtn">${esc(t('auth.sendCode'))}</button>
      <button type="button" class="text-btn" id="switchMode">${esc(t('auth.passwordHint'))}</button>
    </div>

    <p class="hint-line">${esc(t('auth.hint'))}</p>
    <button type="button" class="btn btn-secondary btn-block mt" id="guest">${esc(t('auth.guest'))}</button>
  </div>`;

  const emailInput = view.querySelector('#email');
  const primary = view.querySelector('#primaryBtn');
  const codeBlock = view.querySelector('#codeBlock');
  const passwordBlock = view.querySelector('#passwordBlock');
  const switchButton = view.querySelector('#switchMode');

  view.querySelector('#back').addEventListener('click', () => navigate('profile'));
  view.querySelector('#guest').addEventListener('click', () => navigate('home'));

  function paint() {
    if (mode === 'code') {
      codeBlock.classList.toggle('hidden', stage !== 'code');
      passwordBlock.classList.add('hidden');
      primary.textContent = stage === 'code' ? t('auth.verify') : t('auth.sendCode');
      switchButton.textContent = t('auth.passwordHint');
    } else {
      codeBlock.classList.add('hidden');
      passwordBlock.classList.remove('hidden');
      primary.textContent = stage === 'signup' ? t('auth.verify') : t('auth.passwordSignIn');
      switchButton.textContent = t('auth.passwordHint');
    }
    primary.disabled = !supabaseConfigured;
    if (!supabaseConfigured) primary.setAttribute('aria-disabled', 'true');
  }

  switchButton.addEventListener('click', async () => {
    if (mode === 'code') {
      mode = 'password';
      stage = 'password';
    } else {
      mode = 'code';
      stage = 'identify';
    }
    paint();
  });

  primary.addEventListener('click', async () => {
    const value = emailInput.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      toast(t('auth.invalidEmail'), 'bad');
      return;
    }
    primary.disabled = true;
    try {
      if (mode === 'code') {
        if (stage === 'identify') {
          await signInWithEmail(value);
          email = value;
          stage = 'code';
          toast(t('auth.codeSent'), 'good');
          paint();
          view.querySelector('#code')?.focus();
        } else {
          const code = view.querySelector('#code').value.trim();
          if (!code) throw new Error(t('auth.codeRequired'));
          await verifyEmailCode(email, code);
          toast(t('auth.success'), 'good');
          await finish();
        }
      } else {
        const password = view.querySelector('#password').value;
        if (password.length < 6) throw new Error(t('auth.passwordNeeded'));
        try {
          await signInWithPassword(value, password);
        } catch (err) {
          if (String(err.message || '').toLowerCase().includes('invalid')) {
            await signUpWithPassword(value, password);
            toast(t('auth.codeSent'), 'good');
          } else {
            throw err;
          }
        }
        toast(t('auth.success'), 'good');
        await finish();
      }
    } catch (err) {
      toast(err.message || t('auth.failed'), 'bad');
    } finally {
      primary.disabled = false;
    }
  });

  async function finish() {
    const session = await getSession();
    const user = session ? await currentUser() : null;
    setState({ user });
    navigate('profile', {}, { replace: true });
  }

  paint();
}
