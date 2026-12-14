import express from 'express';
import cors from 'cors';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planJourneys } from '../../shared/routing-engine.js';
import { db, supabaseConfigured, serviceRoleConfigured, verifyToken, SupabaseError } from './supabase.js';
import { explainJourney, aiConfigured, AiError } from './ai.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = process.env.TRANSIT_DATA_PATH || path.resolve(here, '../data/transit.json');
const PORT = Number(process.env.PORT || 8787);

/**
 * CORS allow-list.
 *
 * `ALLOWED_ORIGIN` (comma separated) is the source of truth. The production
 * frontend origin is always included so a missing dashboard variable cannot
 * silently break every browser request again. Local development origins are
 * included so a developer can point at the deployed API.
 */
const PRODUCTION_ORIGINS = ['https://cholway.vercel.app'];
const DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173'
];
const CONFIGURED_ORIGINS = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const ORIGIN_ALLOWLIST = new Set([
  ...PRODUCTION_ORIGINS,
  // Local development may point at the deployed API. These origins are not
  // trusted with anything a browser does not already control.
  ...DEV_ORIGINS,
  ...CONFIGURED_ORIGINS
]);

const REPORT_TYPES = new Set([
  'accident',
  'road_closed',
  'traffic',
  'waterlogging',
  'damaged_road',
  'construction',
  'broken_vehicle',
  'checkpoint',
  'transport_issue',
  'unsafe_area',
  'other'
]);
const VEHICLES = new Set(['motorcycle', 'cng', 'car']);
const VOTES = new Set(['still_here', 'resolved', 'incorrect']);
const MODES = new Set(['bus', 'minibus', 'leguna', 'cng', 'rickshaw', 'car', 'train', 'ferry', 'metro']);
const PLAN_CRITERIA = new Set(['cheapest', 'fastest', 'leastWalking', 'fewestTransfers']);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

/* ---------- dataset ---------- */
let dataset = null;
let datasetError = null;

async function loadDataset() {
  const raw = await fs.readFile(DATA_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  const stopIds = new Set((parsed.stops || []).map((s) => s.id));
  for (const route of parsed.routes || []) {
    for (const stopId of route.stops || []) {
      if (!stopIds.has(stopId)) throw new Error(`Dataset error: route ${route.id} references unknown stop ${stopId}`);
    }
  }
  dataset = parsed;
  datasetError = null;
  return parsed;
}

async function getDataset() {
  if (dataset) return dataset;
  if (datasetError) throw datasetError;
  try {
    return await loadDataset();
  } catch (err) {
    datasetError = err;
    throw err;
  }
}

/* ---------- helpers ---------- */
class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function number(value, { min = -Infinity, max = Infinity } = {}) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

function point(body, prefix = '') {
  const nested = prefix && body?.[prefix] && typeof body[prefix] === 'object' ? body[prefix] : null;
  const lat = number(nested ? nested.lat : body?.[prefix ? `${prefix}_lat` : 'lat'], { min: -90, max: 90 });
  const lon = number(nested ? nested.lon : body?.[prefix ? `${prefix}_lon` : 'lon'], { min: -180, max: 180 });
  if (lat == null || lon == null) return null;
  const name = nested ? nested.name : body?.[prefix ? `${prefix}_name` : 'name'];
  return { lat, lon, name: typeof name === 'string' ? name.slice(0, 120) : null };
}

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

/**
 * Normalise a Bangladesh mobile number to +8801XXXXXXXXX.
 * Accepts 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX. Returns null otherwise.
 */
function bdPhone(value) {
  const raw = String(value || '').trim().replace(/[\s\-().]/g, '');
  if (!raw) return null;
  let digits = raw.startsWith('+') ? raw.slice(1) : raw;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('880')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return /^1[3-9]\d{8}$/.test(digits) ? `+880${digits}` : null;
}

/**
 * Contact number for a ride: the number sent with the booking, otherwise the
 * one saved in the passenger's profile. Never invented.
 */
async function rideContactPhone(req) {
  const direct = bdPhone(req.body?.contactPhone);
  if (direct) return direct;
  const rows = await db
    .select('profiles', `select=phone&id=eq.${req.user.id}&limit=1`, { token: req.token })
    .catch(() => null);
  return bdPhone(rows?.[0]?.phone);
}

/**
 * Rides are written with the service role when it is configured. Without it,
 * the passenger's own token is used and RLS still restricts every row to them.
 */
function rideAccess(req) {
  return serviceRoleConfigured() ? { useService: true } : { token: req.token };
}

async function requireUser(req, _res, next) {
  try {
    if (!supabaseConfigured()) throw new HttpError(503, 'AUTH_NOT_CONFIGURED', 'Supabase is not configured');
    const token = bearer(req);
    if (!token) throw new HttpError(401, 'AUTH_REQUIRED', 'Sign in required');
    const user = await verifyToken(token);
    if (!user?.id) throw new HttpError(401, 'INVALID_SESSION', 'Session is not valid');
    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

/* ---------- rate limiting ---------- */
const buckets = new Map();
function rateLimit({ windowMs = 60000, max = 120, key = 'general' } = {}) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const id = `${key}:${ip}`;
    let bucket = buckets.get(id);
    if (!bucket || bucket.reset < now) {
      bucket = { count: 0, reset: now + windowMs };
      buckets.set(id, bucket);
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.reset - now) / 1000)));
      return res.status(429).json({ error: 'RATE_LIMITED', message: 'Too many requests. Try again in a moment.' });
    }
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.reset < now) buckets.delete(key);
}, 60000).unref?.();

