# CHOLWAY — offline-first maps and local transport

CHOLWAY answers one question: **how do I get from here to there, what will it cost, and can I do it without a connection?**

It is a working web product (PWA) with a deterministic routing engine, offline storage, Supabase authentication, a Render API, a Cloudflare Worker for live rider data, and an optional Claude route explainer. Android packaging is a later step; the architecture is PWA-first.

> **Transport data status:** no transport records are bundled. The dataset starts empty and every transport screen shows an honest empty state. Add verified records to `public/data/transit.json` before launch. The app never marks unverified data as verified and never invents routes or fares.

---

## What works today

| Area | Status |
| --- | --- |
| Home map, GPS, compass, layers, map modes | Works when a licensed map style is configured. Without it, the map shows an explicit "not configured" state. |
| Search (English + Bangla names, stops, places, aliases) | Works from the loaded dataset; empty dataset shows empty states. |
| Route planning (cheapest / fastest / least walking / fewest transfers) | Deterministic graph engine, shared by browser and API. |
| Route detail, fare breakdown, verification labels | Shows the selected route only; missing fares read "Fare on request". |
| Start navigation, step guidance, voice, real GPS speed | Works. Remaining geometry is not invented. |
| Offline shell, cached data, saved places, report queue | Works. |
| Community feed, reports, votes | Works online with Supabase or the API; otherwise queues locally with a clear notice. |
| Photo on a report | Uploads to Supabase Storage when configured; stays on the device otherwise. |
| Ride booking, driver matching, live tracking | **Needs Render + Supabase (schema applied) + a signed-in account with a phone number.** Live tracking additionally needs the Worker. Booking reports the real blocking reason; no fake drivers. |
| Rider Mode presence, requests, earnings | Needs the Render API with its service-role key. Live GPS streaming additionally needs the Worker. Real GPS only. |
| Claude route explanation | Needs `ANTHROPIC_API_KEY` on the API. Explains engine output only. |
| Production deployment config | Present for Vercel, Render, Supabase and Cloudflare. |

---

## Quick start

Requirements: Node.js 20+.

```bash
npm install
npm run dev          # http://localhost:5173
```

The app runs with no backend: it uses `public/data/transit.json`, IndexedDB and the service worker.

### Test location on a phone

Browsers allow GPS only on a secure origin: HTTPS, or `localhost` on the same machine. A plain `http://192.168.x.x` address cannot open the permission prompt, and CHOLWAY says so instead of pretending.

```bash
npm run dev:https    # https://<your-lan-ip>:5173, self-signed certificate
```

Open the HTTPS address on the phone and accept the one-time certificate warning. Then tap the location control and allow access. If you denied the permission earlier, reset it for that site in the browser settings, then reload. Production deploys must stay on HTTPS.

Optional API (separate terminal):

```bash
npm --prefix server install
npm run api:dev      # http://localhost:8787
```

Then set `VITE_API_BASE_URL=http://localhost:8787/api/v1` in `.env`.

To run the production build locally:

```bash
npm run build
npm run preview      # http://localhost:4173 — service worker is active here
```

---

## Configuration

Copy `.env.example` to `.env` and fill what you have. Empty values switch a feature to a clearly labelled, non-operational state — they never fake success.

- Browser-safe only: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`, `VITE_LIVE_API_BASE_URL`, `VITE_MAP_STYLE_URL`, optional `VITE_MAP_SATELLITE_STYLE_URL`, `VITE_MAP_TERRAIN_URL`, `VITE_RIDE_TARIFF_JSON`, `VITE_APP_URL`.
- `VITE_APP_URL` is the public HTTPS origin. It makes the canonical link and the share image URL absolute. Without it, an HTTPS deploy uses its own origin.
- Server only: `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`. Never put these in `VITE_*`.
- Full list with owners and effects: [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

Supabase setup: run [supabase/schema.sql](supabase/schema.sql) in the SQL editor. See [docs/DATABASE.md](docs/DATABASE.md).

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Serve the built app |
| `npm run validate:transit` | Validate the dataset (ids, coordinates, references, fares) |
| `npm run sync:data` | Copy `public/data/transit.json` to `server/data/transit.json` |
| `npm run smoke:engine` | Deterministic engine check on an isolated fixture |
| `npm run check` | Dataset validation + syntax checks for browser, API and Worker |
| `npm --prefix server start` | Run the API in production mode |

---

## Project layout

```text
index.html                 English app shell (top bar, tab bar, icon slots)
src/css/styles.css         design tokens, components, motion
src/js/main.js             bootstrap, intro, localization, sync
src/js/i18n.js             centralized EN/BN strings; English is default
src/js/icons.js            single Lucide icon mapping
src/js/config.js           the only frontend configuration layer
src/js/screens/            home, search, navigation, route, nav3d, ride, community,
                           report, profile, saved, rider, offline, settings, auth
src/js/                    map, transit, community, ride, storage, sync, api, auth, ui
shared/routing-engine.js   deterministic routing engine (browser + API)
public/                    manifest, service worker, transport dataset, icons
server/                    Express API for Render (transport, community, rides, AI)
cloudflare-worker/         live presence, GPS updates, Durable Object ride room
supabase/schema.sql        tables, RLS, indexes, triggers, storage bucket
vercel.json                SPA routing, caching, security headers
docs/                      architecture, deployment, API, database, production
```

The original design references stay untouched in `Design UI-UX/` and `assets/`.

---

## Product rules the code enforces

1. Offline first: app shell, search, routing, saved places and report queue work without internet.
2. No invented facts. Missing values read "Information unavailable"; unverified values are marked "Estimated"; no demo records are shown.
3. The routing engine is the only source of routes. AI only explains its output.
4. Vehicle positions come from real device GPS only. There is no simulated driver.
5. Four bottom tabs only: Home, Navigation, Ride, Profile.
6. English is the default interface language; Bangla is available in Settings. Locally bundled fonts, 44 px touch targets, reduced-motion support.
7. Every service URL comes from the central config. Documented public production fallbacks exist so a missing dashboard variable cannot disable the app; no private endpoint or key is hardcoded.

---

## Known limits

- No verified Bangladesh transport dataset is included.
- Map tiles need a licensed provider and a network connection. Offline packages in the app store **transit data**, not map tiles — bulk-downloading public tile servers is not permitted.
- Satellite and 3D imagery stay disabled until a licensed style URL is configured.
- Ride matching is implemented server-side. Booking needs the deployed API, the Supabase schema, and a signed-in account with a Bangladesh phone number. Without the server service-role key, passengers can still book and cancel; rider accept/decline stays unavailable with an explicit reason.
- Rider operations need legal and BRTA review before a real launch.
- There is no payment integration.

See [docs/PRODUCTION.md](docs/PRODUCTION.md) for the launch checklist and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit.

## License

Project source belongs to the CHOLWAY project. Third-party libraries, map data, fonts and imagery keep their own licences; see [LICENSE-THIRD-PARTY.md](LICENSE-THIRD-PARTY.md).
