# Environment variables

Never commit real values. `.env` is ignored by Git. The browser bundle may contain only `VITE_*` values.

## Frontend (Vercel or local `.env`)

| Variable | Secret | Required | Effect when empty |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | no | for accounts | Sign-in shows a configuration notice; guest mode works. |
| `VITE_SUPABASE_ANON_KEY` | no (public key) | for accounts | Same as above. RLS still protects data. |
| `VITE_API_BASE_URL` | no | for API features | App is local-only: bundled/cached dataset, local report queue, ride booking disabled. |
| `VITE_LIVE_API_BASE_URL` | no | for live rider data | Live GPS sharing and tracking report "not configured"; Rider Mode requests still work through the API. |
| `VITE_MAP_STYLE_URL` | no | recommended | Map shows a "map style is not configured" state; the rest of the app still works. |
| `VITE_MAP_SATELLITE_STYLE_URL` | no | optional | Satellite button reports “provider not configured”. |
| `VITE_MAP_TERRAIN_URL` | no | optional | 3D mode still tilts the map, without terrain elevation. |
| `VITE_MAP_ATTRIBUTION` | no | optional | Provider attribution text. |
| `VITE_RIDE_TARIFF_JSON` | no | optional | Vehicles show "Fare on request" until a tariff is configured. |
| `VITE_APP_URL` | no | recommended | Public HTTPS origin, no trailing slash. Builds the canonical link and absolute share-image URL. When empty, an HTTPS deployment uses its own origin. |

Map style URLs must be licensed for your traffic volume, caching and commercial use. Do not point them at scraped tiles.

## Secure origin for location

Geolocation works only on HTTPS, or on `localhost`. Plain HTTP on a LAN address cannot show the permission prompt. CHOLWAY detects this and shows a "Location needs HTTPS" state; the map stays usable. Use `npm run dev:https` for phone testing, and HTTPS in production.

## Render API (`server/`)

| Variable | Secret | Required | Notes |
| --- | --- | --- | --- |
| `PORT` | no | auto | Render sets it. |
| `NODE_ENV` | no | yes | `production` is the deployed setting. |
| `ALLOWED_ORIGIN` | no | recommended | Comma-separated frontend origins. `https://cholway.vercel.app` is always allowed; localhost dev origins are added; an unknown origin never receives `Access-Control-Allow-Origin`. |
| `SUPABASE_URL` | no | for auth/community/rides | Project URL. |
| `SUPABASE_ANON_KEY` | no | for community reads | Public key; used to verify user tokens. |
| `SUPABASE_SERVICE_ROLE_KEY` | **yes** | for rider mode and private rider reads | Server only. Passenger ride create/read/cancel also works with the user token under RLS. Never send to a browser. |
| `TRANSIT_DATA_PATH` | no | no | Defaults to `server/data/transit.json`. |
| `AI_PROVIDER` | no | no | Defaults to `anthropic`. |
| `ANTHROPIC_API_KEY` | **yes** | for AI | `/api/v1/ai/explain-route` returns 503 without it. |
| `AI_MODEL` | no | no | Defaults to `claude-sonnet-4-5`. Set the model your account can use. |
| `AI_BASE_URL` | no | no | For a compatible provider gateway. |
| `APP_VERSION` | no | no | Shown in `/health`. |

## Cloudflare Worker (`cloudflare-worker/`)

Set secrets with `npx wrangler secret put NAME`.

| Variable | Type | Required | Notes |
| --- | --- | --- | --- |
| `SUPABASE_URL` | secret | yes | Project URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | secret | yes | Worker writes presence and ride room data. |
| `ALLOWED_ORIGIN` | var | recommended | Comma-separated allowed origins. Defaults to the production site plus localhost, never a wildcard. Redeploy after changing. |

## Local files

- `.env` — frontend values (ignored by Git).
- `server/.env` — not read automatically; export variables or use Render's dashboard.
- Cloudflare secrets live in Cloudflare, never in `wrangler.toml`.

## Configuration check

`GET /health` on the API reports `supabase`, `serviceRole` and `ai` booleans. The app's **Settings → Service status** section shows the same state from the browser's point of view.