/* ---------- middleware ---------- */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');
  next();
});
app.use(
  cors({
    origin(origin, callback) {
      // No Origin header: curl, health checks and server-to-server calls.
      if (!origin) return callback(null, true);
      return callback(null, ORIGIN_ALLOWLIST.has(origin));
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    exposedHeaders: ['X-RateLimit-Remaining', 'Retry-After'],
    maxAge: 600,
    optionsSuccessStatus: 204,
    credentials: false
  })
);
app.use(express.json({ limit: '128kb' }));
app.use(rateLimit({ max: 150 }));

app.use((req, _res, next) => {
  if (req.path === '/health') return next();
  const started = Date.now();
  req.on('finish', () => {
    const line = JSON.stringify({ t: new Date().toISOString(), method: req.method, path: req.path, status: _res.statusCode, ms: Date.now() - started });
    if (_res.statusCode >= 500) console.error(line);
    else console.log(line);
  });
  next();
});

/* ---------- health ---------- */
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'cholway-api',
    version: process.env.APP_VERSION || '1.0.0',
    time: new Date().toISOString(),
    dataset: dataset ? { version: dataset.version, routes: dataset.routes?.length || 0 } : { loaded: false },
    services: {
      supabase: supabaseConfigured(),
      serviceRole: serviceRoleConfigured(),
      ai: aiConfigured()
    }
  });
});

/* ---------- transport ---------- */
app.get(
  '/api/v1/transit',
  asyncRoute(async (_req, res) => {
    const data = await getDataset();
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=600');
    res.json(data);
  })
);

app.get(
  '/api/v1/stops',
  asyncRoute(async (req, res) => {
    const data = await getDataset();
    const q = String(req.query.q || '').toLowerCase().trim();
    const stops = (data.stops || []).filter((stop) => !q || `${stop.name} ${stop.nameEn || ''}`.toLowerCase().includes(q));
    res.json({ stops: stops.slice(0, 200) });
  })
);

app.get(
  '/api/v1/routes/:id',
  asyncRoute(async (req, res) => {
    const data = await getDataset();
    const route = (data.routes || []).find((r) => r.id === req.params.id);
    if (!route) throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Route not found');
    res.json(route);
  })
);

