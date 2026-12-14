# Database (Supabase / PostgreSQL)

Canonical file: [`supabase/schema.sql`](../supabase/schema.sql). It is idempotent — run it in the SQL editor, or with the Supabase CLI:

```bash
supabase link --project-ref <ref>
supabase db execute --file supabase/schema.sql
```

## Tables

| Table | Purpose | Key rules |
| --- | --- | --- |
| `profiles` | Display name, phone, avatar | One row per `auth.users` id; created by trigger. |
| `user_settings` | Language, voice, location sharing, emergency contact | One row per user. |
| `saved_places` | Home, office, other saved places | Partial unique index: one `home` and one `office` per user. |
| `community_reports` | Community reports | 11 report types, description 5–280 chars, optional photo URL, status enum check. |
| `report_votes` | One vote per user per report | Composite primary key `(report_id, user_id)`. |
| `rides` | Ride records | Status check, quoted fare, driver plate, timestamps. |
| `ride_events` | Audit trail of ride actions | Append-only in practice. |
| `rider_profiles` | Rider availability, vehicle, area, radius | Owner write. |
| `rider_locations` | Latest genuine GPS position | No public read policy. |

`community_reports_with_counts` is a view with vote totals, using `security_invoker` so RLS still applies.

## Indexes

- Reports: `created_at desc`, `(lat, lon)`, `user_id`, unique `(user_id, client_id)`.
- Votes: `report_id`.
- Rides: passenger, rider, status + created time.
- Saved places: unique home/office per user.
- Rider locations: `updated_at desc`.

Add more only with a query that needs them.

## Triggers

- `handle_new_user` — creates `profiles` and `user_settings` rows after a new auth user.
- `touch_updated_at` — keeps `updated_at` correct on profiles, saved places, reports, rides, rider profiles.
- `recalc_report_status` — deterministic status from vote counts: resolved, under review, highly confirmed, community confirmed, expired, pending. The same rules exist in `src/js/community.js`, so offline and online states agree.

## Row Level Security

| Table | Select | Insert | Update | Delete |
| --- | --- | --- | --- | --- |
| `profiles` | own | trigger only | own | cascade |
| `user_settings` | own | own | own | own |
| `saved_places` | own | own | own | own |
| `community_reports` | public | own (`user_id = auth.uid()`) | none (status via trigger) | own |
| `report_votes` | public | own | none | own |
| `rides` | passenger or rider | passenger | **no client policy** — API service role only | none |
| `ride_events` | ride participants | service role only | none | none |
| `rider_profiles` | own | own | own | own |
| `rider_locations` | **nobody** | own | own | cascade |

Precise driver coordinates are deliberately private. The Worker and API read them with the service role and expose only distance during an active ride.

## Storage

Bucket `report-photos` (public read). Upload path must start with the user's id (`<user_id>/<file>.jpg`), enforced by the storage policy. The API sets the public URL on the report.

## Operational notes

- Keep `SUPABASE_SERVICE_ROLE_KEY` on the server only. Rotate it if it ever appears in a client bundle or log.
- Enable email auth in Supabase → Authentication → Providers. The app uses email + password only; the signup confirmation link requires Site URL and Redirect URLs to match the deployed app origin. Disable phone auth.
- Free-tier projects can pause. The frontend keeps working from cache and shows honest offline states.
- Transport data is **not** stored in Postgres at this stage. It is versioned JSON served by the Render API (see [DATA_MODEL.md](DATA_MODEL.md)). If you later move it into Supabase, keep the same route/stop fields and point `server/src/index.js` at the new reader; the routing engine needs no change.
