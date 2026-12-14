/**
 * Ride fare estimate rules.
 *
 * These tariffs are NOT official BRTA fares. They are sample values used to
 * demonstrate an estimate. Every number produced here is labelled
 * "নমুনা আনুমানিক" in the interface. Replace this file with a licensed,
 * official tariff source (and set `sample: false`) before production pricing.
 */
export const RIDE_PRICING = {
  sample: true,
  currency: 'BDT',
  updatedAt: null,
  vehicles: {
    motorcycle: { label: 'বাইক', base: 40, perKm: 18, min: 60 },
    cng: { label: 'CNG', base: 100, perKm: 35, min: 150 },
    car: { label: 'কার', base: 150, perKm: 48, min: 250 }
  }
};

export const RIDE_VEHICLES = Object.entries(RIDE_PRICING.vehicles).map(([id, v]) => ({ id, ...v }));

/**
 * Estimate a fare range from a straight-line distance.
 * @param {string} vehicleId
 * @param {number} distanceMeters straight-line distance in metres
 */
export function estimateFare(vehicleId, distanceMeters) {
  const vehicle = RIDE_PRICING.vehicles[vehicleId] || RIDE_PRICING.vehicles.motorcycle;
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return { low: null, high: null, sample: RIDE_PRICING.sample, currency: 'BDT' };
  }
  const km = distanceMeters / 1000;
  const raw = vehicle.base + km * vehicle.perKm;
  const low = Math.round(Math.max(vehicle.min, raw) / 10) * 10;
  const high = Math.round((low * 1.2) / 10) * 10;
  return { low, high, sample: RIDE_PRICING.sample, currency: 'BDT', straightLineMeters: Math.round(distanceMeters) };
}
