# CHOLWAY design.md (for the coding agent)

CHOLWAY is an offline-first map, local transport and ride app for Bangladesh (Android + Web). It answers: "How do I actually get from here to there, at what cost, without internet?"

## 1. How to use the design export

Folder: `Design UI-UX/` (PNG + HTML exports). Match files to the screens in section 6 by screen name.

- PNG is the visual reference. HTML gives structure, spacing and values.
- Do not ship the exported HTML or its design runtime (`support.js`, `.dc.html` logic). Rebuild with real components.
- If this file and the export disagree, the export wins for looks and this file wins for behaviour and rules. Tell the owner about the conflict.
- Talk to the owner in simple Bangla. Feature names may stay in English.
- Before coding, ask which platform comes first. An Android-only small MVP has been proposed, not approved.

## 2. Product rules (do not break)

1. Offline first: map, navigation, search, route calculation, saved places and the report queue work without internet. Ride booking, rider matching, live tracking and live traffic are online only.
2. Never invent routes, fares, times or verification dates. Unverified data is marked "Estimated". No demo records are bundled.
3. The routing engine is the only source of routes. AI only explains its results.
4. Vehicle position comes from real GPS only.
5. Four bottom tabs only: Home, Navigation, Ride, Profile. Everything else goes in the sidebar.
6. All UI text is Bangla except those tab names and product terms.

## 3. Tokens

| Token | Value | Use |
|---|---|---|
| ink | `#17181C` | text, selected segments |
| orange | `#F36523` | primary button, selection line |
| orange-text | `#B8460A` | active tab label and icon |
| amber | `#FBAE4A` | secondary accent, second route leg |
| link-brown | `#9C3D0C` | warnings and notes text |
| muted | `#565A63` | secondary text |
| line | `#DCDDE1` | 1px dividers |
| surface | `#FFFFFF` / `#F0F1F3` | page / input fill |
| location | `#1769E0` | current location, water alerts |
| danger | `#B3261E` | emergency |

- Font: Hind Siliguri (bundle it for offline use). Base 14/1.35. Secondary 13. Tab label 11. Page title 18. Place name 19. Route time and fare 20, bold.
- Radius: 8 (buttons, chips), 12 (inputs, search, floating controls), 14 (grouped panels, drawer), 18 (nav bar, navigation panels), 22 (bottom sheets).
- Touch target: at least 44x44, even when the visible shape is 30 to 36 high.
- Glass, only on search, nav bar, floating map controls, mode selector, sheets and overlays: white 82%, blur 20, saturate 170%, 1px white border, shadow `0 8px 24px rgba(23,24,28,.14)`. Solid white fallback on weak devices.
- 3D navigation is dark: `rgba(28,30,37,.86)`, white text.
- Motion: about 180ms. Respect reduced motion. Target 60 FPS.
- Style: flat, compact, divider-based lists. No decorative gradients or card-in-card.
- Icons: one outline set, 24 grid, 2px stroke.

## 4. Shared components

- **TopBar:** 56 high. Sidebar button (36px logo + chevron), then search field (40 high, radius 12, "কোথায় যাবেন?"). Make both hit areas 44.
- **NavBar:** floating, centred, 300x52, radius 18, 6 from the bottom safe area. Icon (21) + label. Active: orange-text, bold.
- **Primary button:** 42 high visually, radius 8, orange fill, ink bold text.
- **List row:** min 44 high, 16 side padding, optional 20px icon, value and chevron on the right.
- **Bottom sheet:** 8 side inset, above the nav bar, drag handle where expandable.
- **Map:** use MapLibre with OpenStreetMap data. The drawn map in the export is a placeholder; take only its hierarchy (main road amber with casing, minor roads white, water blue, parks green, labelled stops).

## 5. Route data shown to users

Each route: total time, total fare, ordered legs (mode, boarding place, exit place, fare, duration), walking distance, transfer count, reliability, last verified time. Show "তথ্য নেই" for anything missing. A transport record also has route ID, stops with coordinates, area, source and verification status.

## 6. Screens

| Screen | Content and behaviour |
|---|---|
| Home | Full map; সিম্পল / স্যাটেলাইট / 3D selector; compass, layers, my location; road alert; expandable sheet with current place, nearby shortcuts, saved places, রুট খুঁজুন |
| Sidebar | 272 wide drawer: কমিউনিটি, রিপোর্ট করুন, অফলাইন ম্যাপ, Rider Mode, ভাষা ও সেটিংস, ইমার্জেন্সি সাহায্য |
| Search | Places, roads, addresses, bus routes, stops; natural Bangla queries. States: results, loading, empty, error |
| Navigation | Origin and destination; transport filter; sort সস্তা / দ্রুত / কম হাঁটা / কম বদল; alert line; route list. Tapping a route expands its own legs and fares in place. Empty state per filter |
| Route detail | Legs, fare breakdown, verification note, start, report wrong data. Must show the selected route |
| 3D navigation | Turn instruction, speed, time and distance left, voice toggle, end |
| Ride | Alert strip, pickup, destination, বাইক / CNG / কার with estimate, book button. States: idle, searching (cancellable), offline (disabled) |
| Community | Feed with type, time, description, confirmation status; actions এখনো আছে / মিটে গেছে / ঠিক নয়; one vote per user |
| Report | Type (11), GPS location, short description, optional photo, submit; offline queue then sync |
| Profile | Name, বাসা / অফিস, recent places, ride history, downloads, rider dashboard, emergency contact, language, privacy |
| Rider Mode | Online toggle, earnings, area, radius, vehicle, incoming request (accept / decline) |
| Offline maps | Downloaded areas, progress, add by division, district, upazila or custom area; resumable |

Report types: দুর্ঘটনা, রাস্তা বন্ধ, যানজট, জলাবদ্ধতা, ভাঙা রাস্তা, নির্মাণ, নষ্ট গাড়ি, চেকপোস্ট, পরিবহন সমস্যা, অনিরাপদ এলাকা, অন্যান্য.

Report status: Pending, Community Confirmed, Highly Confirmed, Under Review, Resolved, Expired.

## 7. Known gaps in the export (fix in code)

- Only Home and Navigation got the latest polish. Apply the same rules to the other screens.
- Some targets are under 44 (search field, a few back buttons, strips and links).
- Placeholders with no real action: map tools and modes, search filters, several Profile rows, download buttons, photo upload, emergency button.
- Route detail and 3D navigation show fixed sample content whichever route was chosen.
- Loading, empty, error and offline states are incomplete outside Search, Navigation filters and Ride.
- Layouts are drawn at 390x844. Build fluid for 360, 375, 390, 412 and wider.

## 8. Build order

1. Tokens and shared components.
2. Home with a real offline map and GPS.
3. Search, Navigation, Route detail using clearly labelled sample data.
4. Offline download, saved places, report queue.
5. Profile, sidebar, community.
6. Ride and Rider Mode (needs backend; check current BRTA rules with a lawyer before launch).

## 9. Done means

- Core flow Home → Search → Navigation → Route → Start works in airplane mode.
- The selected route's details are what opens.
- No unlabelled sample data.
- Works at 360px width and with large system font.
- Text contrast at least 4.5:1; icon buttons have labels for screen readers.

## 10. Ask the owner, do not decide

Sidebar icon (logo + chevron is provisional), final sidebar items, first 2 to 3 real routes, platform order, data sources.
