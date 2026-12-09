// 「附近」車站：用車站庫座標計距離，搵最近嘅站
// 九巴同城巴用唔同 ID namespace，同一物理位置會係兩個 entry —
// 刻意唔合併：對面綫嘅站座標好接近但係唔同方向，合併會撈亂。

import kmbStops from '../data/stops-kmb.json';
import ctbStops from '../data/stops-ctb.json';
import gmbStops from '../data/stops-gmb.json';
import lrtStops from '../data/stops-lrt.json';
import mtrCoords from '../data/stations-coords.json';
import { LINES } from '../data/stations';

export const MODE_LABEL = {
  mtr: '港鐵站',
  kmb: '九巴站',
  ctb: '城巴站',
  gmb: '小巴站',
  lrt: '輕鐵站',
};

export const MODE_COLOR = {
  mtr: '#111111',
  kmb: '#D42B2B',
  ctb: '#C88A00',
  gmb: '#2E7D32',
  lrt: '#7D499D',
};

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const LINES_BY_CODE = {};
for (const line of LINES) {
  for (const s of line.stations) {
    (LINES_BY_CODE[s.code] ||= []).push(line.code);
  }
}

export function lineName(code) {
  const line = LINES.find((l) => l.code === code);
  return line ? line.name : code;
}

export function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} 米`;
  return `${(meters / 1000).toFixed(1)} 公里`;
}

// 路綫編號搜尋：九巴／城巴／輕鐵嘅 routes 係字串陣列，小巴係 route_code；
// 港鐵站冇路綫編號，所以搜尋嗰陣唔會出現。
export function routeCodes(item) {
  if (item.kind === 'gmb') return item.routes.map((r) => r.route_code);
  if (item.kind === 'mtr') return [];
  return item.routes || [];
}

// 大細寫唔敏感，開頭匹配：「63」會中「63X」、「63R」，唔會中「163」。
// query 為空代表未搜尋，乜站都得。
export function matchesRoute(item, query) {
  const q = query.trim().toUpperCase();
  if (!q) return true;
  return routeCodes(item).some((c) => String(c).toUpperCase().startsWith(q));
}

// lat/lng 附近 radiusM 米內嘅車站，按距離排，最多 limit 個。
// 每個 item：{ kind, id, name, lat, lng, distance, lines?, routes? }
export function findNearby(lat, lng, radiusM = 500, limit = 20) {
  const items = [];
  for (const s of mtrCoords) {
    const d = haversineMeters(lat, lng, s.lat, s.lng);
    if (d <= radiusM) {
      items.push({
        kind: 'mtr',
        id: s.code,
        code: s.code,
        name: s.name_tc,
        lat: s.lat,
        lng: s.lng,
        distance: d,
        lines: LINES_BY_CODE[s.code] || [],
      });
    }
  }
  for (const s of kmbStops) {
    const d = haversineMeters(lat, lng, s.lat, s.lng);
    if (d <= radiusM) {
      items.push({
        kind: 'kmb',
        id: s.id,
        name: s.name_tc,
        lat: s.lat,
        lng: s.lng,
        distance: d,
        routes: s.routes,
      });
    }
  }
  for (const s of ctbStops) {
    const d = haversineMeters(lat, lng, s.lat, s.lng);
    if (d <= radiusM) {
      items.push({
        kind: 'ctb',
        id: s.id,
        name: s.name_tc,
        lat: s.lat,
        lng: s.lng,
        distance: d,
        routes: s.routes,
      });
    }
  }
  for (const s of gmbStops) {
    const d = haversineMeters(lat, lng, s.lat, s.lng);
    if (d <= radiusM) {
      items.push({
        kind: 'gmb',
        id: s.stop_id,
        stop_id: s.stop_id,
        name: s.name_tc,
        lat: s.lat,
        lng: s.lng,
        distance: d,
        routes: s.routes,
      });
    }
  }
  for (const s of lrtStops) {
    const d = haversineMeters(lat, lng, s.lat, s.lng);
    if (d <= radiusM) {
      items.push({
        kind: 'lrt',
        id: s.id,
        name: s.name_tc,
        lat: s.lat,
        lng: s.lng,
        distance: d,
        routes: s.routes,
      });
    }
  }
  items.sort((a, b) => a.distance - b.distance);
  return items.slice(0, limit);
}
