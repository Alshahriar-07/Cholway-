# CHOLWAY — PROJECT CONTEXT
Version: 1.0  
Prepared: 14 December 2026  
Purpose: Give a coding agent the complete product and technical context before it starts implementation.

---

## 1. What is CHOLWAY?

CHOLWAY is an offline-first map, local public-transport navigation, community road-information and ride platform for Bangladesh.

The central product question is:

> “How do I actually get from here to there, at what cost, without internet?”

CHOLWAY is intended for Web and Android. The current development instruction is to build in three sequential phases:

1. Frontend
2. Backend
3. Production + server-side deployment

Do not assume the coding agent has any previous conversation context. This document is the starting context.

## 2. Project files and source-of-truth order

The owner has supplied:

- `design.md` — product behaviour, constraints, design tokens, screen inventory and acceptance criteria.
- `CHOLWAY — নতুন ডিজাইন - Page 1(1).html` — exported UI design reference (large HTML export).
- `CHOLWAY-project.zip` — starter project/scaffold created for implementation.

The coding agent must inspect the actual files present in its workspace before coding.

### How to use the sources

- `design.md` is authoritative for product behaviour and rules.
- The supplied design export is the visual reference for appearance, spacing and layout.
- Existing starter code is a foundation to inspect and improve, not proof that features are complete.
- If visual references conflict with behaviour rules, follow the design export for appearance and `design.md` for behaviour. Tell the owner about important conflicts.
- Do not ship the exported HTML or its design runtime (`support.js`, `.dc.html` logic) as the real app. Rebuild the interface as maintainable application components.
- Do not assume missing assets, credentials, transport records or provider access exist. Inspect and report what is actually present.

## 3. Product principles — non-negotiable

1. **Offline first:** map experience, search, navigation, route calculation, saved places and report queue should work offline to the extent supported by locally cached data.
2. **Online-only features:** ride booking, rider matching, live tracking and live traffic require internet.
3. **No fabricated facts:** never invent routes, fares, journey times, operating hours, verification dates, drivers or vehicle locations.
4. **Data labels:** unverified information must be marked `আনুমানিক`; demo/sample information must be marked `নমুনা`.
5. **Unknown values:** show `তথ্য নেই` when information is unavailable.
6. **Routing truth:** the deterministic routing engine is the only source of calculated routes. AI may explain engine results but must not create or alter route truth.
7. **Real GPS only:** vehicle/rider positions must come from actual device GPS updates. Never animate fake vehicles as if they were live.
8. **Four bottom tabs only:** `Home`, `Navigation`, `Ride`, `Profile`. Other destinations belong in the sidebar or contextual navigation.
9. **Language:** UI text is Bangla except the four tab labels and established product/technical terms.
10. **Accessibility:** minimum 44×44 px interaction targets, readable contrast, screen-reader labels and reduced-motion support.

## 4. Target platforms and delivery order

- First deliver a complete responsive web application.
- Keep the architecture suitable for a later Android APK (PWA-friendly, offline-capable, API-driven, mobile-first).
- Do not silently change the platform order.
- The app should work on narrow mobile screens and wider desktop layouts.
- Target responsive widths include 360, 375, 390, 412 px and wider.
- Large system font settings must not break the layout.

## 5. Design system

### Colour tokens

| Token | Value | Intended use |
|---|---|---|
| ink | `#17181C` | Main text, selected segments |
| orange | `#F36523` | Primary button, selection line |
| orange-text | `#B8460A` | Active tab label and icon |
| amber | `#FBAE4A` | Secondary accent, second route leg |
| link-brown | `#9C3D0C` | Warnings and note text |
| muted | `#565A63` | Secondary text |
| line | `#DCDDE1` | 1px dividers |
| surface | `#FFFFFF` / `#F0F1F3` | Page / input fill |
| location | `#1769E0` | Current location, water alerts |
| danger | `#B3261E` | Emergency |

### Typography and geometry

- Font: Hind Siliguri. Bundle the font locally so Bangla text remains available offline.
- Base text: 14px / line-height 1.35.
- Secondary text: 13px.
- Tab label: 11px.
- Page title: 18px.
- Place name: 19px.
- Route time and fare: 20px, bold.
- Radius: 8px buttons/chips; 12px inputs/search/floating controls; 14px grouped panels/drawer; 18px navigation bar/navigation panels; 22px bottom sheets.
- Touch target: at least 44×44px even if the visible control is smaller.
- Motion: around 180ms; respect `prefers-reduced-motion`; target smooth 60 FPS where device permits.

