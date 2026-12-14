# Production readiness

## Security implemented

- Supabase Auth with **email + password only**: signup sends a confirmation link, a verified user signs in with the password, and the session is persisted and refreshed. There is no OTP, magic link, passwordless or phone-number login.
- Row Level Security on every table; ownership checks in policies.
- Ride creation uses the service role when it is configured; otherwise it uses the passenger's own token, and RLS still restricts every row to that passenger. Rider presence and accept/decline require the service role. Clients have **no** general update policy for rides; a passenger can only cancel their own open ride through the narrow `cancel_ride` function.
- Rider attempts to accept are atomic (`status in (requested, searching)` in the update filter) and self-acceptance returns `403`.
- Rider coordinates have no public select policy; the API/Worker expose distance only.
- Request validation for coordinates, enums, description length, ride ids and journey size.
- Rate limits: 150/min general, 40/min planning, 20/min community writes and AI, 10/min ride creation, 60/min votes; the Worker limits per user and path.
- Request body limit 128 kB; JSON only; unknown bodies rejected.
- CORS allow-list from `ALLOWED_ORIGIN`, plus the canonical production origin. Preflight is answered explicitly; an unknown origin gets no `Access-Control-Allow-Origin` header (never a wildcard).
- Security headers on the API and on Vercel (CSP, frame deny, nosniff, referrer, permissions).
- 5xx responses carry a generic message; logs keep details server-side.
- Secrets only in Render/Cloudflare secret stores; `.env.example` has names, not values.

## Data and honesty rules

- No transport records ship with the app. The dataset starts empty and every transport screen shows an empty state until verified records are added.
- Verified records carry `verified: true` and a real `lastVerifiedAt`; the validator rejects verified records without a date.
- Missing fares/times stay `null` and render "Information unavailable" or "Fare on request".
- Routes come only from `shared/routing-engine.js`; AI explains its JSON.
- No simulated drivers or positions. Live states require real backend records and device GPS.
- OpenStreetMap results are always marked "Not verified" and carry the ODbL attribution. They are cached and never edited to look verified.
- The signed-in user's phone number is stored in `profiles.phone` (one number, RLS-protected). It prefills ride booking, is copied to `rides.contact_phone` for the assigned rider, and is removed from local storage on sign-out. OTP codes and passwords are never stored.
- If the profile has no number, booking asks for one; the server also validates the number and falls back to the profile. A ride is never created without a contact number.

## Operating limits

| Service | Limit | Effect |
| --- | --- | --- |
| Render free | Sleeps when idle | First request slow; frontend uses cache. |
| Supabase free | Pauses, row/egress quotas | Sign-in and sync unavailable; local features stay. |
| Cloudflare free | CPU/request quotas | Live features degrade; UI shows unavailable. |
| Claude | Token quota and cost | Explanation fails with a clear message; route still works. |
| Map provider | Tiles not offline | Offline shows locally cached data, not map tiles. |

## Environment variables

Frontend (Vercel → Project → Settings → Environment Variables, Production):

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://uptnzusemlrgckjcsfia.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | the project's publishable/anon key |
| `VITE_API_BASE_URL` | `https://cholway.onrender.com/api/v1` |
| `VITE_LIVE_API_BASE_URL` | the Worker URL **after** it is deployed; leave empty until then |
| `VITE_APP_URL` | `https://cholway.vercel.app` |
| `VITE_MAP_STYLE_URL` | licensed MapLibre style URL |

Legacy names `VITE_TRANSIT_API_BASE` and `VITE_LIVE_API_BASE` are still read if the documented name is missing. A stale `VITE_LIVE_API_BASE` that points at the Render API is ignored, because the Worker has a different route set. A production build also falls back to the canonical API, app and **public** Supabase project values (publishable key only), so a missing dashboard variable cannot disable every request. These fallbacks contain no secret; RLS protects the data.

Render (server/.env or the Render dashboard):

| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `SUPABASE_URL` | `https://uptnzusemlrgckjcsfia.supabase.co` |
| `SUPABASE_ANON_KEY` | publishable/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role key (server only; required for Rider Mode) |
| `ALLOWED_ORIGIN` | `https://cholway.vercel.app` |
| `AI_PROVIDER` / `ANTHROPIC_API_KEY` / `AI_MODEL` | optional route explanation |

Worker (`cloudflare-worker/`):

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler deploy
```

Set `ALLOWED_ORIGIN` in `wrangler.toml` to `https://cholway.vercel.app,http://localhost:5173`. Never put the service-role key in a `VITE_*` variable.

## Required external steps

1. Supabase → SQL Editor → paste and run `supabase/schema.sql`. It is idempotent and now adds the ride contact number, the missing insert/update policies, the `cancel_ride` function, and fixes the ambiguous `created_at` in the vote-status trigger.
2. Supabase → Authentication → URL Configuration: Site URL `https://cholway.vercel.app`; add `https://cholway.vercel.app/**` (and `http://localhost:5173/**` for development) to Redirect URLs. Email confirmation is expected to stay enabled.
3. Render: add `SUPABASE_SERVICE_ROLE_KEY` and `ALLOWED_ORIGIN`, then redeploy. Until then passenger booking works with the user token, while Rider Mode reports that the service is not configured.
4. Vercel: set the frontend variables above and redeploy. The build must contain the API origin.
5. Deploy the Worker, then set `VITE_LIVE_API_BASE_URL` and redeploy Vercel.

## Launch checklist

1. Add verified transport records (2–3 real routes are enough for a pilot). Keep `source` and `lastVerifiedAt` accurate.
2. Configure and restrict the map provider; enable satellite only with a licence.
3. Run `npm run validate:transit`, `npm run check`, `npm run build`.
4. Deploy Supabase, Render, Worker and Vercel; set all environment variables.
5. Test on a 360 px screen and with large text; check contrast and 44 px targets.
6. Test airplane mode: Home → Search → Navigation → Route → Start.
7. Confirm RLS by trying to read another user's saved places and rides with the anon key — both must return nothing.
8. Review rider onboarding, identity checks, insurance, tracking consent and payment with a lawyer. BRTA rules apply.
9. Add monitoring/alerting for the API health endpoint and Worker.
10. Publish a privacy policy covering location, reports and photos.

## Known gaps (do not claim otherwise)

- No verified Bangladesh route/fare dataset ships with the repo.
- No licensed satellite/3D imagery is included.
- No real drivers, payment or dispatch operators exist yet.
- Ride matching is a request/accept flow; there is no automatic nearest-driver dispatch.
- Offline map **tiles** are not downloadable. Offline packages contain transit data only.
- 3D navigation shows step guidance without road geometry, because the dataset has none.
- Public Overpass instances can refuse a network or return an error. The app then shows cached stops or an honest empty state; it does not retry in a loop.
- Phone-number persistence needs the Supabase schema applied and a signed-in session. The schema in this repository has not been observed applied to the live project; run it before claiming phone or ride persistence works.

## Backup and recovery

- Supabase: use the dashboard backups or `pg_dump` on a schedule. RLS changes should be reviewed like code.
- Transport dataset: Git history is the source of truth. Validate before merging.
- Secrets: keep a recovery copy in a password manager, rotate on suspicion.

## Incident basics

- Revoke a leaked service-role key in Supabase, redeploy Render/Worker with the new key.
- If abusive traffic appears, lower `max` values in `server/src/index.js` rate limiter and redeploy.
- If the dataset is wrong, set `verified: false` on the affected routes immediately; the UI will label them "Estimated".
