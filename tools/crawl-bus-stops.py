#!/usr/bin/env python3
"""Crawl KMB / Citybus stop databases with coordinates for mtr-next-train.

Usage: python3 crawl.py kmb|ctb
- max 5 concurrent requests per operator (each operator hits a different host)
- retries up to 3 times on failure/429/5xx with backoff; 404 = no data (skip)
- checkpoints in ~/workspace/mtr-next-train/data/tmp-crawl/ so a crash resumes
- final output: ~/workspace/mtr-next-train/data/stops-{kmb,ctb}.json
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

UA = {'User-Agent': 'mtr-next-train-crawl/1.0'}
BASE_DIR = os.path.expanduser('~/workspace/mtr-next-train/data')
TMP_DIR = os.path.join(BASE_DIR, 'tmp-crawl')
MAX_WORKERS = 5
RETRIES = 3


def fetch(url):
    """GET JSON. Returns parsed JSON, or None on 404. Raises after retries."""
    last = None
    for attempt in range(RETRIES + 1):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            last = e
        except Exception as e:  # dropped connection, timeout, 5xx wrapped, etc.
            last = e
        if attempt < RETRIES:
            time.sleep(2 * (attempt + 1))
    raise last


def save_json(path, obj):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, path)


def load_json(path, default):
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    return default


def sort_routes(routes):
    return sorted(set(routes))


def crawl_kmb():
    op = 'kmb'
    base = 'https://data.etabus.gov.hk/v1/transport/kmb'
    rs_path = os.path.join(TMP_DIR, 'kmb-route-stops.json')
    det_path = os.path.join(TMP_DIR, 'kmb-stop-details.json')
    fail_r_path = os.path.join(TMP_DIR, 'kmb-failed-routes.json')
    fail_s_path = os.path.join(TMP_DIR, 'kmb-failed-stops.json')
    stop_routes = load_json(rs_path, {})
    stop_routes = {k: set(v) for k, v in stop_routes.items()}
    details = load_json(det_path, {})
    failed_routes = load_json(fail_r_path, [])
    failed_stops = load_json(fail_s_path, [])

    print('[kmb] fetching route list...', flush=True)
    routes = fetch(base + '/route')['data']
    print(f'[kmb] {len(routes)} route entries', flush=True)
    jobs = []
    for r in routes:
        bound = 'outbound' if r['bound'] == 'O' else 'inbound'
        jobs.append((r['route'], bound, r['service_type']))
    done_path = os.path.join(TMP_DIR, 'kmb-done-routestops.json')
    done_keys = set(load_json(done_path, []))

    def do_route_stop(job):
        route, bound, st = job
        key = f'{route}|{bound}|{st}'
        if key in done_keys:
            return key, None, []
        url = f"{base}/route-stop/{urllib.parse.quote(route, safe='')}/{bound}/{st}"
        try:
            d = fetch(url)
        except Exception as e:
            return key, ('error', str(e)), []
        if d is None:
            return key, ('404', ''), []
        stops = [s['stop'] for s in d['data']]
        return key, None, stops

    print('[kmb] crawling route-stops...', flush=True)
    t0 = time.time()
    n404 = 0
    failed_by_key = {f['key']: f for f in failed_routes}
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futs = {ex.submit(do_route_stop, j): j for j in jobs}
        done = 0
        for fut in as_completed(futs):
            key, err, stops = fut.result()
            route = key.split('|')[0]
            if err:
                if err[0] == '404':
                    n404 += 1
                else:
                    failed_by_key[key] = {'key': key, 'error': err[1]}
            else:
                failed_by_key.pop(key, None)
                for s in stops:
                    stop_routes.setdefault(s, set())
                    stop_routes[s].add(route)
            done_keys.add(key)
            done += 1
            if done % 100 == 0:
                save_json(rs_path, {k: sort_routes(v) for k, v in stop_routes.items()})
                save_json(done_path, sorted(done_keys))
                save_json(fail_r_path, list(failed_by_key.values()))
                print(f'[kmb] route-stops {done}/{len(jobs)} '
                      f'({time.time() - t0:.0f}s) stops={len(stop_routes)}', flush=True)
    save_json(rs_path, {k: sort_routes(v) for k, v in stop_routes.items()})
    save_json(done_path, sorted(done_keys))
    save_json(fail_r_path, list(failed_by_key.values()))
    failed_routes = list(failed_by_key.values())
    print(f'[kmb] route-stops done: {len(stop_routes)} stops, '
          f'{n404} x 404, {len(failed_routes)} failed', flush=True)
    crawl_details(op, base, stop_routes, details, det_path, fail_s_path, failed_stops)


def crawl_ctb():
    op = 'ctb'
    base = 'https://rt.data.gov.hk/v2/transport/citybus'
    rs_path = os.path.join(TMP_DIR, 'ctb-route-stops.json')
    det_path = os.path.join(TMP_DIR, 'ctb-stop-details.json')
    fail_r_path = os.path.join(TMP_DIR, 'ctb-failed-routes.json')
    fail_s_path = os.path.join(TMP_DIR, 'ctb-failed-stops.json')
    stop_routes = load_json(rs_path, {})
    stop_routes = {k: set(v) for k, v in stop_routes.items()}
    details = load_json(det_path, {})
    failed_routes = load_json(fail_r_path, [])
    failed_stops = load_json(fail_s_path, [])

    print('[ctb] fetching route list...', flush=True)
    routes = fetch(base + '/route/ctb')['data']
    print(f'[ctb] {len(routes)} routes', flush=True)
    jobs = []
    for r in routes:
        for bound in ('outbound', 'inbound'):
            jobs.append((r['route'], bound))
    done_path = os.path.join(TMP_DIR, 'ctb-done-routestops.json')
    done_keys = set(load_json(done_path, []))

    def do_route_stop(job):
        route, bound = job
        key = f'{route}|{bound}'
        if key in done_keys:
            return key, None, []
        url = f"{base}/route-stop/CTB/{urllib.parse.quote(route, safe='')}/{bound}"
        try:
            d = fetch(url)
        except Exception as e:
            return key, ('error', str(e)), []
        if d is None:
            return key, ('404', ''), []
        stops = [s['stop'] for s in d['data']]
        return key, None, stops

    print('[ctb] crawling route-stops...', flush=True)
    t0 = time.time()
    n404 = 0
    failed_by_key = {f['key']: f for f in failed_routes}
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futs = {ex.submit(do_route_stop, j): j for j in jobs}
        done = 0
        for fut in as_completed(futs):
            key, err, stops = fut.result()
            route = key.split('|')[0]
            if err:
                if err[0] == '404':
                    n404 += 1
                else:
                    failed_by_key[key] = {'key': key, 'error': err[1]}
            else:
                failed_by_key.pop(key, None)
                for s in stops:
                    stop_routes.setdefault(s, set())
                    stop_routes[s].add(route)
            done_keys.add(key)
            done += 1
            if done % 100 == 0:
                save_json(rs_path, {k: sort_routes(v) for k, v in stop_routes.items()})
                save_json(done_path, sorted(done_keys))
                save_json(fail_r_path, list(failed_by_key.values()))
                print(f'[ctb] route-stops {done}/{len(jobs)} '
                      f'({time.time() - t0:.0f}s) stops={len(stop_routes)}', flush=True)
    save_json(rs_path, {k: sort_routes(v) for k, v in stop_routes.items()})
    save_json(done_path, sorted(done_keys))
    save_json(fail_r_path, list(failed_by_key.values()))
    failed_routes = list(failed_by_key.values())
    print(f'[ctb] route-stops done: {len(stop_routes)} stops, '
          f'{n404} x 404, {len(failed_routes)} failed', flush=True)
    crawl_details(op, base, stop_routes, details, det_path, fail_s_path, failed_stops)


def crawl_details(op, base, stop_routes, details, det_path, fail_s_path, failed_stops):
    stop_ids = sorted(stop_routes.keys())
    todo = [s for s in stop_ids if s not in details]
    print(f'[{op}] crawling stop details: {len(todo)} todo / {len(stop_ids)} total',
          flush=True)
    t0 = time.time()

    def do_stop(sid):
        try:
            d = fetch(f'{base}/stop/{urllib.parse.quote(sid, safe="")}')
        except Exception as e:
            return sid, None, str(e)
        if d is None:
            return sid, None, '404'
        data = d['data']
        try:
            lat = float(data['lat'])
            lng = float(data['long'])
        except (KeyError, TypeError, ValueError):
            return sid, None, 'no-coords'
        if not (21.5 <= lat <= 23.0 and 113.0 <= lng <= 115.0):
            return sid, None, f'coords-out-of-range {lat},{lng}'
        return sid, {'name_tc': data.get('name_tc', ''),
                     'name_en': data.get('name_en', ''),
                     'lat': lat, 'lng': lng}, None

    done = 0
    no_coords = 0
    failed_by_stop = {f['stop']: f for f in failed_stops}
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futs = {ex.submit(do_stop, s): s for s in todo}
        for fut in as_completed(futs):
            sid, info, err = fut.result()
            if err:
                failed_by_stop[sid] = {'stop': sid, 'error': err}
                if err == 'no-coords':
                    no_coords += 1
            else:
                failed_by_stop.pop(sid, None)
                details[sid] = info
            done += 1
            if done % 200 == 0:
                save_json(det_path, details)
                save_json(fail_s_path, list(failed_by_stop.values()))
                print(f'[{op}] stop details {done}/{len(todo)} '
                      f'({time.time() - t0:.0f}s)', flush=True)
    save_json(det_path, details)
    save_json(fail_s_path, list(failed_by_stop.values()))
    failed_stops = list(failed_by_stop.values())
    print(f'[{op}] stop details done: {len(details)} ok, '
          f'{len(failed_stops)} failed (no-coords: {no_coords})', flush=True)

    # merge + write final file
    out = []
    missing = 0
    for sid in sorted(stop_routes.keys()):
        if sid not in details:
            missing += 1
            continue
        d = details[sid]
        out.append({'id': sid, 'name_tc': d['name_tc'], 'name_en': d['name_en'],
                    'lat': d['lat'], 'lng': d['lng'],
                    'routes': sort_routes(stop_routes[sid])})
    out_path = os.path.join(BASE_DIR, f'stops-{op}.json')
    save_json(out_path, out)
    print(f'[{op}] WROTE {out_path}: {len(out)} stops '
          f'({missing} stops skipped: no verified coords)', flush=True)


def main():
    os.makedirs(TMP_DIR, exist_ok=True)
    op = sys.argv[1]
    if op == 'kmb':
        crawl_kmb()
    elif op == 'ctb':
        crawl_ctb()
    else:
        print('usage: crawl.py kmb|ctb')
        sys.exit(1)


if __name__ == '__main__':
    main()
