/**
 * Email + password authentication only.
 *
 * - Sign up: email, password, confirm password. Supabase sends a confirmation
 *   link and the screen waits for the user to open it.
 * - Sign in: email and password. A confirmed account signs in immediately.
 * - Sessions are persisted by the Supabase client and restored on start.
 * - There is no OTP, magic-link or phone login.
 */
import { navigate } from '../router.js';
import { setState } from '../state.js';
import {
  signInWithPassword,
  signUpWithPassword,
  resendConfirmation,
  getSession,
  currentUser
} from '../auth.js';
import { promptForPhone } from '../account.js';
import { supabaseConfigured } from '../config.js';
import { icon, esc, toast, notice } from '../ui.js';
import { t } from '../i18n.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function friendlyError(err) {
  const message = String(err?.message || '').toLowerCase();
  if (message.includes('invalid login credentials')) return t('auth.wrongCredentials');
  if (message.includes('email not confirmed')) return t('auth.confirmFirst');
  if (message.includes('already registered') || message.includes('already exists')) return t('auth.alreadyRegistered');
  if (message.includes('password') && (message.includes('at least') || message.includes('short'))) return t('auth.passwordShort');
  if (message.includes('rate limit') || message.includes('too many')) return t('auth.rateLimited');
  return err?.message || t('auth.failed');
}

/** A message left by a failed confirmation link, for example an expired one. */
function redirectError() {
  const params = new URLSearchParams(location.search);
  const description = params.get('error_description') || params.get('error');
  if (!description) return '';
  params.delete('error');
  params.delete('error_description');
  params.delete('error_code');
  const query = params.toString();
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash || '#/auth'}`);
  return String(description).replace(/\+/g, ' ');
}

export async function render(view) {
  const session = await getSession().catch(() => null);
  if (session) {
    navigate('home', {}, { replace: true });
    return;
  }

  let mode = 'signin'; // 'signin' | 'signup' | 'pending'
  let email = '';
  const linkError = redirectError();

  function formHtml() {
    if (mode === 'pending') {
      return `<div class="panel mt">
        <div class="auth-pending">
          ${icon('mail')}
          <h2 class="auth-pending-title">${esc(t('auth.pendingTitle'))}</h2>
          <p class="muted">${esc(t('auth.pendingBody', { email }))}</p>
          <p class="hint-line">${esc(t('auth.pendingHint'))}</p>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="toSignIn">${esc(t('auth.confirmedSignIn'))}</button>
        <button type="button" class="btn btn-secondary btn-block mt-sm" id="resend">${esc(t('auth.resend'))}</button>
      </div>`;
    }

    const creating = mode === 'signup';
    return `<div class="panel mt">
      <label class="field">
        <span>${esc(t('auth.email'))}</span>
        <input class="input" id="email" type="email" inputmode="email" autocomplete="email"
          value="${esc(email)}" placeholder="name@example.com">
      </label>
      <label class="field">
        <span>${esc(t('auth.password'))}</span>
        <input class="input" id="password" type="password" minlength="6"
          autocomplete="${creating ? 'new-password' : 'current-password'}">
      </label>
      ${creating
        ? `<label class="field">
            <span>${esc(t('auth.confirmPassword'))}</span>
            <input class="input" id="confirm" type="password" minlength="6" autocomplete="new-password">
          </label>`
        : ''}
      <button type="button" class="btn btn-primary btn-block" id="submit">
        ${esc(creating ? t('auth.createAccount') : t('auth.signIn'))}
      </button>
    </div>`;
  }

  function paint() {
    view.innerHTML = `<div class="page" aria-label="${esc(t('auth.title'))}">
      <div class="page-head">
        <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
        <h1 class="page-title">${esc(mode === 'signup' ? t('auth.createTitle') : t('auth.title'))}</h1>
      </div>

      ${!supabaseConfigured ? notice(esc(t('auth.notConfigured')), 'warn', 'lock') : ''}
      ${linkError && mode !== 'pending' ? notice(esc(t('auth.linkFailed')), 'warn', 'alert') : ''}

      ${mode === 'pending'
        ? ''
        : `<div class="filters mt-sm" role="group" aria-label="${esc(t('auth.modeLabel'))}">
            <button type="button" class="chip plain" data-mode="signin" aria-pressed="${mode === 'signin'}">${esc(t('auth.signIn'))}</button>
            <button type="button" class="chip plain" data-mode="signup" aria-pressed="${mode === 'signup'}">${esc(t('auth.signUp'))}</button>
          </div>`}

      <div id="authForm">${formHtml()}</div>

      ${mode === 'pending' ? '' : `<p class="hint-line">${esc(mode === 'signup' ? t('auth.signUpHint') : t('auth.signInHint'))}</p>`}
      <button type="button" class="btn btn-secondary btn-block mt" id="guest">${esc(t('auth.guest'))}</button>
    </div>`;

    view.querySelector('#back').addEventListener('click', () => navigate('profile'));

    view.querySelectorAll('[data-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        mode = button.dataset.mode;
        paint();
      });
    });

    view.querySelector('#guest').addEventListener('click', () => navigate('home'));

    if (mode === 'pending') {
      view.querySelector('#toSignIn').addEventListener('click', () => {
        mode = 'signin';
        paint();
      });
      view.querySelector('#resend').addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await resendConfirmation(email);
          toast(t('auth.resendDone'), 'good');
        } catch (err) {
          toast(friendlyError(err), 'bad');
        } finally {
          button.disabled = false;
        }
      });
      return;
    }

    const submit = view.querySelector('#submit');
    submit.disabled = !supabaseConfigured;
    if (!supabaseConfigured) submit.setAttribute('aria-disabled', 'true');
    submit.addEventListener('click', () => submitForm(submit));
    view.querySelector('#email')?.focus({ preventScroll: true });
  }

  async function submitForm(button) {
    const emailInput = view.querySelector('#email');
    const passwordInput = view.querySelector('#password');
    const confirmInput = view.querySelector('#confirm');
    const value = emailInput.value.trim();
    const password = passwordInput.value;
    const creating = mode === 'signup';

    if (!EMAIL_RE.test(value)) {
      toast(t('auth.invalidEmail'), 'bad');
      return;
    }
    if (password.length < 6) {
      toast(t('auth.passwordNeeded'), 'bad');
      return;
    }
    if (creating && password !== confirmInput.value) {
      toast(t('auth.passwordMismatch'), 'bad');
      return;
    }

    button.disabled = true;
    email = value;
    try {
      if (creating) {
        const result = await signUpWithPassword(value, password);
        if (result.needsConfirmation) {
          mode = 'pending';
          paint();
          return;
        }
        await finish();
        return;
      }
      await signInWithPassword(value, password);
      await finish();
    } catch (err) {
      toast(friendlyError(err), 'bad');
    } finally {
      button.disabled = false;
    }
  }

  async function finish() {
    const user = await currentUser().catch(() => null);
    setState({ user });
    toast(t('auth.success'), 'good');
    navigate('home', {}, { replace: true });
    // Ask once for the phone number if the profile has none yet.
    promptForPhone({ force: true }).catch(() => {});
  }

  paint();
}