app.get(
  '/api/v1/search',
  asyncRoute(async (req, res) => {
    const data = await getDataset();
    const q = String(req.query.q || '').toLowerCase().trim();
    if (!q) return res.json({ results: [] });
    const entries = [
      ...(data.stops || []).map((s) => ({ ...s, type: 'stop' })),
      ...(data.places || []).map((p) => ({ ...p, type: p.type || 'place' }))
    ];
    const results = entries
      .filter((entry) => `${entry.name} ${entry.nameEn || ''} ${(entry.aliases || []).join(' ')}`.toLowerCase().includes(q))
      .slice(0, 20);
    res.json({ results });
  })
);

app.post(
  '/api/v1/plan',
  rateLimit({ max: 40, key: 'plan' }),
  asyncRoute(async (req, res) => {
    const data = await getDataset();
    const from = point(req.body, 'from');
    const to = point(req.body, 'to');
    if (!from || !to) throw new HttpError(400, 'INVALID_POINTS', 'Valid origin and destination are required');
    const criterion = PLAN_CRITERIA.has(req.body?.criterion) ? req.body.criterion : 'cheapest';
    const modes = Array.isArray(req.body?.modes) ? req.body.modes.filter((m) => MODES.has(m)).slice(0, 8) : [];
    const journeys = planJourneys({ data, from, to, criterion, modes });
    res.set('Cache-Control', 'no-store');
    res.json({ journeys, source: 'engine', dataset: { version: data.version, sample: (data.routes || []).some((r) => r.sample) } });
  })
);

/* ---------- community ---------- */
app.get(
  '/api/v1/community',
  asyncRoute(async (req, res) => {
    if (!supabaseConfigured()) throw new HttpError(503, 'COMMUNITY_NOT_CONFIGURED', 'Community server is not configured');
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
    const lat = number(req.query.lat, { min: -90, max: 90 });
    const lon = number(req.query.lon, { min: -180, max: 180 });
    const radiusKm = Math.min(150, Math.max(1, Number(req.query.radiusKm) || 50));
    let query = `select=*&order=created_at.desc&limit=${limit}`;
    if (lat != null && lon != null) {
      const dLat = radiusKm / 111;
      const dLon = radiusKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
      query += `&lat=gte.${(lat - dLat).toFixed(5)}&lat=lte.${(lat + dLat).toFixed(5)}`;
      query += `&lon=gte.${(lon - dLon).toFixed(5)}&lon=lte.${(lon + dLon).toFixed(5)}`;
    }
    const rows = await db.select('community_reports_with_counts', query, { token: bearer(req) });
    res.json({ reports: rows });
  })
);

app.post(
  '/api/v1/community',
  rateLimit({ max: 20, key: 'community' }),
  asyncRoute(async (req, res) => {
    const token = bearer(req);
    let user;
    try {
      user = token ? await verifyToken(token) : null;
    } catch {
      user = null;
    }
    if (!user) throw new HttpError(401, 'AUTH_REQUIRED', 'Sign in to send a report');
    const body = req.body || {};
    if (!REPORT_TYPES.has(body.type)) throw new HttpError(400, 'INVALID_TYPE', 'Report type is not valid');
    const description = String(body.description || '').trim();
    if (description.length < 5 || description.length > 280) throw new HttpError(400, 'INVALID_DESCRIPTION', 'Description must be 5–280 characters');
    const lat = number(body.lat, { min: -90, max: 90 });
    const lon = number(body.lon, { min: -180, max: 180 });
    const row = {
      user_id: user.id,
      client_id: typeof body.clientId === 'string' ? body.clientId.slice(0, 80) : null,
      report_type: body.type,
      description,
      lat,
      lon,
      status: 'pending'
    };
    try {
      const inserted = await db.insert('community_reports', row, { token, prefer: 'return=representation,resolution=ignore-duplicates' });
      res.status(201).json({ report: inserted?.[0] || null });
    } catch (err) {
      if (err.status === 409) return res.status(200).json({ duplicate: true });
      throw err;
    }
  })
);

