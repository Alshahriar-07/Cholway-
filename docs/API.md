# API reference (Render)

Base path: `/api/v1`. JSON in, JSON out. Body limit 128 kB. General rate limit 150 requests/minute per IP; write routes have tighter limits. Authenticated routes need `Authorization: Bearer <supabase-access-token>`.

Errors use `{ "error": "CODE", "message": "English message" }`. 5xx messages are generic by design.

## Public

### `GET /health`
At the service root (`https://cholway.onrender.com/health`), not under `/api/v1`. Service and dataset state. Never includes secrets.

### `GET /transit`
Full transport dataset: `version`, `stops`, `places`, `routes`, `serviceAlerts`.
Cache: `public, max-age=60, stale-while-revalidate=600`.

### `GET /stops?q=`
Filtered stops, max 200.

### `GET /routes/:id`
One route. `404 ROUTE_NOT_FOUND` if missing.

### `GET /search?q=`
Up to 20 stops/places matching name, English name or alias.

### `POST /plan`
Body:
```json
{
  "from": { "name": "Shahbagh", "lat": 23.7389, "lon": 90.3957 },
  "to":   { "name": "Mirpur 10", "lat": 23.8069, "lon": 90.3687 },
  "criterion": "cheapest",
  "modes": ["bus", "leguna"]
}
```
`criterion`: `cheapest` | `fastest` | `leastWalking` | `fewestTransfers`.
Response: `journeys[]` from the deterministic engine, plus dataset version. Missing fares stay `null`. The engine never invents stops or routes.
Rate limit: 40/minute.

## Community

### `GET /community?lat=&lon=&radiusKm=&limit=`
Requires Supabase. Returns `community_reports_with_counts` rows (status, vote counts). Bounding-box filter around the point.

### `POST /community` (auth)
```json
{ "type": "traffic", "description": "One side of the road is closed", "lat": 23.7, "lon": 90.4, "clientId": "..." }
```
Valid types: the 11 report types in `REPORT_TYPES`. Description 5–280 characters. Duplicate `clientId` returns `{ "duplicate": true }`.

### `POST /community/:id/votes` (auth)
`{ "vote": "still_here" | "resolved" | "incorrect" }`. Upsert; one vote per user per report enforced by the primary key.

### `GET /reports` (auth)
The caller's own reports.

## Rides

### `POST /rides` (auth)
```json
{
  "pickup": { "name": "Shahbagh", "lat": 23.7389, "lon": 90.3957 },
  "destination": { "name": "Mirpur 10", "lat": 23.8069, "lon": 90.3687 },
  "vehicle": "motorcycle",
  "quotedFareLow": 180,
  "quotedFareHigh": 220,
  "quoteSample": false,
  "contactPhone": "01712345678"
}
```
Creates a ride with status `requested`. `contactPhone` is normalised to `+8801XXXXXXXXX`; when omitted the profile number is used, and a missing number returns `400 PHONE_REQUIRED`. Uses the service role when configured, otherwise the passenger's token under RLS.
Rate limit: 10/minute.

### `GET /rides` (auth)
The caller's 30 latest rides as passenger or rider.

### `GET /rides/:id` (auth)
Owner or assigned rider only. Adds `driver` details when a rider is assigned.

### `POST /rides/:id/cancel` (auth)
Passenger only. Closed rides return `409 RIDE_CLOSED`. With the service role it is a normal update; without it the API calls the restricted `cancel_ride` database function.

## Rider mode

### `POST /riders/availability` (auth)
`{ online, lat, lon, vehicle?, area?, radiusKm? }`. Online requires real coordinates. Writes `rider_profiles` and the private `rider_locations` row.

### `GET /riders/me` (auth)
Availability, vehicle, area, radius, today's completed rides and earnings, and up to 10 open requests.

### `POST /riders/requests/:id/accept` / `decline` (auth)
Accept assigns the ride atomically only while it is still `requested`/`searching`. Self-acceptance is rejected.

## AI

### `POST /ai/explain-route`
Body `{ "journey": { ... } }` — a journey returned by `/plan`. The AI receives only those facts and is told not to invent or change anything. Returns `{ text, provider, model }`.
Without `ANTHROPIC_API_KEY`: `503 AI_NOT_CONFIGURED`.
Rate limit: 20/minute.

## Cloudflare Worker (live)

Base from `VITE_LIVE_API_BASE_URL`. All routes require a Supabase bearer token.

| Route | Method | Purpose |
| --- | --- | --- |
| `/health` | GET | Worker state |
| `/api/live/presence` | POST | `{ online, lat, lon }` — rider availability |
| `/api/live/location` | POST | Real GPS update (optionally with `rideId`) |
| `/api/live/nearby` | GET | Nearby rider count/distance only, never exact coordinates |
| `/api/live/rides/:id` | GET | Ride plus last known location (participants only) |
| `/api/live/rides/:id/location` | POST | Genuine GPS update for an active ride; stored in a Durable Object |

Coordinates are validated, rate limited per user, and only accepted for authenticated ride participants. The worker never generates a position.
