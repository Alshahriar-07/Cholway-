# Deployment guide

Order: Supabase → Render → Cloudflare → Vercel → Claude → map provider → verification.

## 1. Supabase

1. Create a project and keep the URL, anon key and service-role key.
2. Run `supabase/schema.sql` in the SQL editor.
3. Authentication → Providers → Email: enable it. Keep email confirmation on; the app uses email + password only, so the confirmation/recovery links use the Site URL and redirect URLs (`https://cholway.vercel.app/**`). Phone auth stays disabled.
4. Storage: the schema creates the `report-photos` bucket and its policies.
5. Test: sign in with an email, then confirm `profiles` and `user_settings` have a row.

Browser gets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` only.

## 2. Render API

1. New → Blueprint, or a Web Service from this repo with **Root Directory** `server`.
2. Build `npm install --omit=dev`, start `npm start`, health check `/health`.
3. Add environment variables from [ENVIRONMENT.md](ENVIRONMENT.md): `NODE_ENV=production`, `ALLOWED_ORIGIN` (comma-separated), Supabase keys, optional `ANTHROPIC_API_KEY`, `AI_MODEL`.
4. Deploy. Check:
   ```bash
   curl https://<api>/health
   curl "https://<api>/api/v1/transit" | head -c 200
   curl -X POST https://<api>/api/v1/plan -H "Content-Type: application/json" \
     -d '{"from":{"lat":23.7389,"lon":90.3957},"to":{"lat":23.8069,"lon":90.3687}}'
   ```
5. When the dataset changes: edit `public/data/transit.json`, run `npm run validate:transit`, `npm run sync:data`, commit both files.

Free instances sleep. The frontend tolerates a sleeping API by using cached data.

## 3. Cloudflare Worker

```bash
cd cloudflare-worker
npm install
npx wrangler login
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler deploy
```

Set `ALLOWED_ORIGIN` in `wrangler.toml` to the deployed frontend origin (comma-separated), then redeploy. The `RIDE_ROOM` Durable Object and its `v1` migration are declared in the config.

Check:
```bash
curl https://<worker>/health
```
`configured: true` means the secrets are present.

Browser gets `VITE_LIVE_API_BASE_URL=https://<worker>`.

## 4. Vercel frontend

1. Import the repository. Framework Vite, build `npm run build`, output `dist` (`vercel.json` already sets this).
2. Add the `VITE_*` variables for the production environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL=https://cholway.onrender.com/api/v1`, `VITE_LIVE_API_BASE_URL` (after the Worker exists), `VITE_APP_URL=https://cholway.vercel.app`, `VITE_MAP_STYLE_URL`.
3. Deploy. `vercel.json` adds SPA rewrites, cache headers, CSP and security headers.
4. Set the same origin in Render `ALLOWED_ORIGIN` and Worker `ALLOWED_ORIGIN`.
5. Check the PWA: open DevTools → Application → Service Workers (active), clear the cache, load once online, then go offline and reload. The map shell and data must still work.

Alternative hosts: Cloudflare Pages or Render static site work with the same build. Do not serve `index.html` for `/assets/*` or `/data/*` (rewrites in `vercel.json` exclude them).

Set `VITE_APP_URL` to the public HTTPS origin. It fills the canonical link and makes the social preview image absolute (`/assets/social-preview.png`). Geolocation needs HTTPS: do not deploy over plain HTTP, and never test GPS through a LAN `http://` address.

## 5. Claude

1. Create an Anthropic API key.
2. Add `ANTHROPIC_API_KEY` and `AI_MODEL` to Render (never Vercel, never `VITE_*`).
3. Redeploy and call:
   ```bash
   curl -X POST https://<api>/api/v1/ai/explain-route \
     -H "Content-Type: application/json" \
     -d '{"journey":{"legs":[{"mode":"bus","routeName":"B","boardName":"Shahbagh","exitName":"Mirpur 10","fareBdt":55,"minutes":34}],"totalMinutes":34,"totalFare":55,"fareComplete":true,"transfers":0,"walkMeters":0}}'
   ```
Without a key the route screen shows a clear “AI configuration” state, never a fake answer.

## 6. Map provider

No map style ships by default. Choose a provider whose terms cover your traffic:

- Set `VITE_MAP_STYLE_URL` to the licensed vector style.
- Set `VITE_MAP_SATELLITE_STYLE_URL` only for a licensed satellite style. Otherwise the satellite button reports it is unavailable — this is intentional.
- Set `VITE_MAP_TERRAIN_URL` for 3D terrain; without it, 3D mode only tilts the map.
- Keep attribution (`VITE_MAP_ATTRIBUTION`) accurate.
- Do not scrape Google Maps imagery or download public tiles in bulk.

## 7. Post-deploy verification

- [ ] `/health` on Render returns 200 and reports the service booleans you configured. `dataset.routes` is `0` until verified transport records are added; that is expected.
- [ ] Preflight works: `curl -i -X OPTIONS https://cholway.onrender.com/api/v1/plan -H "Origin: https://cholway.vercel.app" -H "Access-Control-Request-Method: POST"` returns 204 with `Access-Control-Allow-Origin: https://cholway.vercel.app`.
- [ ] Sign-in works and `profiles` rows appear.
- [ ] A community report and two votes appear with the correct status.
- [ ] Ride booking returns a `requested` ride with `contact_phone`; Rider Mode additionally needs the service-role key.
- [ ] Rider online toggle returns `ok: true` from the worker.
- [ ] Offline reload serves the app shell and route planning still works.
- [ ] No secret appears in the browser bundle: search `dist/` for `service_role` and your key prefixes.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| "This service is not configured" | `VITE_API_BASE_URL` empty or wrong. |
| `503 AUTH_NOT_CONFIGURED` | Render lacks Supabase keys. |
| `403` from the worker | Origin not in `ALLOWED_ORIGIN`. |
| Satellite reports unavailable | `VITE_MAP_SATELLITE_STYLE_URL` empty. |
| CORS error in the console | Origin missing from `ALLOWED_ORIGIN` (Render) or worker config. |
| Empty map only | Style URL blocked/offline. The app shows a fallback and keeps local features. |
| "Location needs HTTPS" | The page is on plain HTTP. Use the HTTPS origin, or reset the site permission after a previous denial. |
