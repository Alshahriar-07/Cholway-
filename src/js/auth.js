import { createClient } from '@supabase/supabase-js';
import { CONFIG, supabaseConfigured } from './config.js';
import { t } from './i18n.js';

let client = null;

export class AuthError extends Error {
  constructor(message, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

export function getSupabase() {
  if (!supabaseConfigured) return null;
  if (!client) {
    client = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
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
  const { data, error } = await sb.auth.getSession();
  if (error) return null;
  return data.session || null;
}

export async function accessToken() {
  const session = await getSession();
  return session?.access_token || null;
}

export async function currentUser() {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getUser();
  return data?.user || null;
}

/** Email one-time code sign-in. */
export async function signInWithEmail(email) {
  const sb = requireClient();
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: `${location.origin}/#auth` }
  });
  if (error) throw new AuthError(error.message, 'OTP_FAILED');
}

export async function verifyEmailCode(email, token) {
  const sb = requireClient();
  const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw new AuthError(error.message, 'OTP_INVALID');
  return data.session;
}

export async function signInWithPassword(email, password) {
  const sb = requireClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new AuthError(error.message, 'PASSWORD_FAILED');
  return data.session;
}

export async function signUpWithPassword(email, password) {
  const sb = requireClient();
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/#auth` } });
  if (error) throw new AuthError(error.message, 'SIGNUP_FAILED');
  return data;
}

export async function signOut() {
  const sb = getSupabase();
  if (sb) await sb.auth.signOut();
}

export function onAuthChange(callback) {
  const sb = getSupabase();
  if (!sb) return () => {};
  const { data } = sb.auth.onAuthStateChange((_event, session) => callback(session?.user || null));
  return () => data.subscription.unsubscribe();
}

export async function loadProfile() {
  const sb = getSupabase();
  const user = await currentUser();
  if (!sb || !user) return null;
  const { data } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  return data || { id: user.id, display_name: user.email?.split('@')[0] || null };
}