### Glass and visual style

Use glass only on:
- Search
- Bottom navigation
- Floating map controls
- Mode selector
- Sheets and overlays

Glass specification:
- White at 82% opacity
- 20px blur
- 170% saturation
- 1px white border
- Shadow: `0 8px 24px rgba(23,24,28,.14)`
- Provide a solid white fallback on weak devices.

3D navigation panel:
- `rgba(28,30,37,.86)`
- White text

Overall style:
- Flat, compact, restrained.
- Divider-based lists.
- No decorative gradients.
- No unnecessary card-in-card layouts.
- One outline icon family, 24px grid, 2px stroke.

## 6. Shared UI components

- **TopBar:** 56px high. Sidebar button (36px logo + chevron) and search field (40px high, 12px radius, placeholder `কোথায় যাবেন?`). Both hit areas must be at least 44px.
- **NavBar:** floating, centred, approximately 300×52px, 18px radius, 6px above bottom safe area. Icon approximately 21px plus label. Active state uses orange-text and bold weight.
- **Primary button:** visually approximately 42px high, 8px radius, orange fill, bold ink text.
- **List row:** minimum 44px high, 16px horizontal padding, optional 20px icon, value and chevron aligned right.
- **Bottom sheet:** 8px side inset, positioned above bottom navigation; drag handle when expandable.
- **Map:** MapLibre with an appropriate OpenStreetMap-compatible source. The map drawn in the export is a visual placeholder, not real map data. Visual hierarchy: main road amber with casing, minor roads white, water blue, parks green, labelled stops.

## 7. Complete screen inventory and expected behaviour

### Home
- Full interactive map.
- Map style selector: `সিম্পল`, `স্যাটেলাইট`, `3D`.
- Compass, layers and current-location controls.
- Road alert strip.
- Expandable bottom sheet with current place, nearby shortcuts, saved places and `রুট খুঁজুন`.
- Satellite/3D options must only work when a suitable licensed provider is configured. Never show fake imagery.

### Sidebar
- Approximately 272px wide drawer.
- Destinations include Community, Report, Offline Maps, Rider Mode, Language & Settings and Emergency Help.
- Sidebar icon/logo is provisional; confirm with owner before finalising if the actual design does not settle it.

### Search
- Search places, roads, addresses, bus routes and stops.
- Support natural Bangla queries and English queries.
- Include loading, results, empty and error states.
- Filters must be functional, not decorative.

### Navigation
- Origin and destination.
- Transport filters.
- Sort by cheapest (`সস্তা`), fastest (`দ্রুত`), least walking (`কম হাঁটা`) and fewest changes (`কম বদল`).
- Show relevant road alerts.
- Route list.
- Selecting a route expands that route's own legs and fares in place.
- Provide a meaningful empty state for each filter.

### Route details
Each selected route must display its own:
- Total duration
- Total fare
- Ordered transport legs
- Mode
- Boarding place
- Exit place
- Individual fare
- Leg duration
- Walking distance
- Transfer count
- Reliability, if known
- Last verified time, if known
- Verification note
- Start navigation action
- Report incorrect data action

Do not show a fixed sample route regardless of the selected route.

### 3D navigation
- Turn instruction
- Speed, only when available from device/location data
- Time and distance remaining, only when calculated/available
- Voice toggle
- End navigation
- Dark translucent panel and white text
- Do not fabricate speed or navigation instructions.

### Ride
- Alert strip
- Pickup and destination
- Bike / CNG / Car options
- Fare estimate only when backed by a real pricing source or explicitly labelled estimate
- Booking action
- Idle, searching (cancellable), and offline (disabled) states
- Driver details and tracking only after a real ride has been matched.

### Community
- Feed with report type, time, description and confirmation status.
- Actions: `এখনো আছে`, `মিটে গেছে`, `ঠিক নয়`.
- One vote per authenticated user per report.
- Show nearby incidents on map where appropriate.

### Report
- Eleven report types:
  1. দুর্ঘটনা
  2. রাস্তা বন্ধ
  3. যানজট
  4. জলাবদ্ধতা
  5. ভাঙা রাস্তা
  6. নির্মাণ
  7. নষ্ট গাড়ি
  8. চেকপোস্ট
  9. পরিবহন সমস্যা
  10. অনিরাপদ এলাকা
  11. অন্যান্য
