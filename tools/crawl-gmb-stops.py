#!/usr/bin/env python3
"""GMB stop database crawler for mtr-next-train.
Official source: https://data.etagmb.gov.hk (no auth).
Checkpoints in ~/workspace/mtr-next-train/data/tmp-crawl/gmb/
Final output: ~/workspace/mtr-next-train/data/stops-gmb.json
"""
import json
import os
import sys
import time
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed

BASE = "https://data.etagmb.gov.hk"
DATA_DIR = os.path.expanduser("~/workspace/mtr-next-train/data")
TMP = os.path.join(DATA_DIR, "tmp-crawl", "gmb")
os.makedirs(TMP, exist_ok=True)

UA = {"User-Agent": "mtr-next-train-crawl/1.0"}
MAX_WORKERS = 8
MAX_ATTEMPTS = 3
BACKOFF = [2, 5, 10]


def fetch(path, timeout=30):
    """GET JSON with retries on 429/5xx/network errors. Returns parsed JSON or raises."""
    url = BASE + path
    last_err = None
    for attempt in range(MAX_ATTEMPTS):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                if r.status == 200:
                    return json.load(r)
                raise urllib.error.HTTPError(url, r.status, "non-200", None, None)
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (429, 500, 502, 503, 504):
                if attempt < MAX_ATTEMPTS - 1:
                    time.sleep(BACKOFF[attempt])
                    continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            last_err = e
            if attempt < MAX_ATTEMPTS - 1:
                time.sleep(BACKOFF[attempt])
                continue
            raise
    raise last_err


def run_parallel(jobs, fn, label):
    """jobs: list of keys; fn(key) -> (key, result, error_or_None). Returns dict key->result, list of failures."""
    results = {}
    failures = []
    done = 0
    total = len(jobs)
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futs = {ex.submit(fn, j): j for j in jobs}
        for fut in as_completed(futs):
            key = futs[fut]
            try:
                k, res, err = fut.result()
                if err is not None:
                    failures.append((k, err))
                else:
                    results[k] = res
            except Exception as e:
                failures.append((key, repr(e)))
            done += 1
            if done % 100 == 0 or done == total:
                print(f"[{label}] {done}/{total} done, {len(failures)} failed", flush=True)
    return results, failures


def save_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, path)


# ---------- Phase 1: route list ----------
routes_path = os.path.join(TMP, "routes.json")
if os.path.exists(routes_path):
    with open(routes_path) as f:
        route_codes = json.load(f)
    print("Phase 1: loaded cached route list:", sum(len(v) for v in route_codes.values()), "codes", flush=True)
else:
    print("Phase 1: GET /route", flush=True)
    d = fetch("/route")
    route_codes = d["data"]["routes"]  # {region: [codes]}
    save_json(routes_path, route_codes)
    print("Phase 1: got", sum(len(v) for v in route_codes.values()), "codes", flush=True)

# ---------- Phase 2: route details ----------
details_path = os.path.join(TMP, "route_details.json")
if os.path.exists(details_path):
    with open(details_path) as f:
        route_entries = json.load(f)
    print("Phase 2: loaded cached route details:", len(route_entries), "entries", flush=True)
else:
    jobs = [(region, code) for region, codes in route_codes.items() for code in codes]

    def fetch_route(job):
        region, code = job
        try:
            d = fetch(f"/route/{region}/{code}")
            data = d["data"]
            if isinstance(data, dict):
                data = [data]
            return job, data, None
        except Exception as e:
            return job, None, repr(e)

    print(f"Phase 2: fetching {len(jobs)} route details", flush=True)
    results, failures = run_parallel(jobs, fetch_route, "routes")
    route_entries = []  # {route_id, region, route_code, directions:[{route_seq, orig_tc, dest_tc}]}
    for (region, code), data in results.items():
        for ent in data:
            dirs = []
            for dr in ent.get("directions", []):
                dirs.append({
                    "route_seq": dr["route_seq"],
                    "orig_tc": dr.get("orig_tc", ""),
                    "dest_tc": dr.get("dest_tc", ""),
                })
            route_entries.append({
                "route_id": ent["route_id"],
                "region": ent.get("region", region),
                "route_code": ent.get("route_code", code),
                "directions": dirs,
            })
    save_json(details_path, route_entries)
    print(f"Phase 2: {len(route_entries)} route entries, {len(failures)} failed routes", flush=True)
    if failures:
        save_json(os.path.join(TMP, "route_detail_failures.json"), [{"region": r, "code": c, "error": e} for (r, c), e in failures])

# ---------- Phase 3: route-stop lists ----------
rs_path = os.path.join(TMP, "route_stops.json")
if os.path.exists(rs_path):
    with open(rs_path) as f:
        rs_data = json.load(f)
    print("Phase 3: loaded cached route-stop data:", len(rs_data), "pairs", flush=True)
