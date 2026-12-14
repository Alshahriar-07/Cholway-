# Roadmap and status

## Delivered

- Responsive app shell with the four tabs (Home, Navigation, Ride, Profile) and all thirteen screens.
- MapLibre map with mode switch, compass, layers, real GPS, stop and incident markers.
- Bangla/English search over stops, places and aliases, with recent searches.
- Deterministic routing engine shared by browser and API, four sort criteria, per-route details.
- Step navigation with voice toggle and real GPS speed.
- IndexedDB offline storage: saved places, recents, transit cache, report queue, votes, downloads, settings.
- Service worker shell and data caching; verified offline flow.
- Community feed, reports, votes, offline queue and photo upload path.
- Ride request flow through the API, rider presence and tracking through the Worker (credentials required).
- Supabase schema with RLS, triggers, indexes and a photo bucket.
- Render API with validation, rate limits, rides, rider mode and Claude explanation.
- Vercel, Render, Cloudflare and environment documentation.

## Next: verified pilot data

1. Choose the pilot district and 2–3 routes.
2. Collect coordinates, fare evidence, operating hours and source; field-verify each record.
3. Set `verified: true` and `lastVerifiedAt`; run the validator and deploy.
4. Add route geometry (shape points) if available; then remaining time/distance can be calculated.

## Next: offline map tiles

- Choose a licensed offline map package (vector tiles with redistribution rights).
- Implement region download, resume, storage estimate and delete for tiles.
- Keep the current data packages until tile licensing is settled.

## Next: live rides

- Rider onboarding, identity verification, insurance and legal review.
- Nearest-driver dispatch instead of open request/accept.
- Payment integration, receipts and dispute handling.
- Realtime push instead of polling, plus location expiry and emergency support.

## Next: platform

- Android packaging (Capacitor/WebView) after the web flows are stable.
- Background location permission design for rider mode.
- English UI if the audience needs it.

## Gates that stay true

- No unlabelled sample data.
- No invented fare, time, route, driver or position.
- The engine is the only route source.
- Works at 360 px and with large system text.
- Offline core flow tested before every release.