- GPS location.
- Short description.
- Optional photo.
- Submit online or queue offline, then sync.
- Report statuses: Pending, Community Confirmed, Highly Confirmed, Under Review, Resolved, Expired.

### Profile
- Name and profile details.
- Home and Office saved places.
- Recent places.
- Ride history.
- Downloads.
- Rider dashboard.
- Emergency contact.
- Language and privacy settings.

### Rider Mode
- Online/offline toggle.
- Earnings (only actual recorded data).
- Area and service radius.
- Vehicle.
- Incoming ride request with accept/decline.
- Availability and requests require backend connectivity.

### Offline Maps
- Downloaded areas and progress.
- Add area by division, district, upazila or custom area.
- Resumable downloads.
- Display storage usage and download errors.
- Do not claim offline map downloads work until a lawful provider/data package and actual storage implementation are integrated.

## 8. Routing and transport data model

Each route should be able to represent:
- Route ID
- Transport name/type
- Route name
- Start and destination
- Ordered stops
- Stop coordinates
- Geographic area
- Source
- Verification status
- Last verified timestamp
- Fare data (possibly missing)
- Duration data (possibly missing)
- Operating details (possibly missing)

Each calculated journey should include:
- Total time
- Total fare
- Ordered legs
- Mode per leg
- Boarding and exit locations
- Fare and duration per leg
- Walking distance
- Transfer count
- Reliability, if known
- Last verified timestamp, if known

Use a deterministic graph-based routing engine over available transport/stop data. Missing data must remain missing. Do not use an LLM to invent graph edges, route connections, fares or timings.

## 9. Backend and service architecture target

The owner’s intended stack is:

### Supabase
Use for:
- Authentication
- User accounts and profiles
- User list
- Saved-place synchronization
- Community posts and confirmations
- Reports
- Ride records
- Rider profiles
- User preferences

Requirements:
- Supabase Auth.
- PostgreSQL schema, indexes and foreign keys.
- Row Level Security (RLS).
- Correct ownership and authorization rules.
- Never expose the service-role key in browser code.

### Render
Host the main backend REST API.

Expected API domains:
- User/profile integration
- Transport JSON
- Routes and stops
- Fare information
- Community
- Reports
- Ride requests
- Rider availability
- Ride status
- Health/status

Transport data should be structured JSON and independently cacheable by the frontend. If Render is unavailable, cached transport data should remain usable.

### Cloudflare Workers
Use for lightweight real-time services:
- Rider online/offline presence
- Real GPS location updates
- Active ride tracking
- Real-time subscriptions
- Ride status updates

Use Durable Objects or another suitable Cloudflare-supported mechanism if persistent coordination is required. Validate authentication and permissions. Never accept client-supplied coordinates as verified live position without validating the authenticated session and update flow.

### AI provider
The owner mentioned Claude as a possible provider, but provider choice/credentials are not confirmed. Keep provider configuration server-side and replaceable.

AI may:
- Explain a route already calculated by the routing engine in natural Bangla.
- Explain transfers and available transport records.
- Summarise application data.

AI must not:
- Calculate or invent authoritative routes.
- Invent fares, times, service availability or live vehicle locations.
- Replace the routing engine.

### Map and imagery providers
- Default map approach: MapLibre with an appropriate OpenStreetMap-compatible source.
- Satellite and 3D imagery require a separately selected, licensed provider and valid configuration.
- Do not scrape Google map tiles or use Google imagery outside its permitted API/SDK and licensing terms.
- Do not assume free/public map tile services permit bulk offline downloads.
- Keep provider keys out of source control and browser bundles unless a provider explicitly requires a public client key with domain restrictions.

## 10. Offline and synchronization behaviour

Use IndexedDB for structured local application data.

Offline-capable areas:
- Saved places
- Recent searches
- Cached transport JSON
- Cached route/stop data
- Previously available route calculations
- Report queue
- Offline map metadata and downloaded packages where provider terms permit

Online-only areas:
- Ride booking
- Rider matching
- Live tracking
- Live traffic
- Real-time presence

Synchronization expectations:
1. User creates a report offline.
2. App stores it locally with a stable client-generated identifier and pending status.
3. When connectivity returns, app submits it to the backend.
4. Backend prevents duplicate submission and records ownership.
5. App updates local sync state.
6. Cached public data refreshes without destroying locally saved user data.

