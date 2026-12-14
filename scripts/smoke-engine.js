import { planJourneys } from '../shared/routing-engine.js';

/**
 * Engine test fixture. This is NOT shipped to the app: it only proves the
 * deterministic engine works. The production dataset is empty until verified
 * records are added.
 */
const fixture = {
  stops: [
    { id: 'a', name: 'A', lat: 23.7, lon: 90.3 },
    { id: 'b', name: 'B', lat: 23.74, lon: 90.35 },
    { id: 'c', name: 'C', lat: 23.78, lon: 90.39 },
    { id: 'd', name: 'D', lat: 23.82, lon: 90.43 }
  ],
  routes: [
    { id: 'r1', name: 'Route 1', mode: 'bus', stops: ['a', 'b', 'c'], fareBdt: 20, durationMin: 30 },
    { id: 'r2', name: 'Route 2', mode: 'bus', stops: ['c', 'd'], fareBdt: 15, durationMin: 20 },
    { id: 'r3', name: 'Route 3', mode: 'cng', stops: ['b', 'd'], fareBdt: 90, durationMin: 25 }
  ]
};

const from = { name: 'A', lat: 23.7, lon: 90.3 };
const to = { name: 'D', lat: 23.82, lon: 90.43 };
const failures = [];

for (const criterion of ['cheapest', 'fastest', 'leastWalking', 'fewestTransfers']) {
  const journeys = planJourneys({ data: fixture, from, to, criterion });
  if (!journeys.length) {
    failures.push(`${criterion}: no journey`);
    continue;
  }
  const best = journeys[0];
  if (!best.legs?.length) failures.push(`${criterion}: journey without legs`);
  if (!Number.isFinite(best.totalMinutes)) failures.push(`${criterion}: missing total minutes`);
  if (best.totalFare != null && !Number.isFinite(best.totalFare)) failures.push(`${criterion}: invalid fare`);
  for (const leg of best.legs) {
    if (leg.mode !== 'walk' && !leg.boardName) failures.push(`${criterion}: transit leg without boarding stop`);
  }
  console.log(`${criterion}: ${best.totalMinutes} min · fare ${best.fareComplete ? best.totalFare : 'unknown'} · ${best.transfers} transfers`);
}

// The empty production dataset must yield no journeys, never invented ones.
const empty = { stops: [], routes: [] };
if (planJourneys({ data: empty, from, to }).length) failures.push('engine returned a route for an empty dataset');

const outside = planJourneys({ data: fixture, from, to: { name: 'Elsewhere', lat: 51.5, lon: -0.12 } });
if (outside.some((j) => j.legs.some((l) => l.mode !== 'walk'))) failures.push('engine invented a transit route outside the dataset');

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('OK: deterministic routing engine returned valid journeys and no invented routes');
