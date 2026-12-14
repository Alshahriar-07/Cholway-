-- CHOLWAY production schema. Run once in the Supabase SQL editor,
-- or apply with the Supabase CLI. Safe to re-run (idempotent).
create extension if not exists pgcrypto;

-- ---------- shared helpers ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  phone text,
  rider_role boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
for each row execute function public.touch_updated_at();

-- ---------- user settings / saved places ----------
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  language text not null default 'bn' check (language in ('bn', 'en')),
  voice_guidance boolean not null default true,
  share_location boolean not null default false,
  emergency_name text,
  emergency_phone text,
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'other' check (label in ('home', 'office', 'other')),
  name text not null check (char_length(name) between 1 and 120),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists saved_places_home_office_unique
  on public.saved_places (user_id, label) where label in ('home', 'office');
create index if not exists saved_places_user_idx on public.saved_places (user_id);

drop trigger if exists saved_places_touch on public.saved_places;
create trigger saved_places_touch before update on public.saved_places
for each row execute function public.touch_updated_at();

-- ---------- community ----------
create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  client_id text,
  user_id uuid references auth.users(id) on delete set null,
  report_type text not null check (report_type in (
    'accident','road_closed','traffic','waterlogging','damaged_road','construction',
    'broken_vehicle','checkpoint','transport_issue','unsafe_area','other')),
  description text not null check (char_length(description) between 5 and 280),
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  photo_url text,
  status text not null default 'pending' check (status in (
    'pending','community_confirmed','highly_confirmed','under_review','resolved','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists community_reports_client_unique
  on public.community_reports (user_id, client_id) where client_id is not null;
create index if not exists community_reports_created_idx on public.community_reports (created_at desc);
create index if not exists community_reports_geo_idx on public.community_reports (lat, lon);
create index if not exists community_reports_user_idx on public.community_reports (user_id);

drop trigger if exists community_reports_touch on public.community_reports;
create trigger community_reports_touch before update on public.community_reports
for each row execute function public.touch_updated_at();

create table if not exists public.report_votes (
  report_id uuid not null references public.community_reports(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  vote text not null check (vote in ('still_here','resolved','incorrect')),
  created_at timestamptz not null default now(),
  primary key (report_id, user_id)
);
create index if not exists report_votes_report_idx on public.report_votes (report_id);

-- Deterministic status from votes (mirrors src/js/community.js).
create or replace function public.recalc_report_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  target uuid := coalesce(new.report_id, old.report_id);
  still_count int;
  resolved_count int;
  incorrect_count int;
  age interval;
begin
  select
    count(*) filter (where vote = 'still_here'),
    count(*) filter (where vote = 'resolved'),
    count(*) filter (where vote = 'incorrect'),
    now() - r.created_at
  into still_count, resolved_count, incorrect_count, age
  from public.report_votes v
  join public.community_reports r on r.id = v.report_id
  where v.report_id = target;

  update public.community_reports set
    status = case
      when resolved_count > still_count and resolved_count >= 2 then 'resolved'
      when incorrect_count >= 3 and still_count = 0 then 'under_review'
      when still_count >= 8 then 'highly_confirmed'
      when still_count >= 3 then 'community_confirmed'
      when age > interval '48 hours' and still_count < 2 then 'expired'
      else 'pending'
    end,
    updated_at = now()
  where id = target;
  return null;
end $$;

drop trigger if exists report_votes_recalc on public.report_votes;
create trigger report_votes_recalc after insert or update or delete on public.report_votes
for each row execute function public.recalc_report_status();

create or replace view public.community_reports_with_counts
with (security_invoker = true) as
select
  r.id, r.user_id, r.report_type, r.description, r.lat, r.lon, r.photo_url,
  r.status, r.created_at, r.updated_at,
  count(v.*) filter (where v.vote = 'still_here') as still_here,
  count(v.*) filter (where v.vote = 'resolved') as resolved,
  count(v.*) filter (where v.vote = 'incorrect') as incorrect
from public.community_reports r
left join public.report_votes v on v.report_id = r.id
group by r.id;

grant select on public.community_reports_with_counts to anon, authenticated;

-- ---------- rides ----------
create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references auth.users(id) on delete cascade,
  rider_id uuid references auth.users(id) on delete set null,
  vehicle text not null check (vehicle in ('motorcycle','cng','car')),
  pickup_name text,
  pickup_lat double precision check (pickup_lat between -90 and 90),
  pickup_lon double precision check (pickup_lon between -180 and 180),
  destination_name text,
  destination_lat double precision check (destination_lat between -90 and 90),
  destination_lon double precision check (destination_lon between -180 and 180),
  quoted_fare_low numeric(10,2),
  quoted_fare_high numeric(10,2),
  quote_sample boolean not null default true,
  contact_phone text,
  fare_bdt numeric(10,2),
  distance_m integer,
  vehicle_plate text,
  status text not null default 'requested' check (status in (
    'requested','searching','accepted','arriving','in_progress','completed','cancelled','expired','no_driver')),
  cancel_reason text,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists rides_passenger_idx on public.rides (passenger_id, created_at desc);
create index if not exists rides_rider_idx on public.rides (rider_id, created_at desc);
create index if not exists rides_status_idx on public.rides (status, created_at desc);

-- Existing projects created before the contact number was added.
alter table public.rides add column if not exists contact_phone text;
do $$
begin
  alter table public.rides add constraint rides_contact_phone_format
    check (contact_phone is null or contact_phone ~ '^\+8801[3-9][0-9]{8}$');
exception
  when duplicate_object then null;
end $$;

drop trigger if exists rides_touch on public.rides;
create trigger rides_touch before update on public.rides
for each row execute function public.touch_updated_at();

create table if not exists public.ride_events (
  id bigserial primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ride_events_ride_idx on public.ride_events (ride_id, created_at);

create table if not exists public.rider_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  available boolean not null default false,
  vehicle text not null default 'motorcycle' check (vehicle in ('motorcycle','cng','car')),
  area text,
  radius_km int not null default 10 check (radius_km between 1 and 60),
  online_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists rider_profiles_touch on public.rider_profiles;
create trigger rider_profiles_touch before update on public.rider_profiles
for each row execute function public.touch_updated_at();

-- Precise driver coordinates: written by the Worker with the service role only.
create table if not exists public.rider_locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  heading double precision,
  updated_at timestamptz not null default now()
);
create index if not exists rider_locations_updated_idx on public.rider_locations (updated_at desc);

-- ---------- new user bootstrap ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  insert into public.user_settings (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.saved_places enable row level security;
alter table public.community_reports enable row level security;
alter table public.report_votes enable row level security;
alter table public.rides enable row level security;
alter table public.ride_events enable row level security;
alter table public.rider_profiles enable row level security;
alter table public.rider_locations enable row level security;

drop policy if exists "profiles read own" on public.profiles;
create policy "profiles read own" on public.profiles for select using (auth.uid() = id);
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
-- The signup trigger normally creates the row. This policy also lets a signed-in
-- user create their own profile if the trigger was not installed.
drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles for insert with check (auth.uid() = id);

drop policy if exists "settings owner" on public.user_settings;
create policy "settings owner" on public.user_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "saved places owner" on public.saved_places;
create policy "saved places owner" on public.saved_places for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "reports public read" on public.community_reports;
create policy "reports public read" on public.community_reports for select using (true);
drop policy if exists "reports owner insert" on public.community_reports;
create policy "reports owner insert" on public.community_reports for insert with check (auth.uid() = user_id);
drop policy if exists "reports owner delete" on public.community_reports;
create policy "reports owner delete" on public.community_reports for delete using (auth.uid() = user_id);

drop policy if exists "votes public read" on public.report_votes;
create policy "votes public read" on public.report_votes for select using (true);
drop policy if exists "votes owner insert" on public.report_votes;
create policy "votes owner insert" on public.report_votes for insert with check (auth.uid() = user_id);
drop policy if exists "votes owner update" on public.report_votes;
create policy "votes owner update" on public.report_votes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "votes owner delete" on public.report_votes;
create policy "votes owner delete" on public.report_votes for delete using (auth.uid() = user_id);
-- Voting requires an existing, visible report; the composite primary key
-- enforces one vote per user per report.

drop policy if exists "rides owner read" on public.rides;
create policy "rides owner read" on public.rides for select using (auth.uid() = passenger_id or auth.uid() = rider_id);
drop policy if exists "rides passenger insert" on public.rides;
create policy "rides passenger insert" on public.rides for insert with check (auth.uid() = passenger_id);
-- Ride status transitions are written by the API with the service role.
-- Clients never update rides directly.

drop policy if exists "ride events participant read" on public.ride_events;
create policy "ride events participant read" on public.ride_events for select using (
  exists (select 1 from public.rides r where r.id = ride_events.ride_id and (r.passenger_id = auth.uid() or r.rider_id = auth.uid()))
);
drop policy if exists "ride events participant insert" on public.ride_events;
create policy "ride events participant insert" on public.ride_events for insert with check (
  actor_id = auth.uid()
  and exists (select 1 from public.rides r where r.id = ride_events.ride_id and (r.passenger_id = auth.uid() or r.rider_id = auth.uid()))
);

-- A passenger may cancel only their own open ride. RLS still gives clients no
-- general update policy, so this function is the only client-writable path.
create or replace function public.cancel_ride(p_ride_id uuid, p_reason text default 'passenger_cancelled')
returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  updated public.rides;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  update public.rides
     set status = 'cancelled',
         cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(p_reason, ''), 'passenger_cancelled'), 120)
   where id = p_ride_id
     and passenger_id = auth.uid()
     and status not in ('completed', 'cancelled')
  returning * into updated;
  if updated.id is null then
    raise exception 'RIDE_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;
  return updated;
end $$;

revoke all on function public.cancel_ride(uuid, text) from public, anon;
grant execute on function public.cancel_ride(uuid, text) to authenticated;

drop policy if exists "rider profile owner" on public.rider_profiles;
create policy "rider profile owner" on public.rider_profiles for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "rider location owner write" on public.rider_locations;
create policy "rider location owner write" on public.rider_locations for insert with check (auth.uid() = user_id);
drop policy if exists "rider location owner update" on public.rider_locations;
create policy "rider location owner update" on public.rider_locations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- No select policy: precise rider coordinates are private. The Worker and API
-- read them with the service role and only share distance during an active ride.

-- ---------- report photo storage ----------
insert into storage.buckets (id, name, public)
values ('report-photos', 'report-photos', true)
on conflict (id) do nothing;

drop policy if exists "report photos public read" on storage.objects;
create policy "report photos public read" on storage.objects
for select using (bucket_id = 'report-photos');

drop policy if exists "report photos owner upload" on storage.objects;
create policy "report photos owner upload" on storage.objects
for insert to authenticated with check (
  bucket_id = 'report-photos' and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "report photos owner delete" on storage.objects;
create policy "report photos owner delete" on storage.objects
for delete to authenticated using (
  bucket_id = 'report-photos' and (storage.foldername(name))[1] = auth.uid()::text
);
