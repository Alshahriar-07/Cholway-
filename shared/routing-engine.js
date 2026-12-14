/**
 * CHOLWAY deterministic routing engine.
 *
 * This module is the ONLY source of calculated journeys. It is used by the
 * browser (offline calculations) and by the Render API (server calculations).
 * It never guesses stops, routes, fares or connection times: if the dataset
 * does not contain the information, the value is null.
 *
 * Time values are derived from the route record's own distance-normalised
 * duration and are therefore estimates (আনুমানিক). Fare values are the route
 * record's own fare (নমুনা / আনুমানিক until a dataset is verified).
 */

export const WALK_SPEED_MPS = 1.33; // 4.8 km/h, deterministic assumed walking speed
export const MAX_WALK_TO_STOP_M = 1600;
export const MAX_STOP_LINK_M = 900;
export const MAX_DIRECT_WALK_M = 2500;

const R = 6371000;
export function haversineM(a, b) {
  if (!a || !b) return Infinity;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function walkMinutes(meters) {
  return Math.max(1, Math.round(meters / WALK_SPEED_MPS / 60));
}

const MODE_LABEL = {
  bus: 'বাস',
  minibus: 'মিনিবাস',
  leguna: 'লেগুনা',
  cng: 'সিএনজি',
  rickshaw: 'রিকশা',
  train: 'ট্রেন',
  ferry: 'ফেরি',
  metro: 'মেট্রো',
  walk: 'হাঁটা'
};
export function modeLabel(mode) {
  return MODE_LABEL[mode] || mode || 'তথ্য নেই';
}

function normaliseStop(stop) {
  return { id: stop.id, name: stop.name, lat: Number(stop.lat), lon: Number(stop.lon) };
}

/**
 * Build the routing graph from a transport dataset.
 * @param {{stops:Array,routes:Array}} data
 */
export function buildGraph(data = {}) {
  const stops = new Map();
  for (const s of data.stops || []) {
    if (!s || s.id == null) continue;
    if (!Number.isFinite(Number(s.lat)) || !Number.isFinite(Number(s.lon))) continue;
    stops.set(s.id, normaliseStop(s));
  }

  const transit = new Map(); // stopId -> edges
  const routes = [];

  for (const r of data.routes || []) {
    const routeStops = (r.stops || []).map((id) => stops.get(id)).filter(Boolean);
    if (routeStops.length < 2) continue;
    let totalM = 0;
    const segments = [];
    for (let i = 0; i < routeStops.length - 1; i++) {
      const a = routeStops[i];
      const b = routeStops[i + 1];
      const distM = Math.round(haversineM(a, b));
      totalM += distM;
      segments.push({ from: a.id, to: b.id, distM });
    }
    if (!totalM) continue;
    const durationMin = Number.isFinite(Number(r.durationMin)) ? Number(r.durationMin) : null;
    const fareBdt = Number.isFinite(Number(r.fareBdt)) ? Number(r.fareBdt) : null;
    routes.push({
      id: r.id,
      name: r.name || r.id,
      mode: r.mode || 'bus',
      fareBdt,
      durationMin,
      verified: r.verified === true,
      sample: r.sample === true,
      source: r.source || null,
      lastVerifiedAt: r.lastVerifiedAt || null,
      totalM,
      segments
    });
    const bidirectional = r.bidirectional !== false;
    segments.forEach((seg, i) => {
      const perSegment = durationMin == null ? null : Math.max(1, Math.round((durationMin * seg.distM) / totalM));
      const edge = {
        type: 'transit',
        routeId: r.id,
        routeName: r.name || r.id,
        mode: r.mode || 'bus',
        from: seg.from,
        to: seg.to,
        distM: seg.distM,
        minutes: perSegment,
        fareBdt,
        verified: r.verified === true,
        sample: r.sample === true,
        source: r.source || null,
        lastVerifiedAt: r.lastVerifiedAt || null,
        seq: i
      };
      if (!transit.has(seg.from)) transit.set(seg.from, []);
      transit.get(seg.from).push(edge);
      if (bidirectional) {
        const reverse = { ...edge, from: seg.to, to: seg.from, seq: i + 1000 };
        if (!transit.has(seg.to)) transit.set(seg.to, []);
        transit.get(seg.to).push(reverse);
      }
    });
  }

  // Walking links between nearby stops.
  const walking = new Map();
  const ids = [...stops.keys()];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = stops.get(ids[i]);
      const b = stops.get(ids[j]);
      const d = haversineM(a, b);
      if (d > MAX_STOP_LINK_M) continue;
      const edge = { type: 'walk', from: a.id, to: b.id, distM: Math.round(d), minutes: walkMinutes(d) };
      const rev = { ...edge, from: b.id, to: a.id };
      if (!walking.has(a.id)) walking.set(a.id, []);
      if (!walking.has(b.id)) walking.set(b.id, []);
      walking.get(a.id).push(edge);
      walking.get(b.id).push(rev);
    }
  }

  return { stops, transit, walking, routes };
}