Handle retries, duplicate requests, expired sessions and partial failures safely.

## 11. Known gaps in the supplied design export

The original design specification identifies these gaps to fix during implementation:

- Only Home and Navigation received the latest polish; apply consistent quality to all screens.
- Some hit targets are smaller than 44px.
- Some map tools/modes, search filters, Profile rows, download buttons, photo upload and emergency actions are placeholders.
- Route detail and 3D navigation currently show fixed sample content regardless of selected route.
- Loading, empty, error and offline states are incomplete outside Search, Navigation filters and Ride.
- Reference layouts are drawn at 390×844; make them responsive.

Do not preserve these gaps merely because they exist in the export.

## 12. Three-phase execution contract

The coding agent must follow exactly these three high-level phases. The owner does not want unnecessary intermediate testing, test exercises or repeated progress reports.

### Phase 1 — Frontend
- Inspect supplied project and design sources.
- Implement the full responsive frontend and all screen flows.
- Use real local interactions and real local persistence where applicable.
- Clearly label unavailable integrations and sample data.
- Do not leave important controls as dead buttons.
- Complete the frontend before starting backend work.

### Phase 2 — Backend
- Implement Supabase schema/auth/RLS integration.
- Implement Render REST API and transport JSON model.
- Implement deterministic route engine.
- Implement Cloudflare real-time services for genuine rider/ride data.
- Integrate server-side AI route explanation only.
- Connect frontend and backend.
- Preserve offline-first behaviour.

### Phase 3 — Production + server-side
- Prepare Vercel frontend deployment.
- Prepare Render production deployment.
- Prepare Supabase production schema/configuration.
- Prepare Cloudflare Worker deployment.
- Add production environment templates, security configuration, logging, rate limiting, validation, CORS and error handling.
- Write deployment and environment documentation.
- Perform essential final build/integration checks once the implementation is complete and fix issues found.

Do not create a new phase structure. Do not stop after writing a plan. Start implementing after inspecting the workspace.

## 13. Work style and communication

- Communicate with the owner in simple Bangla.
- Keep progress updates brief and meaningful.
- Do not ask for permission for every routine implementation decision.
- If a decision materially changes product scope, costs, licensing, user privacy or provider choice, ask the owner instead of silently deciding.
- If credentials are unavailable, complete the integration code and provide exact environment variable names and setup steps. Do not claim the service is connected.
- Do not invent secrets, live data or provider access.
- Do not spend time creating unnecessary tests or test reports between phases. Do only essential final build/integration checks.
- Never claim a feature is complete when it is only a visual placeholder.

## 14. Owner decisions that are still open

The source design explicitly leaves these items for the owner:
- Final sidebar icon/logo treatment (logo + chevron is provisional).
- Final sidebar item list.
- First 2–3 real transport routes to seed with verified data.
- Platform order (the current instruction now says Web frontend first, then backend, then production/server-side).
- Final map, satellite and 3D data providers.

Additional implementation details that must not be guessed:
- Supabase project URL and keys.
- Render service URL and deployment credentials.
- Cloudflare account, Worker names and secrets.
- AI provider and API key.
- Licensed satellite/3D imagery provider.
- Verified Bangladesh route/fare dataset.

When blocked by one of these, build a provider/configuration interface and continue with the rest of the application. Clearly document the exact owner input needed.

## 15. Definition of done

The product is not considered complete until:

- Core flow Home → Search → Navigation → Route Details → Start works in airplane mode using locally available data.
- The selected route’s actual details are shown.
- No sample data is shown without the `নমুনা` label.
- Missing values show `তথ্য নেই`.
- Unverified values are marked `আনুমানিক`.
- The application works at 360px width and with large system font.
- Text contrast is at least 4.5:1.
- Icon buttons have accessible labels.
- Offline report queue survives reload and synchronizes when online.
- Ride and live rider features use real backend state and real GPS, never fake data.
- Production configuration and deployment instructions are present.
- No important feature is merely a dead visual control.

---

## Immediate instruction to the coding agent

You have no prior conversation context. Treat this file and the actual supplied project files as your complete starting context.

First inspect the workspace, identify the existing source files and assets, and understand the starter project. Then begin **Phase 1 — Frontend** immediately. Do not respond with another plan instead of coding.
