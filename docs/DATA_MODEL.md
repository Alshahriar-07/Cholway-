# Transport data model

The dataset is versioned JSON: [`public/data/transit.json`](../public/data/transit.json) (copied to `server/data/transit.json` for deployment). The routing engine consumes this shape directly; no code change is needed when you replace sample records with verified ones.

## Dataset

```json
{
  "version": "sample-2026-12-14",
  "dataset": "sample",
  "area": "নমুনা এলাকা — ঢাকা",
  "updatedAt": null,
  "stops": [
    { "id": "s1", "name": "শাহবাগ", "nameEn": "Shahbagh", "aliases": ["shahbag"], "lat": 23.7389, "lon": 90.3957 }
  ],
  "places": [
    { "id": "p1", "name": "ঢাকা মেডিকেল কলেজ হাসপাতাল", "nameEn": "Dhaka Medical College Hospital", "type": "hospital", "lat": 23.7261, "lon": 90.3975 }
  ],
  "routes": [
    {
      "id": "demo-r2",
      "name": "নমুনা বাস B",
      "mode": "bus",
      "area": "নমুনা এলাকা",
      "stops": ["s7", "s5", "s6", "s2", "s1", "s3", "s17"],
      "fareBdt": 55,
      "durationMin": 70,
      "operating": null,
      "source": "CHOLWAY sample dataset",
      "verified": false,
      "sample": true,
      "lastVerifiedAt": null,
      "bidirectional": true
    }
  ],
  "serviceAlerts": [
    { "id": "a1", "type": "waterlogging", "title": "জলাবদ্ধতা ৮০০ মি.", "sample": true }
  ]
}
```

Field rules:

- `id` — stable identifier. Route ids and stop ids must be unique.
- `mode` — `bus`, `minibus`, `leguna`, `cng`, `rickshaw`, `car`, `train`, `ferry`, `metro`.
- `stops` — ordered stop ids. Every id must exist in `stops`.
- `fareBdt` — whole-route fare in taka. Use `null` when unknown; never guess.
- `durationMin` — whole-route duration. Used proportionally per segment; results are estimates.
- `verified` — `true` only with a real `lastVerifiedAt` ISO timestamp.
- `sample` — `true` for demo records. A record cannot be both verified and sample.
- `bidirectional` — defaults to `true`; set `false` for one-way services.
- `source` — where the record came from. Shown in the interface.
- `operating` — optional operating-hours object or text; `null` when unknown.

## Journey output

```json
{
  "id": "j-cheapest-0",
  "criterion": "cheapest",
  "totalMinutes": 62,
  "totalFare": 80,
  "fareComplete": true,
  "walkMeters": 410,
  "transfers": 1,
  "verified": false,
  "sample": true,
  "lastVerifiedAt": null,
  "legs": [
    {
      "mode": "bus",
      "routeId": "demo-r2",
      "routeName": "নমুনা বাস B",
      "boardName": "শাহবাগ",
      "exitName": "ফার্মগেট",
      "boardStopId": "s1",
      "exitStopId": "s2",
      "fareBdt": 55,
      "minutes": 18,
      "distanceM": 2140,
      "verified": false,
      "sample": true,
      "source": "CHOLWAY sample dataset",
      "lastVerifiedAt": null
    }
  ]
}
```

`fareComplete: false` means at least one leg fare is unknown; the UI then shows `তথ্য নেই` for the total instead of a partial sum.

## Showing status to users

| Situation | Label |
| --- | --- |
| `sample: true` or unverified sample records | `নমুনা` |
| Real record without verification | `আনুমানিক` |
| `verified: true` with a date | `যাচাইকৃত` + date |
| Missing fare, duration or timestamp | `তথ্য নেই` |

## Adding real data

1. Collect route, stop, coordinate, fare and duration from an official or on-the-ground source.
2. Add stops once, then reference them from routes.
3. Set `verified: true`, `lastVerifiedAt`, `source` and `sample: false`.
4. Run `npm run validate:transit`, `npm run sync:data`, `npm run smoke:engine`, then deploy the API.

Report stays in `community_reports`; transport records are not stored there. The two systems share only the report type vocabulary for transport problems.