function costOf(criterion, edge, extraWalkM = 0) {
  const w = extraWalkM + (edge.type === 'walk' ? edge.distM : 0);
  const mins = edge.minutes == null ? 0 : edge.minutes;
  const fare = edge.type === 'transit' && edge.fareBdt != null ? edge.fareBdt : 0;
  switch (criterion) {
    case 'fastest':
      return mins + (edge.type === 'walk' ? 0 : 0);
    case 'leastWalking':
      return w + mins * 0.15 + fare * 0.02;
    case 'fewestTransfers':
      return mins * 0.05 + fare * 0.001;
    case 'cheapest':
    default:
      return fare * 100 + mins;
  }
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  push(node) {
    const a = this.items;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].cost <= a[i].cost) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    if (!a.length) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].cost < a[m].cost) m = l;
        if (r < a.length && a[r].cost < a[m].cost) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get length() {
    return this.items.length;
  }
}

function nearestStops(graph, point, limit) {
  const out = [];
  for (const stop of graph.stops.values()) {
    const d = haversineM(point, stop);
    if (d <= MAX_WALK_TO_STOP_M) out.push({ stop, distM: Math.round(d) });
  }
  out.sort((a, b) => a.distM - b.distM);
  return out.slice(0, limit || 5);
}

function edgeAllowed(edge, allowed) {
  if (edge.type === 'walk') return true;
  if (!allowed || !allowed.length) return true;
  return allowed.includes(edge.mode);
}

/**
 * Deterministic Dijkstra search for one criterion.
 */
