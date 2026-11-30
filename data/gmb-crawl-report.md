# GMB stop database crawl report

Crawled 2026-11-30 ~17:36–18:00 HKT (UTC 09:36–09:59), ~23 minutes.
Source: https://data.etagmb.gov.hk (official, no auth).
Output: `stops-gmb.json` (2.5 MB).

## Counts

| Step | Result |
|---|---|
| Route codes (`GET /route`) | 572 (HKI 107 / KLN 133 / NT 332) |
| Route entries (`GET /route/{region}/{code}`) | 779 route_ids (codes with variants, e.g. normal + special departures) |
| Route-stop lists (`GET /route-stop/{route_id}/{route_seq}`) | 1,164 pairs |
| Unique stops | 4,775 |
| Output stops | 4,775 (every stop has numeric lat/lng + ≥1 route) |
| Stop-route links | 13,110 |
| Distinct route_ids referenced | 779 |

## Failures

None. 0 failed requests in all four phases after retries (max 3 attempts,
2/5/10 s backoff, 8 concurrent workers). No routes or stops were skipped,
so there is no gap list.

## Verification (done on the output file)

- 4,775 entries, all stop_ids unique, sorted numerically by stop_id.
- 0 entries missing numeric lat/lng; 0 entries with no routes.
- 0 entries outside the Hong Kong bbox (lat 22.1–22.6, lng 113.8–114.5).
- 0 route entries missing any of route_id / route_code / region /
  route_seq / stop_seq / dest_tc.
- Spot-check stop `20014489` 山頂廣場（下層巴士總站）: lat
  22.270084542826492, lng 114.14988317765588 — matches the probe exactly.
  Served by route 1 (route_id 2006408) both directions: seq 1 stop_seq 1
  往中環(香港站公共運輸交匯處）, seq 2 stop_seq 7 往山頂(公共交通總站）.
- Busiest stop: `20001193` 大埔墟站專線小巴總站 — 43 routes.

## Notes for the app

- One entry per unique stop: `{stop_id (string), name_tc, name_en, lat, lng,
  routes: [{route_id, route_code, region, route_seq, stop_seq, dest_tc}]}`.
- ETA at runtime: `GET /eta/route-stop/{route_id}/{stop_id}` — one call per
  route serving the stop; each call returns both directions, filter by
  `route_seq` and `stop_seq`. ETA entries carry no destination — use the
  direction's `dest_tc` from this file.
- Stop names can differ between routes for the same stop_id; the file keeps
  the first name seen. Coordinates are guaranteed identical per stop by the
  API spec.
- Incremental re-crawl: `GET /last-update/stop` lists stops whose data
  changed; re-fetch only those stops' coords (and re-run route steps if
  route data changes). Temp checkpoints were removed after this run; the
  crawler script is `/tmp/gmb_crawl.py` (not in the repo).
