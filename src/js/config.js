/**
 * Single frontend configuration layer.
 *
 * Only public, environment-provided values live here. No private endpoints,
 * no service-role keys, no AI keys. Anything empty stays visibly unconfigured.
 *
 * Every URL used by a feature module is read from CONFIG. Feature modules must
 * never hardcode an origin.
 */
const env = import.meta.env || {};

const trim = (value) => String(value || '').trim().replace(/\/$/, '');

/** Older deployments used different variable names. Accept both, prefer the
 * documented VITE_*_URL name. */
function envValue(...names) {
  for (const name of names) {
    const value = trim(env[name]);
    if (value) return value;
  }
  return '';
}

/**
 * The known production origins are a fallback only, so a production build works
 * when a hosting dashboard is missing an environment variable. The values are
 * public, and the canonical source remains VITE_* environment variables.
 */
const PRODUCTION = Boolean(env.PROD);
const PRODUCTION_API_BASE = 'https://cholway.onrender.com/api/v1';
const PRODUCTION_APP_URL = 'https://cholway.vercel.app';
// Public Supabase project values. A publishable key is designed to ship in a
// browser; RLS, not secrecy, protects the data. No service-role key here.
const PRODUCTION_SUPABASE_URL = 'https://uptnzusemlrgckjcsfia.supabase.co';
const PRODUCTION_SUPABASE_KEY = 'sb_publishable_W1x3PoA1WREREoUjDfcSDA_uIAwaoEn';

const apiBaseUrl = envValue('VITE_API_BASE_URL', 'VITE_TRANSIT_API_BASE') || (PRODUCTION ? PRODUCTION_API_BASE : '');

/** Same-origin URLs cannot be two different services. */
function sameOrigin(a, b) {
  try {
    return Boolean(a && b) && new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

const liveCandidate = envValue('VITE_LIVE_API_BASE_URL', 'VITE_LIVE_API_BASE');

export const CONFIG = {
  /** Backend API base, e.g. https://cholway.onrender.com/api/v1 */
  apiBaseUrl,
  /**
   * Realtime/live service base (Cloudflare Worker). Empty = live features
   * reported unavailable. A stale deployment variable pointing at the Render
   * API is ignored: the Worker has a different route set (/api/live/*).
   */
  liveBaseUrl: liveCandidate && !sameOrigin(liveCandidate, apiBaseUrl) ? liveCandidate : '',
  /** Supabase project URL and public anon/publishable key. */
  supabaseUrl: trim(env.VITE_SUPABASE_URL) || (PRODUCTION ? PRODUCTION_SUPABASE_URL : ''),
  supabaseAnonKey: String(env.VITE_SUPABASE_ANON_KEY || '').trim() || (PRODUCTION ? PRODUCTION_SUPABASE_KEY : ''),
  /** Map style must be a licensed provider. Empty = map unavailable. */
  mapStyleUrl: trim(env.VITE_MAP_STYLE_URL),
  satelliteStyleUrl: trim(env.VITE_MAP_SATELLITE_STYLE_URL),
  terrainSourceUrl: trim(env.VITE_MAP_TERRAIN_URL),
  mapAttribution: String(env.VITE_MAP_ATTRIBUTION || '').trim(),
  /** Optional JSON tariff for ride estimates. Empty = fare on request. */
  rideTariffJson: String(env.VITE_RIDE_TARIFF_JSON || '').trim(),
  /** Public production URL. Used for share metadata and auth redirects. */
  appUrl: envValue('VITE_APP_URL') || (PRODUCTION ? PRODUCTION_APP_URL : ''),
  /** App version label, set at build time if wanted. */
  version: String(env.VITE_APP_VERSION || '1.0.0'),
  isProduction: PRODUCTION
};

export const apiConfigured = Boolean(CONFIG.apiBaseUrl);
export const liveConfigured = Boolean(CONFIG.liveBaseUrl);
export const supabaseConfigured = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
export const mapConfigured = Boolean(CONFIG.mapStyleUrl);
export const satelliteConfigured = Boolean(CONFIG.satelliteStyleUrl);

/** Safe, non-secret summary used by the development diagnostics screen. */
export function configSummary() {
  const host = (url) => {
    try {
      return url ? new URL(url).origin : '';
    } catch {
      return 'invalid-url';
    }
  };
  return {
    apiBaseUrl: CONFIG.apiBaseUrl,
    apiOrigin: host(CONFIG.apiBaseUrl),
    liveOrigin: host(CONFIG.liveBaseUrl),
    supabaseOrigin: host(CONFIG.supabaseUrl),
    supabaseKey: CONFIG.supabaseAnonKey ? 'present' : 'missing',
    mapStyle: CONFIG.mapStyleUrl ? 'configured' : 'missing',
    appUrl: CONFIG.appUrl,
    production: CONFIG.isProduction
  };
}
