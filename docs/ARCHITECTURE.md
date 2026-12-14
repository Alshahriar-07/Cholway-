# Architecture

```text
Browser (Vite SPA + PWA)
  ├─ MapLibre map (style URL; honest fallback when tiles fail)
  ├─ IndexedDB: places, recents, queue, cache, downloads, votes, rides, settings
  ├─ Deterministic routing engine (shared/routing-engine.js)
  ├─ Transit dataset: IndexedDB/bundled cache first → Render API refresh
  ├─ Public places and stops → OpenStreetMap (Overpass, Nominatim), cached
  ├─ Community / reports / votes → Supabase (RLS) or Render API, offline queue fallback
  ├─ Auth → Supabase (email + password; confirmation link at signup)
  └─ Live presence and ride tracking → Cloudflare Worker (real GPS only)
        └─ Durable Object per ride stores the latest genuine location
```

## Frontend

- Plain ES modules and CSS. No framework; screens are lazy-loaded by `src/js/router.js`.
- `src/js/state.js` is the only shared mutable state. `storage.js` wraps IndexedDB with a localStorage fallback.
- Map screens keep one persistent MapLibre instance; pages overlay it.
- Design tokens and components live in `src/css/styles.css`; the Hind Siliguri font is bundled through `@fontsource`.
- The service worker (`public/sw.js`) caches the shell, runtime assets and the dataset. Navigations fall back to the cached `index.html`.

## Routing engine

`shared/routing-engine.js` builds a graph of stops, per-route segments and walking links (≤900 m). It runs Dijkstra once per criterion (`cheapest`, `fastest`, `leastWalking`, `fewestTransfers`), merges consecutive edges into legs, and returns the best journeys. The browser imports the same file as the API, so offline and online results are identical.

Fares come from each route record. Missing fares stay `null` and render `তথ্য নেই`. Times are distance-normalised from the route's own duration and labelled `আনুমানিক`. No LLM participates.

## Public data

- OpenStreetMap is the only external geographic source. `src/js/publicdata.js` queries it.
  - **Overpass API** for nearby bus stops and stations. Several public instances are tried once each; a refusal or timeout keeps the previous cache.
  - **Nominatim** for place search when the local dataset has no match. One request at a time, at least about one second apart, with a viewbox bias to the device position.
- Records are validated before use: coordinates must be finite and non-zero, names must be present, and duplicates are dropped.
- Every record carries `source`, `sourceUrl`, `license` and `verified: false`. The UI labels these results "Not verified" and shows the ODbL attribution.
- Results are cached in IndexedDB. The interface shows the last successful update time and keeps the cache when a request fails.
- No scraping, no paid API workarounds, no invented stops or places.

## Offline and sync

1. A report is written to the `queue` store with a client id and `pending` state.
2. When online, `sync.js` submits it through the same community service used online.
3. Duplicate `client_id` values are rejected by the API/Supabase unique index.
4. Votes are queued in `votes`; the database primary key prevents a second vote.
5. `sync.js` does nothing when no backend is configured, so items are never duplicated.
6. Cached public data refreshes without deleting user data.

## Backend

- Express on Render. Reads `server/data/transit.json` (kept in sync by `npm run sync:data`), validates stop references at startup, and exposes transport, planning, community, ride, rider and AI endpoints.
- Supabase REST is called server-side. Anonymous/user-token calls read community data; the service role writes rider state and is preferred for rides. Without it, ride creation and status use the passenger's token and RLS.
- The AI provider (Claude by default) receives a trimmed JSON of an engine-produced journey and is instructed to explain only, never to add facts.
- Cloudflare Worker validates Supabase tokens, accepts genuine coordinates, stores them in a per-ride Durable Object, and returns distance-only proximity data.

## Trust boundaries

| Boundary | Control |
| --- | --- |
| Browser → API | CORS allow-list, bearer token, validation, rate limits |
| Browser → Supabase | RLS, anon key only |
| API → Supabase | service role (server-side only) |
| Worker → Supabase | service role secret, token verification |
| API/Worker → AI | server-only key, facts-only prompt |

## Failure behaviour

- API down → cached dataset, local routing, queued reports.
- Supabase down → guest mode, local queue, clear notices.
- Worker down → Rider Mode and live tracking disabled with a reason.
- Map tiles unavailable → neutral fallback background, local stops/route overlay, explicit status text.
- AI unavailable → route screen shows the configuration message; the route is unaffected.
