// 各交通工具即時到站 API — 全部係政府 open data，唔使 key
// 港鐵：rt.data.gov.hk/v1/transport/mtr/getSchedule.php
// 九巴：data.etabus.gov.hk/v1/transport/kmb/stop-eta/{stop}
// 城巴：rt.data.gov.hk/v2/transport/citybus/eta/CTB/{stop}/{route}
// 輕鐵：rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id={id}
// 小巴：data.etagmb.gov.hk/eta/route-stop/{route_id}/{stop_id}

export function minutesUntil(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((t - now) / 60000));
}

export function clockFromIso(iso) {
  return iso ? iso.slice(11, 16) : '';
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function sortRoutes(a, b) {
  return a.route.localeCompare(b.route, 'en', { numeric: true });
}

// ---- 港鐵 ----
export async function fetchMtrSchedule(lineCode, stationCode) {
  const json = await fetchJson(
    `https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=${lineCode}&sta=${stationCode}&lang=TC`,
  );
  if (json.status !== 1) throw new Error(json.message || 'API 暫時未能提供資料');
  const key = `${lineCode}-${stationCode}`;
  const data = json.data && json.data[key];
  if (!data) throw new Error('呢個站暫時冇班次資料');
  const clean = (list) =>
    (list || [])
      .filter((t) => t.valid === 'Y')
      .slice(0, 4);
  return { up: clean(data.UP), down: clean(data.DOWN) };
}

// ---- 九巴 / 龍運：一個站一次過攞晒所有路綫 ----
export async function fetchKmbStopEta(stopId) {
  const json = await fetchJson(
    `https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/${stopId}`,
  );
  const rows = (json.data || []).filter((r) => r.eta);
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.route}|${r.dir}|${r.dest_tc}`;
    if (!groups.has(key)) {
      groups.set(key, { route: r.route, dir: r.dir, dest_tc: r.dest_tc, etas: [] });
    }
    groups.get(key).etas.push({
      mins: minutesUntil(r.eta),
      clock: clockFromIso(r.eta),
      rmk_tc: r.rmk_tc,
    });
  }
  const out = [...groups.values()]
    .map((g) => ({
      ...g,
      etas: g.etas
        .filter((e) => e.mins !== null)
        .sort((a, b) => a.mins - b.mins)
        .slice(0, 3),
    }))
    .filter((g) => g.etas.length > 0);
  out.sort(sortRoutes);
  if (!out.length) throw new Error('呢個站暫時冇班次資料');
  return out;
}

// ---- 城巴：每條路綫要分開問一次 ----
export async function fetchCtbStopEta(stopId, routes) {
  const results = await Promise.allSettled(
    routes.map(async (route) => {
      const json = await fetchJson(
        `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/${stopId}/${route}`,
      );
      const rows = (json.data || []).filter((r) => r.eta);
      if (!rows.length) return null;
      return {
        route,
        dir: rows[0].dir,
        dest_tc: rows[0].dest_tc,
        etas: rows
          .map((r) => ({
            mins: minutesUntil(r.eta),
            clock: clockFromIso(r.eta),
            rmk_tc: r.rmk_tc,
          }))
          .filter((e) => e.mins !== null)
          .sort((a, b) => a.mins - b.mins)
          .slice(0, 3),
      };
    }),
  );
  const out = results
    .filter((r) => r.status === 'fulfilled' && r.value && r.value.etas.length)
    .map((r) => r.value);
  out.sort(sortRoutes);
  if (!out.length) throw new Error('呢個站暫時冇班次資料');
  return out;
}

// ---- 輕鐵 ----
export async function fetchLrtSchedule(stationId) {
  const json = await fetchJson(
    `https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id=${stationId}`,
  );
  const platforms = json.platform_list || (json.data && json.data.platform_list);
  if (!platforms || !platforms.length) throw new Error('呢個站暫時冇班次資料');
  return platforms.map((p) => ({
    platform_id: p.platform_id,
    routes: (p.route_list || []).map((r) => ({
      route_no: r.route_no,
      dest_ch: r.dest_ch,
      time_ch: r.time_ch,
      time_en: r.time_en,
    })),
  }));
}

// ---- 綠色小巴：每條路綫（route_id）問一次，一次返兩個方向 ----
export async function fetchGmbStopEta(stop) {
  const results = await Promise.allSettled(
    stop.routes.map(async (r) => {
      const json = await fetchJson(
        `https://data.etagmb.gov.hk/eta/route-stop/${r.route_id}/${stop.stop_id}`,
      );
      const entries = (json.data || []).filter(
        (e) => e.route_seq === r.route_seq && e.stop_seq === r.stop_seq,
      );
      if (!entries.length) return null;
      const entry = entries[0];
      if (!entry.enabled) {
        return { route_code: r.route_code, dest_tc: r.dest_tc, disabled: true, etas: [] };
      }
      return {
        route_code: r.route_code,
        dest_tc: r.dest_tc,
        etas: (entry.eta || [])
          .map((e) => ({
            mins: typeof e.diff === 'number' ? e.diff : minutesUntil(e.timestamp),
            clock: clockFromIso(e.timestamp),
            rmk_tc: e.remarks_tc,
          }))
          .filter((e) => e.mins !== null)
          .sort((a, b) => a.mins - b.mins)
          .slice(0, 3),
      };
    }),
  );
  const out = results
    .filter((r) => r.status === 'fulfilled' && r.value)
    .map((r) => r.value);
  if (!out.length) throw new Error('呢個站暫時冇班次資料');
  return out;
}