else:
    pairs = []  # (route_id, route_seq, route_code, region, dest_tc)
    for ent in route_entries:
        for dr in ent["directions"]:
            pairs.append((ent["route_id"], dr["route_seq"], ent["route_code"], ent["region"], dr["dest_tc"]))

    def fetch_rs(pair):
        rid, seq, code, region, dest = pair
        try:
            d = fetch(f"/route-stop/{rid}/{seq}")
            stops = d["data"].get("route_stops", [])
            return pair, stops, None
        except Exception as e:
            return pair, None, repr(e)

    print(f"Phase 3: fetching {len(pairs)} route-stop lists", flush=True)
    results, failures = run_parallel(pairs, fetch_rs, "route-stops")
    rs_data = {}  # "rid/seq" -> {"route_id","route_seq","route_code","region","dest_tc","stops":[...]}
    for pair, stops in results.items():
        rid, seq, code, region, dest = pair
        rs_data[f"{rid}/{seq}"] = {
            "route_id": rid, "route_seq": seq, "route_code": code,
            "region": region, "dest_tc": dest, "stops": stops,
        }
    save_json(rs_path, rs_data)
    print(f"Phase 3: {len(rs_data)} lists, {len(failures)} failed", flush=True)
    if failures:
        save_json(os.path.join(TMP, "route_stop_failures.json"),
                  [{"route_id": r, "route_seq": s, "route_code": c, "error": e} for (r, s, c, _rg, _d), e in failures])

# ---------- Collect unique stops ----------
stops_map = {}  # stop_id(int) -> {"name_tc","name_en","routes":[...]}
for key, lst in rs_data.items():
    for s in lst["stops"]:
        sid = s["stop_id"]
        ent = stops_map.setdefault(sid, {
            "name_tc": s.get("name_tc", ""),
            "name_en": s.get("name_en", ""),
            "routes": [],
        })
        if not ent["name_tc"] and s.get("name_tc"):
            ent["name_tc"] = s["name_tc"]
        if not ent["name_en"] and s.get("name_en"):
            ent["name_en"] = s["name_en"]
        ent["routes"].append({
            "route_id": lst["route_id"],
            "route_code": lst["route_code"],
            "region": lst["region"],
            "route_seq": lst["route_seq"],
            "stop_seq": s["stop_seq"],
            "dest_tc": lst["dest_tc"],
        })
print(f"Unique stops collected: {len(stops_map)}", flush=True)

# ---------- Phase 4: stop coordinates ----------
coord_path = os.path.join(TMP, "stop_coords.json")
if os.path.exists(coord_path):
    with open(coord_path) as f:
        coords = json.load(f)
    print("Phase 4: loaded cached stop coords:", len(coords), flush=True)
else:
    sids = sorted(stops_map.keys())

    def fetch_stop(sid):
        try:
            d = fetch(f"/stop/{sid}")
            w = d["data"].get("coordinates", {}).get("wgs84", {})
            lat = w.get("latitude")
            lng = w.get("longitude")
            return sid, {"lat": lat, "lng": lng, "enabled": d["data"].get("enabled")}, None
        except Exception as e:
            return sid, None, repr(e)

    print(f"Phase 4: fetching coords for {len(sids)} stops", flush=True)
    results, failures = run_parallel(sids, fetch_stop, "stops")
    coords = {str(k): v for k, v in results.items()}
    save_json(coord_path, coords)
    print(f"Phase 4: {len(coords)} coords, {len(failures)} failed", flush=True)
    if failures:
        save_json(os.path.join(TMP, "stop_coord_failures.json"),
                  [{"stop_id": s, "error": e} for s, e in failures])

# ---------- Build final output ----------
out = []
missing_coord = []
no_route = []
for sid in sorted(stops_map.keys()):
    ent = stops_map[sid]
    c = coords.get(str(sid))
    if not c or c.get("lat") is None or c.get("lng") is None:
        missing_coord.append(sid)
        continue
    if not ent["routes"]:
        no_route.append(sid)
        continue
    out.append({
        "stop_id": str(sid),
        "name_tc": ent["name_tc"],
        "name_en": ent["name_en"],
        "lat": float(c["lat"]),
        "lng": float(c["lng"]),
        "routes": sorted(ent["routes"], key=lambda r: (r["route_code"], r["route_seq"])),
    })

out_path = os.path.join(DATA_DIR, "stops-gmb.json")
save_json(out_path, out)
print(f"OUTPUT: {len(out)} stops -> {out_path}", flush=True)
print(f"missing coords: {len(missing_coord)}, no routes: {len(no_route)}", flush=True)

summary = {
    "route_codes": sum(len(v) for v in route_codes.values()),
    "route_entries": len(route_entries),
    "route_stop_pairs": len(rs_data),
    "unique_stops": len(stops_map),
    "output_stops": len(out),
    "missing_coord": missing_coord,
    "no_route": no_route,
}
save_json(os.path.join(TMP, "summary.json"), summary)
print(json.dumps({k: v for k, v in summary.items() if k not in ("missing_coord", "no_route")}, indent=2))
print("DONE")
