# Data model

The transport dataset is versioned JSON: [`public/data/transit.json`](../public/data/transit.json), copied to `server/data/transit.json` for deployment. The routing engine consumes this shape directly. **No records are bundled** — the shipped file has empty arrays so the app shows honest empty states.

## Dataset shape

```json
{
  "version": "2026-12-14",
  "area": "Dhaka",
  "updatedAt": "2026-12-14",
  "stops": [],
  "places": [],
  "routes": [],
  "serviceAlerts": []
}
```

## Records

Each stop/place uses `id`, `name`, optional `nameEn` and `aliases`, `lat`, `lon`, and a `type` (`stop`, `area`, `hospital`, `market`, `landmark`, `office`, `road`, `place`).

A route uses:

| Field | Notes |
| --- | --- |
| `id`, `name`, `mode` | `mode` is one of `bus`, `minibus`, `leguna`, `cng`, `rickshaw`, `car`, `train`, `ferry`, `metro`. |
| `stops[]` | Ordered stop ids. |
| `distanceKm`, `minutes`, `fareBdt` | Numbers; use `null` when a fact is unknown. |
| `bidirectional` | Defaults to true; set false for one-way routes. |
| `verified` | `true` only with a real `lastVerifiedAt`. |
| `lastVerifiedAt`, `source` | Required for a verified record. |

`serviceAlerts[]` carries `id`, `type`, `title`, `severity` and an optional `routeId`.

## Honesty rules

- The validator (`npm run validate:transit`) accepts an empty dataset and rejects references to missing stops, duplicate ids, verified routes without a date, and invalid coordinates.
- The engine only returns journeys built from dataset records. No route is generated from scratch.
- Missing fares stay `null`; the UI renders "Fare on request" or "Information unavailable" instead of a number.
- Use `verified: false` for anything not checked in the field. The interface then labels the result "Estimated".

## Adding records

1. Edit `public/data/transit.json`.
2. Run `npm run validate:transit`.
3. Run `npm run smoke:engine` and `npm run build`.
4. Run `npm run sync:data` to copy the dataset to the server folder.