function search(graph, origin, destination, criterion, allowedModes) {
  const heap = new MinHeap();
  const best = new Map();
  const entries = nearestStops(graph, origin, 6);
  const destinationStops = new Map(nearestStops(graph, destination, 6).map((x) => [x.stop.id, x.distM]));

  for (const entry of entries) {
    const startWalk = {
      type: 'walk',
      from: null,
      to: entry.stop.id,
      distM: entry.distM,
      minutes: walkMinutes(entry.distM)
    };
    const state = {
      stopId: entry.stop.id,
      transfers: 0,
      lastRouteId: null,
      cost: costOf(criterion, startWalk),
      path: [startWalk],
      fare: 0,
      minutes: startWalk.minutes,
      walkM: entry.distM
    };
    const key = `${entry.stop.id}|0|start`;
    if (!best.has(key) || best.get(key) > state.cost) {
      best.set(key, state.cost);
      heap.push(state);
    }
  }

  let bestJourney = null;
  let guard = 0;
  while (heap.length && guard++ < 20000) {
    const current = heap.pop();
    if (bestJourney && current.cost >= bestJourney.cost) continue;

    const destWalkM = destinationStops.get(current.stopId);
    if (destWalkM != null) {
      const finishWalk = { type: 'walk', from: current.stopId, to: null, distM: destWalkM, minutes: walkMinutes(destWalkM) };
      const finishCost = current.cost + costOf(criterion, finishWalk);
      if (!bestJourney || finishCost < bestJourney.cost) {
        bestJourney = {
          cost: finishCost,
          path: [...current.path, finishWalk],
          fare: current.fare,
          minutes: current.minutes + finishWalk.minutes,
          walkM: current.walkM + finishWalk.distM,
          transfers: current.transfers
        };
      }
    }

    const edges = [...(graph.transit.get(current.stopId) || []), ...(graph.walking.get(current.stopId) || [])];
    for (const edge of edges) {
      if (!edgeAllowed(edge, allowedModes)) continue;
      let transfers = current.transfers;
      let lastRouteId = current.lastRouteId;
      if (edge.type === 'transit') {
        if (lastRouteId !== edge.routeId) {
          transfers = lastRouteId == null ? 0 : current.transfers + 1;
          lastRouteId = edge.routeId;
        }
      }
      const stepCost = costOf(criterion, edge);
      const next = {
        stopId: edge.to,
        transfers,
        lastRouteId,
        cost: current.cost + stepCost,
        path: [...current.path, edge],
        fare: current.fare + (edge.type === 'transit' && edge.fareBdt != null ? edge.fareBdt : 0),
        minutes: current.minutes + (edge.minutes || 0),
        walkM: current.walkM + (edge.type === 'walk' ? edge.distM : 0)
      };
      const key = `${edge.to}|${transfers}|${lastRouteId || 'walk'}`;
      if (best.has(key) && best.get(key) <= next.cost) continue;
      best.set(key, next.cost);
      heap.push(next);
    }
  }
  return bestJourney;
}

function legFromEdges(edges, graph) {
  const first = edges[0];
  if (first.type === 'walk') {
    const fromStop = first.from ? graph.stops.get(first.from) : null;
    const toStop = first.to ? graph.stops.get(first.to) : null;
    return {
      mode: 'walk',
      routeId: null,
      routeName: null,
      boardName: fromStop?.name || null,
      exitName: toStop?.name || null,
      fareBdt: 0,
      minutes: edges.reduce((s, e) => s + (e.minutes || 0), 0),
      distanceM: edges.reduce((s, e) => s + (e.distM || 0), 0),
      verified: true,
      sample: false,
      source: null,
      lastVerifiedAt: null
    };
  }
  const fromStop = graph.stops.get(first.from);
  const lastEdge = edges[edges.length - 1];
  const toStop = graph.stops.get(lastEdge.to);
  const anyUnverified = edges.some((e) => !e.verified);
  return {
    mode: first.mode,
    routeId: first.routeId,
    routeName: first.routeName,
    boardName: fromStop?.name || null,
    exitName: toStop?.name || null,
    boardStopId: first.from,
    exitStopId: lastEdge.to,
    fareBdt: first.fareBdt,
    minutes: edges.reduce((s, e) => s + (e.minutes || 0), 0),
    distanceM: edges.reduce((s, e) => s + (e.distM || 0), 0),
    verified: !anyUnverified,
    sample: edges.some((e) => e.sample),
    source: first.source,
    lastVerifiedAt: edges.reduce((acc, e) => {
      if (!e.lastVerifiedAt) return acc;
      if (!acc) return e.lastVerifiedAt;
      return e.lastVerifiedAt < acc ? e.lastVerifiedAt : acc;
    }, null)
  };
}

function mergeLegs(path, graph) {
  const legs = [];
  let bucket = [];
  for (const edge of path) {
    if (!bucket.length) {
      bucket.push(edge);
      continue;
    }
    const sameKind =
      edge.type === bucket[0].type &&
      (edge.type === 'walk' || edge.routeId === bucket[0].routeId);
    if (sameKind) bucket.push(edge);
    else {
      legs.push(legFromEdges(bucket, graph));
      bucket = [edge];
    }
  }
  if (bucket.length) legs.push(legFromEdges(bucket, graph));
  return legs;
}

function journeyKey(legs) {
  return legs
    .map((l) => `${l.mode}:${l.routeId || 'walk'}:${l.boardStopId || ''}-${l.exitStopId || ''}`)
    .join('>');
}

