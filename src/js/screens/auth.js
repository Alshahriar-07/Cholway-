/**
 * Email + password authentication screen.
 *
 * Modes: sign in, create account, email verification pending, forgot password,
 * password-reset link sent, and set a new password from a recovery link.
 *
 * There is no OTP, magic-link or phone login. The confirmation link is required
 * only when an account is created; verified users sign in with a password.
 */
import { navigate } from '../router.js';
import { setState, getState } from '../state.js';
import {
  signInWithPassword,
  signUpWithPassword,
  resendConfirmation,
  requestPasswordReset,
  updatePassword,
  getSession,
  currentUser,
  authUrlError,
  recoveryRequested,
  clearRecoveryRequest,
  onAuthChange
} from '../auth.js';
import { promptForPhone } from '../account.js';
import { supabaseConfigured } from '../config.js';
import { icon, esc, toast, notice } from '../ui.js';
import { t } from '../i18n.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PENDING_KEY = 'cholway.pendingEmail';

function storedEmail() {
  try {
    return sessionStorage.getItem(PENDING_KEY) || '';
  } catch {
    return '';
  }
}

function rememberEmail(email) {
  try {
    if (email) sessionStorage.setItem(PENDING_KEY, email);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* session storage can be blocked */
  }
}

function friendlyError(err) {
  const message = String(err?.message || '').toLowerCase();
  if (message.includes('invalid login credentials')) return t('auth.wrongCredentials');
  if (message.includes('email not confirmed')) return t('auth.confirmFirst');
  if (message.includes('already registered') || message.includes('already exists')) return t('auth.alreadyRegistered');
  if (message.includes('expired') || message.includes('invalid token') || message.includes('token has expired')) return t('auth.linkExpired');
  if (message.includes('password') && (message.includes('at least') || message.includes('short') || message.includes('characters'))) return t('auth.passwordShort');
  if (message.includes('rate limit') || message.includes('too many')) return t('auth.rateLimited');
  if (message.includes('different from the old')) return t('auth.passwordSame');
  if (message.includes('schema cache') || message.includes('profiles')) return t('auth.profileMissing');
  return err?.message || t('auth.failed');
}

