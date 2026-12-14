/**
 * Email + password authentication (Supabase Auth only).
 *
 * - Sign up: email, password, confirm password. Supabase sends a confirmation
 *   link. No session exists until the link is opened and verified.
 * - Sign in: email + password, only for a confirmed address.
 * - The confirmation/recovery link is handled by the Supabase SDK
 *   (detectSessionInUrl). The resulting session is persisted and refreshed.
 * - There is no OTP, magic-link, passwordless or phone-number login.
 */
import { createClient } from '@supabase/supabase-js';
import { CONFIG, supabaseConfigured } from './config.js';
import { getSettings, saveSettings } from './storage.js';
import { t } from './i18n.js';

let client = null;
let profileFailure = null;

export class AuthError extends Error {
  constructor(message, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

/* ------------------------------------------------------------------ *
 * Boot URL inspection
 *
 * Supabase puts the confirmation/recovery result in the URL. The app uses a
 * hash router, so the SDK result is read before the router normalises the URL.
 * Only the outcome is kept here; tokens are handled by the SDK, never by us.
 * ------------------------------------------------------------------ */
function readBootParams() {
  const params = new URLSearchParams();
  try {
    const url = new URL(window.location.href);
    const hash = url.hash || '';
    const hashText = hash.startsWith('#/') ? '' : hash.replace(/^#/, '');
    for (const [key, value] of new URLSearchParams(hashText)) params.set(key, value);
    for (const [key, value] of url.searchParams) {
      if (!params.has(key)) params.set(key, value);
    }
  } catch {
    /* a malformed URL simply means no auth result */
  }
  return params;
}

const BOOT_PARAMS = readBootParams();

const AUTH_URL_KEYS = [
  'access_token',
  'refresh_token',
  'expires_at',
  'expires_in',
  'token_type',
  'type',
  'provider_token',
  'provider_refresh_token',
  'code',
  'token_hash',
  'error',
  'error_code',
  'error_description'
];

export const AUTH_BOOT = {
  error: String(BOOT_PARAMS.get('error_description') || BOOT_PARAMS.get('error') || ''),
  errorCode: String(BOOT_PARAMS.get('error_code') || ''),
  type: String(BOOT_PARAMS.get('type') || ''),
  hasSessionParams: AUTH_URL_KEYS.some((key) => ['access_token', 'refresh_token', 'code', 'token_hash'].includes(key) && BOOT_PARAMS.has(key))
};

let recoveryPending = AUTH_BOOT.type === 'recovery';

export function recoveryRequested() {
  return recoveryPending;
}

export function clearRecoveryRequest() {
  recoveryPending = false;
}

/** Track SDK auth events that affect the UI (currently password recovery). */
export function noteAuthEvent(event) {
  if (event === 'PASSWORD_RECOVERY') recoveryPending = true;
}

/** Remove auth parameters from the address bar without adding a history entry. */
export function clearAuthParams(hash = '#/home') {
  try {
    const url = new URL(window.location.href);
    for (const key of AUTH_URL_KEYS) url.searchParams.delete(key);
    url.hash = hash;
    const page = hash.replace(/^#\/?/, '') || 'home';
    window.history.replaceState({ page }, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* nothing to clear */
  }
}

/* ------------------------------------------------------------------ *
 * Client
 * ------------------------------------------------------------------ */
export function getSupabase() {
  if (!supabaseConfigured) return null;
  if (!client) {
    client = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // Implicit flow keeps the email confirmation link usable from any
        // browser or device (a PKCE verifier only exists in the browser that
        // started the signup). The SDK removes the token from the URL itself.
        flowType: 'implicit'
      }
    });
  }
  return client;
}

function requireClient() {
  const sb = getSupabase();
  if (!sb) throw new AuthError(t('auth.notConfigured'), 'NOT_CONFIGURED');
  return sb;
}

export async function getSession() {
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error } = await sb.auth.getSession();
    if (error) return null;
    return data.session || null;
  } catch {
    return null;
  }
}

export async function accessToken() {
  const session = await getSession();
  return session?.access_token || null;
}

/** Latest known user. Falls back to the persisted session when offline. */
export async function currentUser() {
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error } = await sb.auth.getUser();
    if (!error && data?.user) return data.user;
  } catch {
    /* fall back to the saved session below */
  }
  const session = await getSession();
  return session?.user || null;
}

/**
 * The redirect target for confirmation / recovery emails.
 * It must also be present in Supabase → Authentication → URL Configuration
 * (Site URL and Redirect URLs).
 */
function confirmRedirect() {
  try {
    return `${window.location.origin}/`;
  } catch {
    return `${CONFIG.appUrl}/`;
  }
}

/** A confirmation/recovery result that failed (expired or invalid link). */
export function authUrlError() {
  return AUTH_BOOT.error;
}

