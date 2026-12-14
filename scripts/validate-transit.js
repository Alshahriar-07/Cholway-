import fs from 'node:fs';

const file = new URL('../public/data/transit.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const errors = [];
const warnings = [];
const stopIds = new Set();
const MODES = new Set(['bus', 'minibus', 'leguna', 'cng', 'rickshaw', 'car', 'train', 'ferry', 'metro']);

for (const key of ['stops', 'places', 'routes']) {
  if (!Array.isArray(data[key])) errors.push(`${key} must be an array`);
}

for (const stop of data.stops || []) {
  if (!stop.id) errors.push('stop without id');
  if (stopIds.has(stop.id)) errors.push(`duplicate stop id ${stop.id}`);
  stopIds.add(stop.id);
  if (!Number.isFinite(stop.lat) || Math.abs(stop.lat) > 90) errors.push(`${stop.id}: invalid lat`);
  if (!Number.isFinite(stop.lon) || Math.abs(stop.lon) > 180) errors.push(`${stop.id}: invalid lon`);
  if (!stop.name) errors.push(`${stop.id}: missing name`);
}

const routeIds = new Set();
for (const route of data.routes || []) {
  if (!route.id) errors.push('route without id');
  if (routeIds.has(route.id)) errors.push(`duplicate route id ${route.id}`);
  routeIds.add(route.id);
  if (!route.name) errors.push(`${route.id}: missing name`);
  if (!MODES.has(route.mode)) warnings.push(`${route.id}: unusual mode ${route.mode}`);
  if (!Array.isArray(route.stops) || route.stops.length < 2) errors.push(`${route.id}: needs at least 2 stops`);
  for (const stopId of route.stops || []) {
    if (!stopIds.has(stopId)) errors.push(`${route.id}: unknown stop ${stopId}`);
  }
  if (route.fareBdt != null && (!Number.isFinite(route.fareBdt) || route.fareBdt < 0)) {
    errors.push(`${route.id}: invalid fare`);
  }
  if (route.verified === true && !route.lastVerifiedAt) {
    errors.push(`${route.id}: verified route needs lastVerifiedAt`);
  }
  if (route.verified === true && route.sample === true) {
    errors.push(`${route.id}: cannot be both verified and sample`);
  }
}

for (const place of data.places || []) {
  if (!place.id || !place.name) errors.push('place without id/name');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
if (warnings.length) console.warn(warnings.join('\n'));

const counts = `${(data.routes || []).length} routes, ${(data.stops || []).length} stops, ${(data.places || []).length} places`;
if (!(data.routes || []).length) {
  console.log(`OK (empty dataset): ${counts}. The app will show empty states until verified records are added.`);
} else {
  console.log(`OK: ${counts}`);
}