export async function render(view) {
  const session = await getSession().catch(() => null);
  const recovery = recoveryRequested();
  if (session && !recovery) {
    navigate('home', {}, { replace: true });
    return;
  }

  let mode = recovery ? 'reset' : 'signin'; // signin | signup | pending | forgot | resetSent | reset
  let email = storedEmail();
  const linkError = authUrlError();
  let resendTimer = null;

  function field(label, id, options = {}) {
    return `<label class="field">
      <span>${esc(label)}</span>
      <input class="input" id="${id}" type="${options.type || 'text'}"
        ${options.autocomplete ? `autocomplete="${options.autocomplete}"` : ''}
        ${options.minlength ? `minlength="${options.minlength}"` : ''}
        ${options.inputmode ? `inputmode="${options.inputmode}"` : ''}
        ${options.value ? `value="${esc(options.value)}"` : ''}
        ${options.placeholder ? `placeholder="${esc(options.placeholder)}"` : ''}>
    </label>`;
  }

  function formHtml() {
    if (mode === 'pending') {
      return `<div class="panel mt">
        <div class="auth-pending">
          ${icon('mail')}
          <h2 class="auth-pending-title">${esc(t('auth.pendingTitle'))}</h2>
          <p class="muted">${esc(email ? t('auth.pendingBody', { email }) : t('auth.pendingBodyNoEmail'))}</p>
          <p class="hint-line">${esc(t('auth.pendingHint'))}</p>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="toSignIn">${esc(t('auth.confirmedSignIn'))}</button>
        <button type="button" class="btn btn-secondary btn-block mt-sm" id="resend" ${email ? '' : 'disabled'}>${esc(t('auth.resend'))}</button>
      </div>`;
    }

    if (mode === 'resetSent') {
      return `<div class="panel mt">
        <div class="auth-pending">
          ${icon('mail')}
          <h2 class="auth-pending-title">${esc(t('auth.resetSentTitle'))}</h2>
          <p class="muted">${esc(t('auth.resetSentBody', { email }))}</p>
          <p class="hint-line">${esc(t('auth.pendingHint'))}</p>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="toSignIn">${esc(t('auth.backToSignIn'))}</button>
      </div>`;
    }

    if (mode === 'reset') {
      if (!session) {
        return `<div class="panel mt">
          ${notice(esc(t('auth.resetSessionMissing')), 'warn', 'lock')}
          <button type="button" class="btn btn-secondary btn-block mt-sm" id="toSignIn">${esc(t('auth.backToSignIn'))}</button>
        </div>`;
      }
      return `<div class="panel mt">
        <p class="muted">${esc(t('auth.resetHint'))}</p>
        ${field(t('auth.newPassword'), 'password', { type: 'password', autocomplete: 'new-password', minlength: 6 })}
        ${field(t('auth.confirmNewPassword'), 'confirm', { type: 'password', autocomplete: 'new-password', minlength: 6 })}
        <button type="button" class="btn btn-primary btn-block" id="submit">${esc(t('auth.setPassword'))}</button>
      </div>`;
    }

    if (mode === 'forgot') {
      return `<div class="panel mt">
        <p class="muted">${esc(t('auth.forgotBody'))}</p>
        ${field(t('auth.email'), 'email', { type: 'email', inputmode: 'email', autocomplete: 'email', value: email, placeholder: 'name@example.com' })}
        <button type="button" class="btn btn-primary btn-block" id="submit">${esc(t('auth.sendReset'))}</button>
      </div>`;
    }

    const creating = mode === 'signup';
    return `<div class="panel mt">
      ${field(t('auth.email'), 'email', { type: 'email', inputmode: 'email', autocomplete: 'email', value: email, placeholder: 'name@example.com' })}
      ${field(t('auth.password'), 'password', { type: 'password', autocomplete: creating ? 'new-password' : 'current-password', minlength: 6 })}
      ${creating ? field(t('auth.confirmPassword'), 'confirm', { type: 'password', autocomplete: 'new-password', minlength: 6 }) : ''}
      <button type="button" class="btn btn-primary btn-block" id="submit">
        ${esc(creating ? t('auth.createAccount') : t('auth.signIn'))}
      </button>
      ${creating ? '' : `<button type="button" class="text-btn tiny mt-sm" id="forgot">${esc(t('auth.forgot'))}</button>`}
    </div>`;
  }

  function paint() {
    const titles = {
      signin: t('auth.title'),
      signup: t('auth.createTitle'),
      pending: t('auth.pendingTitle'),
      forgot: t('auth.forgotTitle'),
      resetSent: t('auth.resetSentTitle'),
      reset: t('auth.resetTitle')
    };
    const showTabs = mode === 'signin' || mode === 'signup';

    view.innerHTML = `<div class="page" aria-label="${esc(t('auth.title'))}">
      <div class="page-head">
        <button type="button" class="back-btn" id="back" aria-label="${esc(t('app.back'))}">${icon('back')}</button>
        <h1 class="page-title">${esc(titles[mode] || t('auth.title'))}</h1>
      </div>

      ${!supabaseConfigured ? notice(esc(t('auth.notConfigured')), 'warn', 'lock') : ''}
      ${linkError && mode !== 'pending' && mode !== 'resetSent' ? notice(esc(t('auth.linkFailed')), 'warn', 'alert') : ''}

      ${showTabs
        ? `<div class="filters mt-sm" role="group" aria-label="${esc(t('auth.modeLabel'))}">
            <button type="button" class="chip plain" data-mode="signin" aria-pressed="${mode === 'signin'}">${esc(t('auth.signIn'))}</button>
            <button type="button" class="chip plain" data-mode="signup" aria-pressed="${mode === 'signup'}">${esc(t('auth.signUp'))}</button>
          </div>`
        : ''}

      <div id="authForm">${formHtml()}</div>

      ${mode === 'signin' || mode === 'signup' ? `<p class="hint-line">${esc(mode === 'signup' ? t('auth.signUpHint') : t('auth.signInHint'))}</p>` : ''}
      ${mode === 'signin' || mode === 'signup' ? `<button type="button" class="btn btn-secondary btn-block mt" id="guest">${esc(t('auth.guest'))}</button>` : ''}
    </div>`;

    view.querySelector('#back').addEventListener('click', () => (mode === 'signin' || mode === 'signup' ? navigate('profile') : goSignIn()));
    view.querySelectorAll('[data-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        mode = button.dataset.mode;
        paint();
      });
    });
    view.querySelector('#guest')?.addEventListener('click', () => navigate('home'));
    view.querySelector('#toSignIn')?.addEventListener('click', goSignIn);

    if (mode === 'pending' && email) {
      view.querySelector('#resend').addEventListener('click', resend);
    }

    if (mode === 'forgot' || mode === 'reset' || mode === 'signin' || mode === 'signup') {
      const submit = view.querySelector('#submit');
      if (submit) {
        submit.disabled = !supabaseConfigured;
        if (!supabaseConfigured) submit.setAttribute('aria-disabled', 'true');
        submit.addEventListener('click', () => submitForm(submit));
      }
      if (mode !== 'reset') view.querySelector('#email')?.focus({ preventScroll: true });
    }

    view.querySelector('#forgot')?.addEventListener('click', () => {
      mode = 'forgot';
      paint();
    });
  }

  function goSignIn() {
    mode = 'signin';
    paint();
  }

  async function resend(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await resendConfirmation(email);
      toast(t('auth.resendDone'), 'good');
      setTimeout(() => {
        if (button.isConnected) button.disabled = false;
      }, 30000);
    } catch (err) {
      toast(friendlyError(err), 'bad');
      button.disabled = false;
    }
  }

  async function submitForm(button) {
    const value = (view.querySelector('#email')?.value || email || '').trim();
    const password = view.querySelector('#password')?.value || '';
    const confirm = view.querySelector('#confirm')?.value || '';
    const creating = mode === 'signup';

    if (mode !== 'reset' && !EMAIL_RE.test(value)) {
      toast(t('auth.invalidEmail'), 'bad');
      return;
    }

    if (mode === 'reset' || mode === 'signup') {
      if (password.length < 6) {
        toast(t('auth.passwordShort'), 'bad');
        return;
      }
      if (password !== confirm) {
        toast(t('auth.passwordMismatch'), 'bad');
        return;
      }
    }

    if (mode === 'signin' && !password) {
      toast(t('auth.passwordNeeded'), 'bad');
      return;
    }

    button.disabled = true;
    email = value;
    try {
      if (mode === 'forgot') {
        await requestPasswordReset(value);
        rememberEmail(value);
        mode = 'resetSent';
        paint();
        return;
      }

      if (mode === 'reset') {
        await updatePassword(password);
        clearRecoveryRequest();
        toast(t('auth.passwordUpdated'), 'good');
        await finish({ phone: false });
        return;
      }

      if (creating) {
        const result = await signUpWithPassword(value, password);
        rememberEmail(value);
        if (result.existing) toast(t('auth.existingEmail'));
        if (result.needsConfirmation) {
          mode = 'pending';
          paint();
          return;
        }
        await finish();
        return;
      }

      await signInWithPassword(value, password);
      rememberEmail('');
      await finish();
    } catch (err) {
      toast(friendlyError(err), 'bad');
      if (err?.code === 'EMAIL_NOT_CONFIRMED') {
        mode = 'pending';
        paint();
      }
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }

  async function finish({ phone = true } = {}) {
    const user = await currentUser().catch(() => null);
    setState({ user });
    toast(t('auth.success'), 'good');
    navigate('home', {}, { replace: true });
    // Ask once for the Bangladesh phone number if the profile has none yet.
    if (phone) promptForPhone({ force: true }).catch(() => {});
  }

  paint();

  // A confirmation link can complete in another tab while this screen waits.
  const unsubscribe = onAuthChange((user) => {
    if (!user || recoveryRequested()) return;
    if (getState().page !== 'auth') return;
    setState({ user });
    rememberEmail('');
    navigate('home', {}, { replace: true });
    promptForPhone().catch(() => {});
  });

  return () => {
    unsubscribe();
    if (resendTimer) clearTimeout(resendTimer);
  };
}