app.post(
  '/api/v1/community/:id/votes',
  rateLimit({ max: 60, key: 'votes' }),
  asyncRoute(async (req, res) => {
    const token = bearer(req);
    const user = token ? await verifyToken(token) : null;
    if (!user) throw new HttpError(401, 'AUTH_REQUIRED', 'Sign in to vote');
    const vote = req.body?.vote;
    if (!VOTES.has(vote)) throw new HttpError(400, 'INVALID_VOTE', 'Vote is not valid');
    const reportId = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(reportId)) throw new HttpError(400, 'INVALID_REPORT_ID', 'Report ID is not valid');
    const rows = await db.insert(
      'report_votes',
      { report_id: reportId, user_id: user.id, vote },
      { token, prefer: 'return=representation,resolution=merge-duplicates' }
    );
    res.status(201).json({ vote: rows?.[0] || null });
  })
);

app.get(
  '/api/v1/reports',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await db.select('community_reports_with_counts', `select=*&user_id=eq.${req.user.id}&order=created_at.desc&limit=50`, { token: req.token });
    res.json({ reports: rows });
  })
);

/* ---------- rides ---------- */
function ridePoints(body) {
  const pickup = point(body, 'pickup');
  const destination = point(body, 'destination');
  return { pickup, destination };
}

app.post(
  '/api/v1/rides',
  requireUser,
  rateLimit({ max: 10, key: 'rides' }),
  asyncRoute(async (req, res) => {
    const { pickup, destination } = ridePoints(req.body);
    if (!pickup || !destination) throw new HttpError(400, 'INVALID_POINTS', 'Pickup and destination are required');
    if (!VEHICLES.has(req.body?.vehicle)) throw new HttpError(400, 'INVALID_VEHICLE', 'Vehicle is not valid');
    const contactPhone = await rideContactPhone(req);
    if (!contactPhone) {
      throw new HttpError(400, 'PHONE_REQUIRED', 'Add a Bangladesh mobile number before booking a ride');
    }
    const row = {
      passenger_id: req.user.id,
      vehicle: req.body.vehicle,
      pickup_name: pickup.name,
      pickup_lat: pickup.lat,
      pickup_lon: pickup.lon,
      destination_name: destination.name,
      destination_lat: destination.lat,
      destination_lon: destination.lon,
      quoted_fare_low: number(req.body.quotedFareLow, { min: 0, max: 100000 }),
      quoted_fare_high: number(req.body.quotedFareHigh, { min: 0, max: 100000 }),
      quote_sample: req.body.quoteSample === true,
      contact_phone: contactPhone,
      status: 'requested'
    };
    const inserted = await db.insert('rides', row, { ...rideAccess(req), prefer: 'return=representation' });
    const ride = inserted?.[0];
    if (!ride) throw new HttpError(502, 'RIDE_CREATE_FAILED', 'Could not create the ride');
    await db.insert('ride_events', { ride_id: ride.id, actor_id: req.user.id, type: 'requested', payload: { vehicle: row.vehicle } }, rideAccess(req)).catch(() => {});
    res.status(201).json({ ride });
  })
);

app.get(
  '/api/v1/rides',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await db.select(
      'rides',
      `select=*&or=(passenger_id.eq.${req.user.id},rider_id.eq.${req.user.id})&order=created_at.desc&limit=30`,
      rideAccess(req)
    );
    res.json({ rides: rows });
  })
);

async function findRide(id, req) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new HttpError(400, 'INVALID_RIDE_ID', 'Ride ID is not valid');
  const rows = await db.select('rides', `select=*&id=eq.${id}&limit=1`, rideAccess(req));
  return rows?.[0] || null;
}

app.get(
  '/api/v1/rides/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    const ride = await findRide(req.params.id, req);
    if (!ride) throw new HttpError(404, 'RIDE_NOT_FOUND', 'Ride not found');
    if (ride.passenger_id !== req.user.id && ride.rider_id !== req.user.id) throw new HttpError(403, 'FORBIDDEN', 'You cannot view this ride');
    let driver = null;
    if (ride.rider_id) {
      const profiles = await db.select('profiles', `select=id,display_name,phone&id=eq.${ride.rider_id}`, { useService: true });
      const p = profiles?.[0];
      if (p) driver = { name: p.display_name, phone: p.phone, vehicle: ride.vehicle, plate: ride.vehicle_plate || null };
    }
    res.json({ ride: { ...ride, driver } });
  })
);