function summarise(legs) {
  const fare = legs.reduce((sum, l) => sum + (l.fareBdt == null ? 0 : l.fareBdt), 0);
  const fareComplete = legs.every((l) => l.mode === 'walk' || l.fareBdt != null);
  const minutes = legs.reduce((sum, l) => sum + (l.minutes == null ? 0 : l.minutes), 0);
  const walkM = legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + (l.distanceM || 0), 0);
  const transit = legs.filter((l) => l.mode !== 'walk');
  const verified = transit.length > 0 && transit.every((l) => l.verified);
  const sample = transit.some((l) => l.sample);
  const lastVerifiedAt = transit.reduce((acc, l) => {
    if (!l.lastVerifiedAt) return acc;
    return !acc || l.lastVerifiedAt < acc ? l.lastVerifiedAt : acc;
  }, null);
  return {
    totalMinutes: minutes,
    totalFare: fareComplete ? fare : null,
    fareComplete,
    walkMeters: Math.round(walkM),
    transfers: Math.max(0, transit.length - 1),
    verified,
    sample,
    lastVerifiedAt,
    reliability: verified ? 'যাচাইকৃত' : sample ? 'নমুনা' : 'আনুমানিক'
  };
}

/**
 * Plan journeys between two coordinates.
 * @param {object} options
 * @param {object} options.data transport dataset
 * @param {{lat:number,lon:number,name?:string}} options.from
 * @param {{lat:number,lon:number,name?:string}} options.to
 * @param {string} [options.criterion] cheapest | fastest | leastWalking | fewestTransfers
 * @param {string[]} [options.modes] allowed transport modes
 * @returns {Array} journeys, best first
 */
export function planJourneys({ data, from, to, criterion = 'cheapest', modes = [], maxResults = 6 } = {}) {
  if (!data || !from || !to) return [];
  if (!Number.isFinite(Number(from.lat)) || !Number.isFinite(Number(to.lat))) return [];
  const graph = buildGraph(data);
  if (!graph.stops.size) return [];

  const criteria = [...new Set([criterion, 'cheapest', 'fastest', 'leastWalking', 'fewestTransfers'])];
  const journeys = [];
  const seen = new Set();

  for (const c of criteria) {
    const found = search(graph, from, to, c, modes);
    if (!found || !found.path.length) continue;
    const legs = mergeLegs(found.path, graph).filter((l) => !(l.mode === 'walk' && l.distanceM < 40));
    if (!legs.length) continue;
    const key = journeyKey(legs);
    if (seen.has(key)) continue;
    seen.add(key);
    journeys.push({
      id: `j-${c}-${journeys.length}`,
      criterion: c,
      fromName: from.name || null,
      toName: to.name || null,
      legs,
      ...summarise(legs)
    });
    if (journeys.length >= maxResults) break;
  }

  // Direct walking option, only when honestly walkable.
  const directM = Math.round(haversineM(from, to));
  if (directM > 60 && directM <= MAX_DIRECT_WALK_M) {
    const legs = [
      {
        mode: 'walk',
        routeId: null,
        routeName: null,
        boardName: from.name || null,
        exitName: to.name || null,
        fareBdt: 0,
        minutes: walkMinutes(directM),
        distanceM: directM,
        verified: true,
        sample: false,
        source: null,
        lastVerifiedAt: null
      }
    ];
    const key = journeyKey(legs);
    if (!seen.has(key)) {
      journeys.push({
        id: `j-walk-${journeys.length}`,
        criterion: 'walk',
        fromName: from.name || null,
        toName: to.name || null,
        legs,
        ...summarise(legs),
        transfers: 0
      });
    }
  }

  return journeys.slice(0, maxResults);
}

export const SORT_CRITERIA = [
  { id: 'cheapest', label: 'সস্তা' },
  { id: 'fastest', label: 'দ্রুত' },
  { id: 'leastWalking', label: 'কম হাঁটা' },
  { id: 'fewestTransfers', label: 'কম বদল' }
];
