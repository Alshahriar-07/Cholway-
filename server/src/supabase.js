/**
 * Server-side Supabase REST helpers.
 * The service-role key stays on the server and is never returned to a client.
 */
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const API_KEY = SERVICE_KEY || ANON_KEY;

export function supabaseConfigured() {
  return Boolean(SUPABASE_URL && API_KEY);
}

export function serviceRoleConfigured() {
  return Boolean(SUPABASE_URL && SERVICE_KEY);
}

export class SupabaseError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'SupabaseError';
    this.status = status;
    this.body = body;
  }
}

async function call(path, { method = 'GET', body, token, prefer, useService = false } = {}) {
  if (!supabaseConfigured()) throw new SupabaseError('Supabase is not configured', 503, null);
  const key = useService ? SERVICE_KEY : API_KEY;
  if (!key) throw new SupabaseError('Supabase service role is not configured', 503, null);
  const headers = {
    apikey: key,
    Accept: 'application/json'
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  if (token) headers.Authorization = `Bearer ${token}`;
  else if (useService) headers.Authorization = `Bearer ${key}`;

  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw new SupabaseError(payload?.message || `Supabase error ${res.status}`, res.status, payload);
  }
  return payload;
}

/** Verify a Supabase access token and return the user record. */
export async function verifyToken(token) {
  if (!token) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: API_KEY, Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return null;
  return res.json();
}

export const db = {
  select: (table, query = '', opts = {}) => call(`/rest/v1/${table}${query ? `?${query}` : ''}`, { method: 'GET', ...opts }),
  insert: (table, rows, opts = {}) =>
    call(`/rest/v1/${table}`, { method: 'POST', body: rows, prefer: 'return=representation', ...opts }),
  update: (table, query, patch, opts = {}) =>
    call(`/rest/v1/${table}?${query}`, { method: 'PATCH', body: patch, prefer: 'return=representation', ...opts }),
  remove: (table, query, opts = {}) => call(`/rest/v1/${table}?${query}`, { method: 'DELETE', ...opts }),
  rpc: (fn, args, opts = {}) => call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args, ...opts })
};

export { SUPABASE_URL };