export async function signInWithPassword(email, password) {
  const sb = requireClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    const message = String(error.message || '').toLowerCase();
    if (message.includes('email not confirmed')) throw new AuthError(t('auth.confirmFirst'), 'EMAIL_NOT_CONFIRMED');
    throw new AuthError(error.message, 'PASSWORD_FAILED');
  }
  if (data.user && !isEmailConfirmed(data.user)) {
    await sb.auth.signOut().catch(() => {});
    throw new AuthError(t('auth.confirmFirst'), 'EMAIL_NOT_CONFIRMED');
  }
  return data.session;
}

/**
 * Create an account with email and password. With email confirmations enabled
 * there is no session yet, so the caller shows the verification screen.
 */
export async function signUpWithPassword(email, password) {
  const sb = requireClient();
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: confirmRedirect() }
  });
  if (error) throw new AuthError(error.message, 'SIGNUP_FAILED');
  const existing = Array.isArray(data.user?.identities) && data.user.identities.length === 0;
  return {
    user: data.user || null,
    session: data.session || null,
    needsConfirmation: Boolean(data.user && !data.session),
    existing
  };
}

/** Send the signup confirmation link again. This is not a login method. */
export async function resendConfirmation(email) {
  const sb = requireClient();
  const { error } = await sb.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: confirmRedirect() }
  });
  if (error) throw new AuthError(error.message, 'RESEND_FAILED');
}

/** Send a password-reset link. Password sign-in stays the only login method. */
export async function requestPasswordReset(email) {
  const sb = requireClient();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: confirmRedirect() });
  if (error) throw new AuthError(error.message, 'RESET_FAILED');
}

/** Set a new password for the session created by the recovery link. */
export async function updatePassword(password) {
  const sb = requireClient();
  const session = await getSession();
  if (!session) throw new AuthError(t('auth.resetSessionMissing'), 'AUTH_REQUIRED');
  const { data, error } = await sb.auth.updateUser({ password });
  if (error) throw new AuthError(error.message, 'PASSWORD_UPDATE_FAILED');
  clearRecoveryRequest();
  return data.user || session.user;
}

export function isEmailConfirmed(user) {
  return Boolean(user?.email_confirmed_at || user?.confirmed_at);
}

/**
 * Keep a single Bangladesh mobile number for ride operations.
 * Accepts 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX and stores +8801XXXXXXXXX.
 * Only the number is stored. OTP codes and passwords are never stored.
 */
export function normalizePhone(raw) {
  const value = String(raw || '').trim().replace(/[\s\-().]/g, '');
  if (!value) return null;
  let digits = value.startsWith('+') ? value.slice(1) : value;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('880')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^1[3-9]\d{8}$/.test(digits)) return null;
  return `+880${digits}`;
}

export async function savedPhone() {
  try {
    const settings = await getSettings();
    return normalizePhone(settings.accountPhone) || null;
  } catch {
    return null;
  }
}

/** Update the authenticated user's phone number in their Supabase profile. */
export async function savePhone(raw) {
  const phone = normalizePhone(raw);
  if (!phone) throw new AuthError(t('phone.invalid'), 'PHONE_INVALID');
  const sb = requireClient();
  const user = await currentUser();
  if (!user) throw new AuthError(t('app.signInRequired'), 'AUTH_REQUIRED');
  const { error } = await sb.from('profiles').upsert({ id: user.id, phone }, { onConflict: 'id' });
  if (error) {
    const missingTable = String(error.code || '') === 'PGRST205' || String(error.message || '').toLowerCase().includes('schema cache');
    throw new AuthError(
      missingTable ? t('auth.profileMissing') : error.message,
      missingTable ? 'PROFILE_UNAVAILABLE' : 'PHONE_SAVE_FAILED'
    );
  }
  await saveSettings({ accountPhone: phone, accountUserId: user.id });
  return phone;
}

/** Remove locally cached account data. Never touch server records here. */
export async function clearLocalAccount() {
  await saveSettings({
    accountPhone: null,
    accountUserId: null,
    riderOnline: false,
    shareLocation: false,
    phonePromptUser: null
  }).catch(() => {});
}

export async function signOut() {
  const sb = getSupabase();
  if (sb) await sb.auth.signOut().catch(() => {});
  recoveryPending = false;
  await clearLocalAccount();
}

/** Subscribe to auth changes. Returns an unsubscribe function. */
export function onAuthChange(callback) {
  const sb = getSupabase();
  if (!sb) return () => {};
  const { data } = sb.auth.onAuthStateChange((event, session) => {
    noteAuthEvent(event);
    callback(session?.user || null, event, session);
  });
  return () => data.subscription.unsubscribe();
}

/**
 * Load the signed-in user's profile.
 * Returns null when there is no profile or the backend cannot be reached; the
 * reason is exposed by profileError() so callers can avoid a broken prompt.
 */
export async function loadProfile() {
  profileFailure = null;
  const sb = getSupabase();
  const user = await currentUser();
  if (!sb || !user) return null;
  const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) {
    profileFailure = error;
    return null;
  }
  if (data?.phone) {
    await saveSettings({ accountPhone: normalizePhone(data.phone), accountUserId: user.id }).catch(() => {});
  }
  return data || { id: user.id, display_name: user.email?.split('@')[0] || null };
}

export function profileError() {
  return profileFailure;
}
