/**
 * Single frontend configuration layer.
 * Only public, environment-provided values live here. No private endpoints,
 * no service-role keys, no AI keys. Anything empty stays visibly unconfigured.
 */
const env = import.meta.env || {};

const trim = (value) => String(value || '').trim().replace(/\/$/, '');

export const CONFIG = {
  /** Backend API base, e.g. https://api.example.com/api/v1 */
  apiBaseUrl: trim(env.VITE_API_BASE_URL),
  /** Realtime/live service base (Cloudflare Worker). */
  liveBaseUrl: trim(env.VITE_LIVE_API_BASE_URL),
  /** Supabase project URL and public anon key. */
  supabaseUrl: trim(env.VITE_SUPABASE_URL),
  supabaseAnonKey: String(env.VITE_SUPABASE_ANON_KEY || '').trim(),
  /** Map style must be a licensed provider. Empty = map unavailable. */
  mapStyleUrl: trim(env.VITE_MAP_STYLE_URL),
  satelliteStyleUrl: trim(env.VITE_MAP_SATELLITE_STYLE_URL),
  terrainSourceUrl: trim(env.VITE_MAP_TERRAIN_URL),
  mapAttribution: String(env.VITE_MAP_ATTRIBUTION || '').trim(),
  /** Optional JSON tariff for ride estimates. Empty = fare on request. */
  rideTariffJson: String(env.VITE_RIDE_TARIFF_JSON || '').trim(),
  /** Public production URL, e.g. https://app.example.com. Used for share metadata. */
  appUrl: trim(env.VITE_APP_URL),
  /** App version label, set at build time if wanted. */
  version: String(env.VITE_APP_VERSION || '1.0.0')
};

export const apiConfigured = Boolean(CONFIG.apiBaseUrl);
export const liveConfigured = Boolean(CONFIG.liveBaseUrl);
export const supabaseConfigured = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
export const mapConfigured = Boolean(CONFIG.mapStyleUrl);
export const satelliteConfigured = Boolean(CONFIG.satelliteStyleUrl);