app.post(
  '/api/v1/rides/:id/cancel',
  requireUser,
  asyncRoute(async (req, res) => {
    const ride = await findRide(req.params.id, req);
    if (!ride) throw new HttpError(404, 'RIDE_NOT_FOUND', 'Ride not found');
    if (ride.passenger_id !== req.user.id) throw new HttpError(403, 'FORBIDDEN', 'Only the passenger can cancel this ride');
    if (['completed', 'cancelled'].includes(ride.status)) throw new HttpError(409, 'RIDE_CLOSED', 'Ride is already closed');
    const reason = String(req.body?.reason || 'passenger_cancelled').slice(0, 120);
    if (serviceRoleConfigured()) {
      await db.update(
        'rides',
        `id=eq.${ride.id}&passenger_id=eq.${req.user.id}`,
        { status: 'cancelled', cancelled_at: new Date().toISOString(), cancel_reason: reason },
        { useService: true }
      );
    } else {
      // Narrow security-definer function: a passenger can only cancel their own
      // open ride, never change any other column.
      await db.rpc('cancel_ride', { p_ride_id: ride.id, p_reason: reason }, { token: req.token }).catch((err) => {
        throw new HttpError(409, 'RIDE_NOT_CANCELLABLE', err?.message || 'Ride can no longer be cancelled');
      });
    }
    res.json({ ok: true });
  })
);

/* ---------- rider mode ---------- */
app.post(
  '/api/v1/riders/availability',
  requireUser,
  asyncRoute(async (req, res) => {
    if (!serviceRoleConfigured()) throw new HttpError(503, 'RIDERS_NOT_CONFIGURED', 'Rider service is not configured');
    const available = req.body?.online === true;
    const row = {
      user_id: req.user.id,
      available,
      online_at: available ? new Date().toISOString() : null,
      vehicle: VEHICLES.has(req.body?.vehicle) ? req.body.vehicle : 'motorcycle',
      area: typeof req.body?.area === 'string' ? req.body.area.slice(0, 80) : null,
      radius_km: number(req.body?.radiusKm, { min: 1, max: 60 }) || 10
    };
    await db.insert('rider_profiles', row, { useService: true, prefer: 'return=representation,resolution=merge-duplicates' });
    const lat = number(req.body?.lat, { min: -90, max: 90 });
    const lon = number(req.body?.lon, { min: -180, max: 180 });
    if (available && lat != null && lon != null) {
      await db.insert(
        'rider_locations',
        { user_id: req.user.id, lat, lon, updated_at: new Date().toISOString() },
        { useService: true, prefer: 'return=representation,resolution=merge-duplicates' }
      );
    }
    res.json({ ok: true, available });
  })
);

app.get(
  '/api/v1/riders/me',
  requireUser,
  asyncRoute(async (req, res) => {
    if (!serviceRoleConfigured()) throw new HttpError(503, 'RIDERS_NOT_CONFIGURED', 'Rider service is not configured');
    const profileRows = await db.select('rider_profiles', `select=*&user_id=eq.${req.user.id}`, { useService: true });
    const profile = profileRows?.[0] || null;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const rides = await db.select(
      'rides',
      `select=id,status,fare_bdt,completed_at&rider_id=eq.${req.user.id}&created_at=gte.${startOfDay.toISOString()}`,
      { useService: true }
    );
    const completed = (rides || []).filter((r) => r.status === 'completed');
    const requests = await db.select('rides', `select=id,vehicle,pickup_name,pickup_lat,pickup_lon,destination_name,quoted_fare_low,created_at,contact_phone&status=eq.requested&rider_id=is.null&order=created_at.asc&limit=10`, { useService: true });
    res.json({
      available: !!profile?.available,
      vehicle: profile?.vehicle || 'motorcycle',
      area: profile?.area || null,
      radiusKm: profile?.radius_km || 10,
      todayEarningsBdt: completed.reduce((sum, r) => sum + (Number(r.fare_bdt) || 0), 0),
      ridesToday: completed.length,
      requests: (requests || []).map((r) => ({
        id: r.id,
        vehicle: r.vehicle,
        pickup: { name: r.pickup_name, lat: r.pickup_lat },
        destination: { name: r.destination_name },
        quotedFareLow: r.quoted_fare_low,
        contactPhone: r.contact_phone || null,
        createdAt: r.created_at
      }))
    });
  })
);

