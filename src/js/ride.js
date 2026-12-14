import { api, ApiError } from './api.js';
import { apiConfigured, liveConfigured } from './config.js';
import { getState } from './state.js';
import { t } from './i18n.js';

export function rideAvailability() {
  if (!apiConfigured) {
    return { available: false, reason: t('error.notConfigured') };
  }
  if (!getState().online) {
    return { available: false, reason: t('app.internetRequired') };
  }
  return { available: true, reason: '' };
}

export async function requestRide({ pickup, destination, vehicle, quote, contactPhone }) {
  const status = rideAvailability();
  if (!status.available) throw new ApiError(status.reason, 'RIDE_UNAVAILABLE');
  return api.createRide({
    pickup: { name: pickup?.name || null, lat: pickup?.lat ?? null, lon: pickup?.lon ?? null },
    destination: { name: destination?.name || null, lat: destination?.lat ?? null, lon: destination?.lon ?? null },
    vehicle,
    quotedFareLow: quote?.low ?? null,
    quotedFareHigh: quote?.high ?? null,
    quoteSample: false,
    contactPhone: contactPhone || null
  });
}

export async function rideStatus(id) {
  return api.rideStatus(id);
}

export async function cancelRide(id, reason = 'passenger_cancelled') {
  return api.cancelRide(id, reason);
}

export function liveTrackingAvailable() {
  return liveConfigured;
}

export const RIDE_STATE_KEYS = {
  requested: 'ride.statusRequested',
  searching: 'ride.statusSearching',
  accepted: 'ride.statusAccepted',
  arriving: 'ride.statusArriving',
  in_progress: 'ride.statusInProgress',
  completed: 'ride.statusCompleted',
  cancelled: 'ride.statusCancelled',
  expired: 'ride.statusExpired',
  no_driver: 'ride.statusNoDriver'
};

export function rideStatusLabel(status) {
  return t(RIDE_STATE_KEYS[status] || 'ride.statusSearching');
}
