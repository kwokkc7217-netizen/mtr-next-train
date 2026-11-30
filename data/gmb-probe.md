# Green Minibus (GMB) API probe — for mtr-next-train Phase 2

Probed 2026-11-30 ~17:35 HKT. Base URL: `https://data.etagmb.gov.hk`
No API key needed. All endpoints return JSON. CORS: `Access-Control-Allow-Origin: *`
(verified on the ETA endpoint and on KMB's stop-eta, so direct `fetch()` from the
web build works).

Official spec: https://data.etagmb.gov.hk/static/GMB_ETA_API_Specification.pdf
(GMB ETA API Specification v1.1, Nov 2021 — sections: 1 Route Listing, 2 Route,
3 Stop, 4 Route-Stop, 5 Stop-Route, 6 Route-Stop ETA, 7 Stop ETA, 8 Last Update).
Cross-checked against hk-bus-eta `src/gmb.ts`
(https://github.com/hkbus/hk-bus-eta/blob/master/src/gmb.ts).

Sample responses saved in `gmb-probe-samples.json` in this folder.

## Verdict

- **GMB live ETA: YES, works.** Real-time ETAs with minute-level `diff` + ISO
  timestamps, verified live on 2026-11-30.
- **Stop coordinates: YES, available** — but NOT in the route-stop list. Use the
  separate Stop API: `GET /stop/{stop_id}` returns WGS84 lat/lng.
- **Caveats for the app UI:** ETA entries carry **no destination** (get it from
  the route direction instead) and **no platform** (minibuses have none).
  One ETA call returns **both directions** for that stop; filter by `route_seq`.
  A stop served by N routes needs N ETA calls (one per `route_id`).

## Working endpoints

### 1. Route listing — `GET /route`

Returns all route codes grouped by region. Counted live: HKI 107, KLN 133,
NT 332 = **572 route codes** (the "569 routes" figure quoted elsewhere is stale).

```json
{"type":"Routes-All","version":"1.0","generated_timestamp":"...","data":{"routes":{"HKI":["1","10","12",...],"KLN":[...],"NT":[...]}}}
```

### 2. Route detail — `GET /route/{region}/{route_code}`

e.g. `GET /route/HKI/1` → 200. `data` is an **array** (a code can have more
than one entry, e.g. normal + special departures — the crawler must handle
`len(data) > 1`, each with its own `route_id`).

```json
{"type":"Route","version":"1.0","data":[{"route_id":2006408,"region":"HKI","route_code":"1",
"description_tc":"正常班次","directions":[
{"route_seq":1,"orig_tc":"山頂(公共交通總站)","dest_tc":"中環(香港站公共運輸交匯處)","headways":[...]},
{"route_seq":2,"orig_tc":"中環(香港站公共運輸交匯處)","dest_tc":"山頂(公共交通總站)","headways":[...]}]}]}
```

Fields per direction: `route_seq` (1 = outbound, 2 = inbound), `orig_tc/sc/en`,
`dest_tc/sc/en`, `remarks_*` (usually null), `headways` (weekday flags,
start/end time, frequency in minutes).

### 3. Route-Stop list — `GET /route-stop/{route_id}/{route_seq}`

e.g. `GET /route-stop/2006408/1` → 200, 6 stops; `/2` → 7 stops.
**Note: the first path segment is the integer `route_id`, NOT the region/code.**
`GET /route-stop/HKI/1/1` → 404; `GET /route-stop/HKI/1` → 500
(`invalid input syntax for type integer: "HKI"`).

```json
{"type":"Route-Stop","version":"1.0","data":{"route_stops":[
{"stop_seq":1,"stop_id":20014489,"name_tc":"山頂廣場（下層巴士總站）","name_sc":"...","name_en":"The Peak Galleria (Bus Terminus under)"},
{"stop_seq":6,"stop_id":20014492,"name_tc":"香港站小巴總站", ...}]}}
```

Keys per stop: `stop_seq`, `stop_id`, `name_tc`, `name_sc`, `name_en`.
**No coordinates here.**

### 4. Stop detail (coordinates) — `GET /stop/{stop_id}`

e.g. `GET /stop/20014489` → 200:

```json
{"type":"Stop","version":"1.0","data":{"coordinates":{
"wgs84":{"latitude":22.270084542826492,"longitude":114.14988317765588},
"hk80":{"latitude":814583.3215831985,"longitude":833486.1410272144}},
"enabled":true,"remarks_tc":null,"remarks_sc":null,"remarks_en":null,
"data_timestamp":"2025-11-07T19:45:16.228+08:00"}}
```

Use `coordinates.wgs84`. A stop keeps the same coordinates under every route
(spec: "a stop may have different names under different routes but the
geographic coordinates are guaranteed to be the same").

### 5. Real-time ETA — `GET /eta/route-stop/{route_id}/{stop_id}`

e.g. `GET /eta/route-stop/2006408/20014489` → 200, verified live 2026-11-30 17:35 HKT.
`{route_id}` is the `gtfsId` in hk-bus-eta terms.

```json
{"type":"ETA-Route-Stop","version":"1.0","generated_timestamp":"2026-11-30T17:35:11.749+08:00","data":[
{"route_seq":1,"stop_seq":1,"enabled":true,"eta":[
{"eta_seq":1,"diff":5,"timestamp":"2026-11-30T17:40:00.000+08:00","remarks_tc":"未開出","remarks_en":"Scheduled"},
{"eta_seq":2,"diff":10,"timestamp":"2026-11-30T17:45:00.000+08:00","remarks_tc":"未開出",...},
{"eta_seq":3,"diff":15,"timestamp":"2026-11-30T17:50:00.000+08:00","remarks_tc":"未開出",...}]},
{"route_seq":2,"stop_seq":7,"enabled":true,"eta":[
{"eta_seq":1,"diff":2,"timestamp":"2026-11-30T17:36:47.596+08:00","remarks_tc":null,...},
{"eta_seq":2,"diff":7,"timestamp":"2026-11-30T17:42:39.260+08:00","remarks_tc":null,...},
{"eta_seq":3,"diff":19,"timestamp":"2026-11-30T17:54:25.547+08:00","remarks_tc":null,...}]}]}
```

How to read it (matches hk-bus-eta `gmb.ts` filtering):
- `data[]` has one entry per `(route_seq, stop_seq)` served at this stop.
  Filter to the entry whose `route_seq` matches the direction wanted
  (1 = outbound, 2 = inbound) and whose `stop_seq` equals the stop's
  `stop_seq` from the route-stop list (API is 1-based; hk-bus-eta stores
  0-based `seq`, hence their `stop_seq === seq + 1` check).
- `enabled: true` → `eta[]` holds up to 3 arrivals: `diff` = minutes from
  now, `timestamp` = ISO 8601 with +08:00, `remarks_tc` = `未開出`
  (Scheduled, not yet departed) or `null` (live/running).
- `enabled: false` → no `eta[]`; show `description_tc` / `description_en`
  instead (e.g. no service). Not observed live in this probe; shape is per
  the spec and hk-bus-eta.
- No `dest` field in ETA entries — display the direction's `dest_tc` from
  the Route API. No platform field.

### 6. Last update — `GET /last-update/stop`

Returns `data: [{stop_id, last_update_date}, ...]` — use for incremental
crawls (only re-fetch stops whose `last_update_date` changed). Verified 200.

## Endpoints tried that DO NOT work

| URL tried | Result |
|---|---|
| `GET /route-stop/HKI/1/1` | 404 `Cannot GET /route-stop/HKI/1/1` |
| `GET /route-stop/HKI/1/2` | 404 |
| `GET /route-stop/HKI/1` | 500 `invalid input syntax for type integer: "HKI"` |
| `GET /route-stop/1/1` | 200 but `route_stops: []` (route_id 1 does not exist) |
| `GET /stop/HKI/1/1` | 404 |
| `GET /stops/20014489` | 404 `Cannot GET /stops/20014489` |
| `GET /route-stop/stop/20014489` | 500 `invalid input syntax for type integer: "stop"` |
| `GET /route/HKI/1/1` | 404 |

## Recommended crawl plan (all 572 routes)

Build-time script (run once, re-run weekly or when `/last-update/stop`
changes). No auth. Polite rate ~5–10 req/s with retry on 5xx.

1. `GET /route` — 1 request → 572 codes (HKI 107 / KLN 133 / NT 332).
2. `GET /route/{region}/{code}` × 572 → `route_id`(s) + directions
   (`route_seq` values). Handle `data[]` with >1 entry (variants).
3. `GET /route-stop/{route_id}/{route_seq}` for each route_id × each
   route_seq (typically 2 per route_id) → stop lists.
   Estimated ≈ 572 × 2 ≈ **1,150 requests** (more if variants exist).
4. Collect unique `stop_id`s from step 3 (expect roughly 3,500–4,500
   unique GMB stops — exact count falls out of step 3; do not hard-code it).
5. `GET /stop/{stop_id}` × unique stops → WGS84 coordinates.
   Estimated ≈ **3,500–4,500 requests**.
6. Output one bundled JSON for the app, e.g. `data/gmb-stops.json`:
   per stop `{stop_id, name_tc, name_en, lat, lng, routes: [{route_id,
   route_code, region, route_seq, stop_seq, dest_tc}]}` plus a routes table
   `{route_id, route_code, region, orig_tc, dest_tc}` per direction.

**Total ≈ 1 + 572 + ~1,150 + ~4,000 ≈ 5,700 requests.**
At 5 req/s ≈ 20 min; at 10 req/s ≈ 10 min. Single-threaded is fine.

Alternative shortcut (not official data): hk-bus-eta's published `EtaDb`
(`fetchEtaDb()`) already contains a `stopList` with lat/lng for all
operators including GMB — usable as a seed/cross-check, but the direct
crawl above is self-contained on official data.

## Runtime calls the app will make (per nearby-stop board)

- Nearby list: local lookup in the bundled JSON (no network).
- Tapping a stop: for each route serving it, `GET /eta/route-stop/{route_id}/{stop_id}`
  (one call per route; each call returns both directions — filter by
  `route_seq` / `stop_seq`). A stop typically serves 1–3 routes, so 1–3
  calls per board refresh, every 30 s like the MTR board.