app.post(
  '/api/v1/riders/requests/:id/accept',
  requireUser,
  asyncRoute(async (req, res) => {
    if (!serviceRoleConfigured()) throw new HttpError(503, 'RIDERS_NOT_CONFIGURED', 'Rider service is not configured');
    const ride = await findRide(req.params.id, req);
    if (!ride) throw new HttpError(404, 'RIDE_NOT_FOUND', 'Request not found');
    if (ride.passenger_id === req.user.id) throw new HttpError(403, 'FORBIDDEN', 'You cannot accept your own ride');
    if (ride.rider_id && ride.rider_id !== req.user.id) throw new HttpError(409, 'ALREADY_ASSIGNED', 'Request already taken');
    const updated = await db.update(
      'rides',
      `id=eq.${ride.id}&status=in.(requested,searching)`,
      { rider_id: req.user.id, status: 'accepted', accepted_at: new Date().toISOString() },
      { useService: true, prefer: 'return=representation' }
    );
    if (!updated?.length) throw new HttpError(409, 'RIDE_UNAVAILABLE', 'Request is no longer open');
    await db.insert('ride_events', { ride_id: ride.id, actor_id: req.user.id, type: 'accepted', payload: {} }, { useService: true }).catch(() => {});
    res.json({ ride: updated[0] });
  })
);

app.post(
  '/api/v1/riders/requests/:id/decline',
  requireUser,
  asyncRoute(async (req, res) => {
    if (!serviceRoleConfigured()) throw new HttpError(503, 'RIDERS_NOT_CONFIGURED', 'Rider service is not configured');
    const ride = await findRide(req.params.id, req);
    if (!ride) throw new HttpError(404, 'RIDE_NOT_FOUND', 'Request not found');
    await db.insert('ride_events', { ride_id: ride.id, actor_id: req.user.id, type: 'declined', payload: {} }, { useService: true }).catch(() => {});
    res.json({ ok: true });
  })
);

/* ---------- AI explainer ---------- */
app.post(
  '/api/v1/ai/explain-route',
  rateLimit({ max: 20, key: 'ai' }),
  asyncRoute(async (req, res) => {
    const journey = req.body?.journey;
    if (!journey || !Array.isArray(journey.legs)) throw new HttpError(400, 'INVALID_JOURNEY', 'A journey is required');
    if (JSON.stringify(journey).length > 12000) throw new HttpError(413, 'JOURNEY_TOO_LARGE', 'Journey data is too large');
    const result = await explainJourney(journey);
    res.json(result);
  })
);

/* ---------- fallbacks ---------- */
app.use((req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: `Unknown endpoint: ${req.method} ${req.path}` });
});

app.use((err, _req, res, _next) => {
  const status = err.status || (err instanceof AiError ? err.status : 500);
  const code = err.code || err.error_code || 'SERVER_ERROR';
  if (status >= 500) console.error('[CHOLWAY API]', code, err.message);
  const safeMessage =
    status >= 500 && !(err instanceof SupabaseError)
      ? code === 'AI_NOT_CONFIGURED'
        ? 'Route explanation is not configured'
        : 'Server error'
      : err.message;
  res.status(status).json({ error: code, message: safeMessage });
});

const server = app.listen(PORT, '0.0.0.0', async () => {
  console.log(`CHOLWAY API listening on ${PORT}`);
  try {
    const data = await getDataset();
    console.log(`Dataset ${data.version}: ${data.routes?.length || 0} routes, ${data.stops?.length || 0} stops`);
  } catch (err) {
    console.error('Dataset failed to load:', err.message);
  }
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app };
