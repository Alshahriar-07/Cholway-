# Production readiness

## Security implemented

- Supabase Auth (email one-time code or password) with PKCE, persisted session and auto refresh.
- Row Level Security on every table; ownership checks in policies.
- Rides and rider presence are written through the API/Worker with the service role. Clients have **no** update policy for rides, so a passenger cannot set `completed` or assign a rider.
- Rider attempts to accept are atomic (`status in (requested, searching)` in the update filter) and self-acceptance returns `403`.
- Rider coordinates have no public select policy; the API/Worker expose distance only.
- Request validation for coordinates, enums, description length, ride ids and journey size.
- Rate limits: 150/min general, 40/min planning, 20/min community writes and AI, 10/min ride creation, 60/min votes; the Worker limits per user and path.
- Request body limit 128 kB; JSON only; unknown bodies rejected.
- CORS allow-list from `ALLOWED_ORIGIN`; strict in production.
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
- The signed-in user's phone number is stored in `profiles.phone` (one number, RLS-protected). It prefills ride booking, can be updated from Profile, and is removed from local storage on sign-out. OTP codes and passwords are never stored.

## Operating limits

| Service | Limit | Effect |
| --- | --- | --- |
| Render free | Sleeps when idle | First request slow; frontend uses cache. |
| Supabase free | Pauses, row/egress quotas | Sign-in and sync unavailable; local features stay. |
| Cloudflare free | CPU/request quotas | Live features degrade; UI shows unavailable. |
| Claude | Token quota and cost | Explanation fails with a clear message; route still works. |
| Map provider | Tiles not offline | Offline shows locally cached data, not map tiles. |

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
- Phone-number persistence needs the Supabase schema applied and a signed-in session. It has not been tested against a live Supabase project.

## Backup and recovery

- Supabase: use the dashboard backups or `pg_dump` on a schedule. RLS changes should be reviewed like code.
- Transport dataset: Git history is the source of truth. Validate before merging.
- Secrets: keep a recovery copy in a password manager, rotate on suspicion.

## Incident basics

- Revoke a leaked service-role key in Supabase, redeploy Render/Worker with the new key.
- If abusive traffic appears, lower `max` values in `server/src/index.js` rate limiter and redeploy.
- If the dataset is wrong, set `verified: false` on the affected routes immediately; the UI will label them "Estimated".
