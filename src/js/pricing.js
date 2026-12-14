/**
 * Ride fare estimates come only from a configured tariff. There are no demo
 * fares. Without a tariff the UI shows "Fare on request" and the estimate is
 * not invented.
 *
 * Expected VITE_RIDE_TARIFF_JSON:
 * {"currency":"BDT","updatedAt":"2026-01-01","vehicles":{
 *   "motorcycle":{"base":40,"perKm":18,"min":60},
 *   "cng":{"base":100,"perKm":35,"min":150},
 *   "car":{"base":150,"perKm":48,"min":250}}}
 */
import { CONFIG } from './config.js';
import { t } from './i18n.js';

export const VEHICLES = [
  { id: 'motorcycle', labelKey: 'ride.bike', icon: 'bike' },
  { id: 'cng', labelKey: 'ride.cng', icon: 'cng' },
  { id: 'car', labelKey: 'ride.car', icon: 'car' }
];

let tariff = null;
try {
  if (CONFIG.rideTariffJson) {
    const parsed = JSON.parse(CONFIG.rideTariffJson);
    if (parsed && parsed.vehicles) tariff = parsed;
  }
} catch {
  tariff = null;
}

export const pricingConfigured = Boolean(tariff);

export function tariffNote() {
  if (!tariff) return '';
  return tariff.updatedAt ? `Tariff updated ${tariff.updatedAt}` : '';
}

export function vehicleLabel(id) {
  const vehicle = VEHICLES.find((v) => v.id === id);
  return vehicle ? t(vehicle.labelKey) : id;
}

/**
 * Estimate a range from a straight-line distance.
 * Returns null when no tariff is configured.
 */
export function estimateFare(vehicleId, distanceMeters) {
  const rules = tariff?.vehicles?.[vehicleId];
  if (!rules || !Number.isFinite(distanceMeters) || distanceMeters <= 0) return null;
  const km = distanceMeters / 1000;
  const raw = Number(rules.base || 0) + km * Number(rules.perKm || 0);
  const low = Math.round(Math.max(Number(rules.min || 0), raw) / 10) * 10;
  const high = Math.round((low * 1.2) / 10) * 10;
  return { low, high, straightLineMeters: Math.round(distanceMeters), configured: true };
}
