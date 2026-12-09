import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { LINES, stationName } from './data/stations';
import {
  fetchCtbStopEta,
  fetchGmbStopEta,
  fetchKmbStopEta,
  fetchLrtSchedule,
  fetchMtrSchedule,
} from './lib/eta';
import {
  MODE_COLOR,
  MODE_LABEL,
  findNearby,
  formatDistance,
  lineName,
  matchesRoute,
} from './lib/nearby';
import {
  MAX_PINS,
  addPin,
  isPinned,
  loadPinned,
  movePin,
  pinKey,
  removePin,
  savePinned,
} from './lib/pinned';

const REFRESH_SECONDS = 30;
// 港鐵 tab 暫時隱藏（code 留返喺度，開返只要改呢個 flag）
const SHOW_MTR_TAB = false;
// 試用位置：九龍塘站（stations-coords.json 嘅座標）
const DEMO_LOCATION = { lat: 22.336809, lng: 114.177245, label: '九龍塘（試用位置）' };

function formatClock(date) {
  if (!date) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function formatMins(m) {
  return m === 0 ? '即將到站' : `${m} 分鐘`;
}

// 自動更新 hook：即刻攞一次，之後每 30 秒更新；返上一次成功嘅資料，唔會成版空白
function useAutoRefresh(fetcher, deps) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [countdown, setCountdown] = useState(REFRESH_SECONDS);
  const countdownRef = useRef(REFRESH_SECONDS);

  const fetchData = useCallback(async () => {
    try {
      const d = await fetcher();
      setData(d);
      setError(null);
      setLastUpdated(new Date());
    } catch (e) {
      setError(e.message || '未能取得班次資料');
    } finally {
      setLoading(false);
      countdownRef.current = REFRESH_SECONDS;
      setCountdown(REFRESH_SECONDS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    setLoading(true);
    setData(null);
    fetchData();
    const timer = setInterval(fetchData, REFRESH_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [fetchData]);

  useEffect(() => {
    const tick = setInterval(() => {
      countdownRef.current =
        countdownRef.current <= 1 ? REFRESH_SECONDS : countdownRef.current - 1;
      setCountdown(countdownRef.current);
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  return { data, loading, error, lastUpdated, countdown, refresh: fetchData };
}

function TrainRow({ train }) {
  const minutes = train.ttnt === '0' ? '即將到站' : `${train.ttnt} 分鐘`;
  const clock = train.time ? train.time.slice(11, 16) : '';
  return (
    <View style={styles.trainRow}>
      <View style={styles.trainLeft}>
        <Text style={styles.destText}>往 {stationName(train.dest)}</Text>
        <Text style={styles.subText}>{train.plat} 號月台 · {clock} 開出</Text>
      </View>
      <Text style={[styles.minutesText, train.ttnt === '0' && styles.arrivingText]}>
        {minutes}
      </Text>
    </View>
  );
}

function DirectionSection({ title, color, trains }) {
  return (
    <View style={styles.directionCard}>
      <View style={[styles.directionHeader, { backgroundColor: color }]}>
        <Text style={styles.directionTitle}>{title}</Text>
      </View>
      {trains.length === 0 ? (
        <Text style={styles.emptyText}>暫無班次</Text>
      ) : (
        trains.map((t) => <TrainRow key={`${t.seq}-${t.time}`} train={t} />)
      )}
    </View>
  );
}

// 巴士／小巴：一條路綫一張卡，顯示頭 3 班
function RouteEtaCard({ route, dest, etas, note }) {
  return (
    <View style={styles.routeCard}>
      <View style={styles.routeCardHead}>
        <Text style={styles.routeNumber}>{route}</Text>
        <Text style={styles.routeDest}>往 {dest}</Text>
      </View>
      {note ? (
        <Text style={styles.routeNote}>{note}</Text>
      ) : (
        <View style={styles.etaRow}>
          {etas.map((e, i) => (
            <View key={i} style={styles.etaChip}>
              <Text style={[styles.etaMins, e.mins === 0 && styles.arrivingText]}>
                {formatMins(e.mins)}
              </Text>
              <Text style={styles.etaSub}>
                {e.clock}
                {e.rmk_tc ? ` · ${e.rmk_tc}` : ''}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function StatusBox({ lastUpdated, countdown, onRefresh }) {
  return (
    <View style={styles.statusBox}>
      <Text style={styles.statusText}>
        最後更新：{formatClock(lastUpdated)}　·　{countdown} 秒後自動更新
      </Text>
      <TouchableOpacity style={styles.refreshButton} onPress={onRefresh}>
        <Text style={styles.refreshButtonText}>立即更新</Text>
      </TouchableOpacity>
    </View>
  );
}

function LoadingBox({ color, text }) {
  return (
    <View style={styles.centerBox}>
      <ActivityIndicator size="large" color={color || '#111'} />
      <Text style={styles.loadingText}>{text || '載入班次中…'}</Text>
    </View>
  );
}

function ErrorBox({ error, onRetry }) {
  return (
    <View style={styles.centerBox}>
      <Text style={styles.errorText}>{error}</Text>
      <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
        <Text style={styles.retryButtonText}>再試一次</Text>
      </TouchableOpacity>
    </View>
  );
}

const FOOTER_TEXT =
  '資料來源：香港政府「資料一線通」data.gov.hk — 港鐵「下一班列車」、九巴／龍運、城巴、輕鐵及專線小巴即時到站數據。班次資料由營辦商提供，實際情況以車站顯示為準。';

// ---- 港鐵 tab：揀綫 → 揀站 → 班次板（原有邏輯不變） ----
function MtrTab() {
  const [lineCode, setLineCode] = useState('KTL');
  const [stationCode, setStationCode] = useState('KOT');
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [countdown, setCountdown] = useState(REFRESH_SECONDS);
  const countdownRef = useRef(REFRESH_SECONDS);

  const line = LINES.find((l) => l.code === lineCode);
  const station = line.stations.find((s) => s.code === stationCode);

  const fetchSchedule = useCallback(async () => {
    try {
      const data = await fetchMtrSchedule(lineCode, stationCode);
      setSchedule(data);
      setError(null);
      setLastUpdated(new Date());
    } catch (e) {
      setError(e.message || '未能取得班次資料，請檢查網絡後再試');
    } finally {
      setLoading(false);
      countdownRef.current = REFRESH_SECONDS;
      setCountdown(REFRESH_SECONDS);
    }
  }, [lineCode, stationCode]);

  // 揀咗綫／站即刻攞一次，之後每 30 秒自動更新
  useEffect(() => {
    setLoading(true);
    setSchedule(null);
    fetchSchedule();
    const timer = setInterval(fetchSchedule, REFRESH_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [fetchSchedule]);

  // 倒數顯示
  useEffect(() => {
    const tick = setInterval(() => {
      countdownRef.current = countdownRef.current <= 1 ? REFRESH_SECONDS : countdownRef.current - 1;
      setCountdown(countdownRef.current);
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  const pickLine = (code) => {
    const next = LINES.find((l) => l.code === code);
    setLineCode(code);
    setStationCode(next.stations[0].code);
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={fetchSchedule} />
      }
    >
      <Text style={styles.sectionLabel}>1 · 揀綫</Text>
      <View style={styles.chipWrap}>
        {LINES.map((l) => (
          <TouchableOpacity
            key={l.code}
            style={[
              styles.lineChip,
              { borderColor: l.color },
              lineCode === l.code && { backgroundColor: l.color },
            ]}
            onPress={() => pickLine(l.code)}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.lineChipText,
                { color: l.color },
                lineCode === l.code && styles.lineChipTextActive,
              ]}
            >
              {l.name}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.sectionLabel}>2 · 揀站（{line.name}）</Text>
      <View style={styles.chipWrap}>
        {line.stations.map((s) => (
          <TouchableOpacity
            key={s.code}
            style={[
              styles.stationChip,
              stationCode === s.code && {
                backgroundColor: line.color,
                borderColor: line.color,
              },
            ]}
            onPress={() => setStationCode(s.code)}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.stationChipText,
                stationCode === s.code && styles.stationChipTextActive,
              ]}
            >
              {s.name}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.sectionLabel}>
        3 · {station.name}站 — 下一班車
      </Text>
      {loading && !schedule ? (
        <LoadingBox color={line.color} />
      ) : error && !schedule ? (
        <ErrorBox error={error} onRetry={fetchSchedule} />
      ) : (
        <>
          <DirectionSection
            title={`往 ${line.upTerminus} 方向`}
            color={line.color}
            trains={schedule.up}
          />
          <DirectionSection
            title={`往 ${line.downTerminus} 方向`}
            color={line.color}
            trains={schedule.down}
          />
          {error ? <Text style={styles.staleNote}>更新失敗，顯示緊上一次成功嘅資料（{error}）</Text> : null}
        </>
      )}

      <StatusBox lastUpdated={lastUpdated} countdown={countdown} onRefresh={fetchSchedule} />
      <Text style={styles.footer}>{FOOTER_TEXT}</Text>
    </ScrollView>
  );
}

// ---- 附近 tab 嘅班次板 ----
function MtrNearbyBoard({ station }) {
  const lineCodes = station.lines;
  const { data, loading, error, lastUpdated, countdown, refresh } = useAutoRefresh(
    async () => {
      const out = [];
      for (const lc of lineCodes) {
        out.push({ lineCode: lc, schedule: await fetchMtrSchedule(lc, station.code) });
      }
      return out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [station.code, lineCodes.join(',')],
  );
  if (loading && !data) return <LoadingBox />;
  if (error && !data) return <ErrorBox error={error} onRetry={refresh} />;
  return (
    <View>
      {data.map(({ lineCode, schedule }) => {
        const line = LINES.find((l) => l.code === lineCode);
        return (
          <View key={lineCode}>
            <Text style={styles.boardLineLabel}>{line.name}</Text>
            <DirectionSection
              title={`往 ${line.upTerminus} 方向`}
              color={line.color}
              trains={schedule.up}
            />
            <DirectionSection
              title={`往 ${line.downTerminus} 方向`}
              color={line.color}
              trains={schedule.down}
            />
          </View>
        );
      })}
      {error ? <Text style={styles.staleNote}>更新失敗，顯示緊上一次成功嘅資料（{error}）</Text> : null}
      <StatusBox lastUpdated={lastUpdated} countdown={countdown} onRefresh={refresh} />
    </View>
  );
}

function KmbBoard({ stop }) {
  const { data, loading, error, lastUpdated, countdown, refresh } = useAutoRefresh(
    () => fetchKmbStopEta(stop.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stop.id],
  );
  if (loading && !data) return <LoadingBox color={MODE_COLOR.kmb} />;
  if (error && !data) return <ErrorBox error={error} onRetry={refresh} />;
  return (
    <View>
      {data.map((g) => (
        <RouteEtaCard
          key={`${g.route}-${g.dir}-${g.dest_tc}`}
          route={g.route}
          dest={g.dest_tc}
          etas={g.etas}
        />
      ))}
      {error ? <Text style={styles.staleNote}>更新失敗，顯示緊上一次成功嘅資料（{error}）</Text> : null}
      <StatusBox lastUpdated={lastUpdated} countdown={countdown} onRefresh={refresh} />
    </View>
  );
}

function CtbBoard({ stop }) {
  const { data, loading, error, lastUpdated, countdown, refresh } = useAutoRefresh(
    () => fetchCtbStopEta(stop.id, stop.routes),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stop.id, stop.routes.join(',')],
  );
  if (loading && !data) return <LoadingBox color={MODE_COLOR.ctb} />;
  if (error && !data) return <ErrorBox error={error} onRetry={refresh} />;
  return (
    <View>
      {data.map((g) => (
        <RouteEtaCard
          key={`${g.route}-${g.dir}-${g.dest_tc}`}
          route={g.route}
          dest={g.dest_tc}
          etas={g.etas}
        />
      ))}
      {error ? <Text style={styles.staleNote}>更新失敗，顯示緊上一次成功嘅資料（{error}）</Text> : null}
      <StatusBox lastUpdated={lastUpdated} countdown={countdown} onRefresh={refresh} />
    </View>
  );
}

function LrtBoard({ stop }) {
  const { data, loading, error, lastUpdated, countdown, refresh } = useAutoRefresh(
    () => fetchLrtSchedule(stop.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stop.id],
  );
  if (loading && !data) return <LoadingBox color={MODE_COLOR.lrt} />;
  if (error && !data) return <ErrorBox error={error} onRetry={refresh} />;
  return (
    <View>
      {data.map((p) => (
        <View key={p.platform_id} style={styles.directionCard}>
          <View style={[styles.directionHeader, { backgroundColor: MODE_COLOR.lrt }]}>
            <Text style={styles.directionTitle}>{p.platform_id} 號月台</Text>
          </View>
          {p.routes.length === 0 ? (
            <Text style={styles.emptyText}>暫無班次</Text>
          ) : (
            p.routes.map((r, i) => (
              <View key={`${r.route_no}-${i}`} style={styles.trainRow}>
                <View style={styles.trainLeft}>
                  <Text style={styles.destText}>
                    {r.route_no} 號綫　往 {r.dest_ch}
                  </Text>
                  <Text style={styles.subText}>{r.time_en || ''}</Text>
                </View>
                <Text style={styles.minutesText}>{r.time_ch}</Text>
              </View>
            ))
          )}
        </View>
      ))}
      {error ? <Text style={styles.staleNote}>更新失敗，顯示緊上一次成功嘅資料（{error}）</Text> : null}
      <StatusBox lastUpdated={lastUpdated} countdown={countdown} onRefresh={refresh} />
    </View>
  );
}

function GmbBoard({ stop }) {
  const { data, loading, error, lastUpdated, countdown, refresh } = useAutoRefresh(
    () => fetchGmbStopEta(stop),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stop.stop_id],
  );
  if (loading && !data) return <LoadingBox color={MODE_COLOR.gmb} />;
  if (error && !data) return <ErrorBox error={error} onRetry={refresh} />;
  return (
    <View>
      {data.map((g, i) => (
        <RouteEtaCard
          key={`${g.route_code}-${g.dest_tc}-${i}`}
          route={`${g.route_code} 號`}
          dest={g.dest_tc}
          etas={g.etas}
          note={g.disabled ? '呢班車暫停服務' : null}
        />
      ))}
      {error ? <Text style={styles.staleNote}>更新失敗，顯示緊上一次成功嘅資料（{error}）</Text> : null}
      <StatusBox lastUpdated={lastUpdated} countdown={countdown} onRefresh={refresh} />
    </View>
  );
}

// 按車站種類揀啱嘅班次板（附近 tab 同自選 tab 共用）
function StopBoard({ stop }) {
  if (stop.kind === 'mtr') return <MtrNearbyBoard station={stop} />;
  if (stop.kind === 'kmb') return <KmbBoard stop={stop} />;
  if (stop.kind === 'ctb') return <CtbBoard stop={stop} />;
  if (stop.kind === 'lrt') return <LrtBoard stop={stop} />;
  return <GmbBoard stop={stop} />;
}

function nearbySub(item) {
  if (item.kind === 'mtr') return item.lines.map(lineName).join(' · ');
  if (item.kind === 'lrt') {
    return `路綫 ${[...new Set(item.routes)].join(' · ')}`;
  }
  if (item.kind === 'gmb') {
    const codes = [...new Set(item.routes.map((r) => r.route_code))];
    return `${codes.slice(0, 4).join(' · ')} 號小巴${codes.length > 4 ? ` 等 ${codes.length} 條綫` : ''}`;
  }
  return `${item.routes.slice(0, 4).join(' · ')}${item.routes.length > 4 ? ` 等 ${item.routes.length} 條綫` : ''}`;
}

function NearbyRow({ item, pinned, onPress, onTogglePin }) {
  const color = MODE_COLOR[item.kind];
  return (
    <View style={styles.nearbyRow}>
      <TouchableOpacity style={styles.nearbyMain} onPress={onPress} activeOpacity={0.7}>
        <View style={[styles.modeBadge, { backgroundColor: color }]}>
          <Text style={styles.modeBadgeText}>{MODE_LABEL[item.kind]}</Text>
        </View>
        <View style={styles.nearbyMiddle}>
          <Text style={styles.nearbyName}>{item.name}</Text>
          <Text style={styles.nearbySub}>{nearbySub(item)}</Text>
        </View>
        <Text style={styles.nearbyDistance}>{formatDistance(item.distance)}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.pinButton, pinned && styles.pinButtonPinned]}
        onPress={onTogglePin}
        activeOpacity={0.7}
      >
        <Text style={[styles.pinText, pinned && styles.pinTextActive]}>📌</Text>
      </TouchableOpacity>
    </View>
  );
}

// ---- 附近 tab ----
function NearbyTab({ location, locState, locError, onRequestLocation, onDemoLocation, pinned, onTogglePin, pinLimitHit }) {
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');

  // 500 米內嘅站：平時顯示頭 20 個；搜尋路綫編號嗰陣用成個池（100 個）嚟篩，
  // 等唔會因為排第 21 個而搵唔到。
  const nearbyAll = useMemo(
    () => (location ? findNearby(location.lat, location.lng, 500, 100) : []),
    [location],
  );
  const nearby = nearbyAll.slice(0, 20);
  const fallback = useMemo(
    () =>
      location && nearbyAll.length === 0
        ? findNearby(location.lat, location.lng, 2000, 5)
        : [],
    [location, nearbyAll.length],
  );

  // 搜尋嗰陣只睇 500 米池；唔搜尋就照舊顯示 nearby／fallback。
  const routeQuery = query.trim().toUpperCase();
  const displayList = routeQuery
    ? nearbyAll.filter((item) => matchesRoute(item, routeQuery))
    : (nearby.length ? nearby : fallback);

  if (!location) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.centerBox}>
          <Text style={styles.nearbyPrompt}>
            攞你嘅位置，搵 500 米內嘅港鐵站、巴士站、小巴站同輕鐵站。
          </Text>
          {locError ? <Text style={styles.errorText}>{locError}</Text> : null}
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={onRequestLocation}
            activeOpacity={0.7}
          >
            <Text style={styles.primaryButtonText}>
              {locState === 'loading' ? '定位中…' : '搵我附近嘅車站'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={onDemoLocation}
            activeOpacity={0.7}
          >
            <Text style={styles.secondaryButtonText}>唔想分享位置？試下九龍塘</Text>
          </TouchableOpacity>
          <Text style={styles.hintText}>
            位置只係用嚟計距離，唔會傳送去任何伺服器。
          </Text>
        </View>
        <Text style={styles.footer}>{FOOTER_TEXT}</Text>
      </ScrollView>
    );
  }

  if (selected) {
    const color = MODE_COLOR[selected.kind];
    const selectedPinned = isPinned(pinned, selected);
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <TouchableOpacity onPress={() => setSelected(null)} activeOpacity={0.7}>
          <Text style={styles.backLink}>‹ 返回附近車站</Text>
        </TouchableOpacity>
        <View style={styles.detailHead}>
          <View style={[styles.modeBadge, { backgroundColor: color }]}>
            <Text style={styles.modeBadgeText}>{MODE_LABEL[selected.kind]}</Text>
          </View>
          <View style={styles.nearbyMiddle}>
            <Text style={styles.detailName}>{selected.name}</Text>
            <Text style={styles.nearbySub}>
              {nearbySub(selected)} · {formatDistance(selected.distance)}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.pinButton, selectedPinned && styles.pinButtonPinned]}
            onPress={() => onTogglePin(selected)}
            activeOpacity={0.7}
          >
            <Text style={[styles.pinText, selectedPinned && styles.pinTextActive]}>📌</Text>
          </TouchableOpacity>
        </View>
        {pinLimitHit ? (
          <Text style={styles.limitNote}>最多 pin 30 個 — 刪走一個自選車站先可以再 pin。</Text>
        ) : null}
        <StopBoard stop={selected} />
        <Text style={styles.footer}>{FOOTER_TEXT}</Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.locationBar}>
        <View style={styles.locationLeft}>
          <Text style={styles.locationText}>
            📍 {location.label || '你嘅位置'}
          </Text>
          {location.accuracy != null && location.timestamp ? (
            <Text style={styles.locationSub}>
              準確度 ±{Math.round(location.accuracy)} 米 · {formatClock(new Date(location.timestamp))}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={onRequestLocation}
          disabled={locState === 'loading'}
          activeOpacity={0.7}
        >
          <Text style={styles.relocateText}>
            {locState === 'loading' ? '定位中…' : '重新定位'}
          </Text>
        </TouchableOpacity>
      </View>
      {locError ? <Text style={styles.locErrorText}>{locError}</Text> : null}
      {pinLimitHit ? (
        <Text style={styles.limitNote}>最多 pin 30 個 — 刪走一個自選車站先可以再 pin。</Text>
      ) : null}
      <View style={styles.searchBox}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="輸入巴士路線編號，例如 63X"
          placeholderTextColor="#999"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        {query.length > 0 ? (
          <TouchableOpacity onPress={() => setQuery('')} activeOpacity={0.7}>
            <Text style={styles.searchClear}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {routeQuery ? (
        <Text style={styles.searchCount}>搵到 {displayList.length} 個站</Text>
      ) : null}
      {!routeQuery && nearby.length === 0 && fallback.length > 0 ? (
        <Text style={styles.fallbackNote}>500 米內冇車站，顯示 2 公里內最近嘅：</Text>
      ) : null}
      {routeQuery && displayList.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>附近 500 米內搵唔到行駛 {routeQuery} 嘅車站。</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => setQuery('')}>
            <Text style={styles.secondaryButtonText}>清除搜尋</Text>
          </TouchableOpacity>
        </View>
      ) : displayList.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>附近 2 公里內都搵唔到車站。</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={onDemoLocation}>
            <Text style={styles.secondaryButtonText}>試下九龍塘</Text>
          </TouchableOpacity>
        </View>
      ) : (
        displayList.map((item) => (
          <NearbyRow
            key={`${item.kind}-${item.id}`}
            item={item}
            pinned={isPinned(pinned, item)}
            onPress={() => setSelected(item)}
            onTogglePin={() => onTogglePin(item)}
          />
        ))
      )}
      <Text style={styles.footer}>{FOOTER_TEXT}</Text>
    </ScrollView>
  );
}

// ---- 自選 tab：pinned 嘅車站，accordion 式展開班次板，按儲存次序排，可以調位 ----
// 距離係 pin 嗰陣嘅數，之後可能過時，所以呢個 tab 唔顯示距離。
function FavoritesTab({ pinned, onDelete, onMove }) {
  // 預設全部展開
  const [expandedKeys, setExpandedKeys] = useState(() => new Set(pinned.map(pinKey)));
  const prevKeysRef = useRef(new Set(pinned.map(pinKey)));

  // 新 pin 嘅站預設展開；刪咗嘅站由展開集合移除。
  // 用 ref 記住上一次嘅 keys，咁用戶手動收起咗嘅行唔會因為其他改動而重新展開。
  useEffect(() => {
    const prevKeys = prevKeysRef.current;
    const nowKeys = new Set(pinned.map(pinKey));
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      for (const k of nowKeys) if (!prevKeys.has(k)) next.add(k);
      for (const k of [...next]) if (!nowKeys.has(k)) next.delete(k);
      return next;
    });
    prevKeysRef.current = nowKeys;
  }, [pinned]);

  const toggleExpand = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const expandAll = () => setExpandedKeys(new Set(pinned.map(pinKey)));
  const collapseAll = () => setExpandedKeys(new Set());

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      {pinned.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={styles.nearbyPrompt}>
            未有自選車站。喺「附近」撳車站右邊嘅 📌，就可以將佢加到呢度。
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.favToolbar}>
            <TouchableOpacity style={styles.toolButton} onPress={expandAll} activeOpacity={0.7}>
              <Text style={styles.toolButtonText}>全部展開</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.toolButton} onPress={collapseAll} activeOpacity={0.7}>
              <Text style={styles.toolButtonText}>全部收起</Text>
            </TouchableOpacity>
          </View>
          {pinned.map((item, index) => {
            const color = MODE_COLOR[item.kind];
            const key = pinKey(item);
            const expanded = expandedKeys.has(key);
            return (
              <View key={key} style={styles.favCard}>
                <View style={styles.favHeader}>
                  <TouchableOpacity
                    style={styles.nearbyMain}
                    onPress={() => toggleExpand(key)}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.modeBadge, { backgroundColor: color }]}>
                      <Text style={styles.modeBadgeText}>{MODE_LABEL[item.kind]}</Text>
                    </View>
                    <View style={styles.nearbyMiddle}>
                      <Text style={styles.nearbyName}>{item.name}</Text>
                      <Text style={styles.nearbySub}>{nearbySub(item)}</Text>
                    </View>
                    <Text style={styles.chevron}>{expanded ? '▾' : '▸'}</Text>
                  </TouchableOpacity>
                  <View style={styles.favButtons}>
                    <TouchableOpacity
                      style={styles.moveButton}
                      onPress={() => onMove(index, -1)}
                      disabled={index === 0}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.moveText, index === 0 && styles.moveTextDisabled]}>↑</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.moveButton}
                      onPress={() => onMove(index, 1)}
                      disabled={index === pinned.length - 1}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.moveText, index === pinned.length - 1 && styles.moveTextDisabled]}>↓</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => onDelete(item)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.deleteText}>🗑️</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {expanded ? (
                  <View style={styles.favBoard}>
                    <StopBoard stop={item} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </>
      )}
      <Text style={styles.footer}>{FOOTER_TEXT}</Text>
    </ScrollView>
  );
}

// ---- 主程式：附近 + 自選 tab（港鐵 tab 用 SHOW_MTR_TAB 隱藏咗） ----
export default function App() {
  // tab 係 null 代表 pinned 未 load 完 — 等 load 完先決定預設 tab：
  // 有自選就去自選，冇就去附近，咁開 app 唔會見到 tab 閃一下。
  const [tab, setTab] = useState(null);
  const [location, setLocation] = useState(null);
  const [locState, setLocState] = useState('idle');
  const [locError, setLocError] = useState(null);
  const [pinned, setPinned] = useState([]);
  const [pinLimitHit, setPinLimitHit] = useState(false);
  const pinLimitTimer = useRef(null);

  useEffect(() => {
    loadPinned().then((list) => {
      setPinned(list);
      setTab(list.length > 0 ? 'favorites' : 'nearby');
    });
  }, []);

  useEffect(
    () => () => {
      if (pinLimitTimer.current) clearTimeout(pinLimitTimer.current);
    },
    [],
  );

  const togglePin = useCallback(
    (item) => {
      if (isPinned(pinned, item)) {
        const next = removePin(pinned, item);
        setPinned(next);
        savePinned(next);
        setPinLimitHit(false);
      } else if (pinned.length >= MAX_PINS) {
        setPinLimitHit(true);
        if (pinLimitTimer.current) clearTimeout(pinLimitTimer.current);
        pinLimitTimer.current = setTimeout(() => setPinLimitHit(false), 5000);
      } else {
        const next = addPin(pinned, item);
        setPinned(next);
        savePinned(next);
        setPinLimitHit(false);
      }
    },
    [pinned],
  );

  const movePinned = useCallback(async (index, dir) => {
    setPinned((prev) => {
      const next = movePin(prev, index, dir);
      if (next === prev) return prev;
      savePinned(next);
      return next;
    });
  }, []);

  // SDK 58 嘅 getCurrentPositionAsync 冇 timeout option，所以用 Promise.race
  // 自己加 10 秒上限：超時就報錯、保留舊列表，唔會撳完掣完全冇反應。
  // 用 Accuracy.High（誤差約 10 米）等重新定位準啲；準確度同時間一齊存起，
  // 等用戶睇得出個位置係咪新鮮（地下／室內攞到舊位置嗰陣好重要）。
  const requestLocation = useCallback(async () => {
    setLocState('loading');
    setLocError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocState('denied');
        setLocError('未授權定位。撳「再試一次」授權，或者用試用位置。');
        return;
      }
      let timeoutId;
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error('定位超時（10 秒），請去空曠地方再試，或者用試用位置。')),
          10000,
        );
      });
      let pos;
      try {
        pos = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          timeout,
        ]);
      } finally {
        clearTimeout(timeoutId);
      }
      setLocation({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        label: '你嘅位置',
        accuracy: pos.coords.accuracy,
        timestamp: pos.timestamp,
      });
      setLocState('ok');
    } catch (e) {
      setLocState('error');
      setLocError(e.message || '攞唔到位置，請檢查定位設定後再試。');
    }
  }, []);

  const useDemoLocation = useCallback(() => {
    setLocation(DEMO_LOCATION);
    setLocState('ok');
    setLocError(null);
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>下一班車</Text>
        <Text style={styles.subtitle}>港鐵 · 巴士 · 小巴 · 輕鐵 — 即時到站，每 30 秒自動更新</Text>
      </View>
      {tab === null ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#111" />
          <Text style={styles.loadingText}>載入中…</Text>
        </View>
      ) : (
        <>
      <View style={styles.tabBar}>
        {SHOW_MTR_TAB ? (
          <TouchableOpacity
            style={[styles.tab, tab === 'mtr' && styles.tabActive]}
            onPress={() => setTab('mtr')}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabText, tab === 'mtr' && styles.tabTextActive]}>港鐵</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.tab, tab === 'nearby' && styles.tabActive]}
          onPress={() => setTab('nearby')}
          activeOpacity={0.7}
        >
          <Text style={[styles.tabText, tab === 'nearby' && styles.tabTextActive]}>附近</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, tab === 'favorites' && styles.tabActive]}
          onPress={() => setTab('favorites')}
          activeOpacity={0.7}
        >
          <Text style={[styles.tabText, tab === 'favorites' && styles.tabTextActive]}>自選</Text>
        </TouchableOpacity>
      </View>
      {tab === 'mtr' && SHOW_MTR_TAB ? (
        <MtrTab />
      ) : tab === 'favorites' ? (
        <FavoritesTab pinned={pinned} onDelete={togglePin} onMove={movePinned} />
      ) : (
        <NearbyTab
          location={location}
          locState={locState}
          locError={locError}
          onRequestLocation={requestLocation}
          onDemoLocation={useDemoLocation}
          pinned={pinned}
          onTogglePin={togglePin}
          pinLimitHit={pinLimitHit}
        />
      )}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F2F2F2' },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  header: { paddingHorizontal: 16, paddingTop: 8 },
  title: { fontSize: 28, fontWeight: 'bold', color: '#111' },
  subtitle: { fontSize: 14, color: '#666', marginTop: 4 },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: '#E4E4E4',
    borderRadius: 10,
    padding: 3,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabActive: { backgroundColor: '#fff' },
  tabText: { fontSize: 17, fontWeight: 'bold', color: '#666' },
  tabTextActive: { color: '#111' },
  sectionLabel: { fontSize: 17, fontWeight: 'bold', color: '#333', marginTop: 12, marginBottom: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  lineChip: {
    borderWidth: 2,
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: '#fff',
  },
  lineChipText: { fontSize: 17, fontWeight: 'bold' },
  lineChipTextActive: { color: '#fff' },
  stationChip: {
    borderWidth: 1.5,
    borderColor: '#CCC',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#fff',
    minWidth: 72,
    alignItems: 'center',
  },
  stationChipText: { fontSize: 17, color: '#333' },
  stationChipTextActive: { color: '#fff', fontWeight: 'bold' },
  directionCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
  },
  directionHeader: { paddingVertical: 10, paddingHorizontal: 14 },
  directionTitle: { fontSize: 18, fontWeight: 'bold', color: '#fff' },
  boardLineLabel: { fontSize: 17, fontWeight: 'bold', color: '#333', marginBottom: 8, marginTop: 4 },
  trainRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderTopWidth: 1,
    borderTopColor: '#EEE',
  },
  trainLeft: { flex: 1 },
  destText: { fontSize: 19, fontWeight: 'bold', color: '#111' },
  subText: { fontSize: 14, color: '#888', marginTop: 3 },
  minutesText: { fontSize: 26, fontWeight: 'bold', color: '#111' },
  arrivingText: { color: '#D43D2A' },
  emptyText: { fontSize: 16, color: '#888', padding: 16 },
  centerBox: { alignItems: 'center', paddingVertical: 32 },
  loadingText: { fontSize: 16, color: '#666', marginTop: 12 },
  errorText: { fontSize: 16, color: '#D43D2A', textAlign: 'center', lineHeight: 24 },
  retryButton: {
    marginTop: 16,
    backgroundColor: '#111',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  retryButtonText: { fontSize: 17, fontWeight: 'bold', color: '#fff' },
  staleNote: { fontSize: 13, color: '#B26A00', marginBottom: 8 },
  statusBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  statusText: { fontSize: 13, color: '#888', flex: 1 },
  refreshButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#CCC',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  refreshButtonText: { fontSize: 15, fontWeight: 'bold', color: '#333' },
  footer: { fontSize: 12, color: '#999', lineHeight: 18, marginTop: 20 },
  // 附近
  nearbyPrompt: { fontSize: 17, color: '#333', textAlign: 'center', lineHeight: 26, marginBottom: 16 },
  primaryButton: {
    marginTop: 16,
    backgroundColor: '#111',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 28,
  },
  primaryButtonText: { fontSize: 18, fontWeight: 'bold', color: '#fff' },
  secondaryButton: {
    marginTop: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#CCC',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  secondaryButtonText: { fontSize: 16, fontWeight: 'bold', color: '#333' },
  hintText: { fontSize: 13, color: '#999', textAlign: 'center', marginTop: 16, lineHeight: 20 },
  locationBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  locationLeft: { flex: 1, marginRight: 8 },
  locationText: { fontSize: 15, color: '#333', fontWeight: 'bold' },
  locationSub: { fontSize: 13, color: '#888', marginTop: 2 },
  locErrorText: { fontSize: 14, color: '#D43D2A', lineHeight: 20, marginBottom: 8 },
  relocateText: { fontSize: 15, color: '#0070C0', fontWeight: 'bold' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 17, color: '#111', paddingVertical: 12 },
  searchClear: { fontSize: 18, color: '#888', paddingHorizontal: 6 },
  searchCount: { fontSize: 14, color: '#666', marginBottom: 8 },
  fallbackNote: { fontSize: 15, color: '#B26A00', marginBottom: 8 },
  nearbyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  modeBadge: {
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginRight: 10,
    minWidth: 58,
    alignItems: 'center',
  },
  modeBadgeText: { fontSize: 14, fontWeight: 'bold', color: '#fff' },
  nearbyMiddle: { flex: 1 },
  nearbyName: { fontSize: 18, fontWeight: 'bold', color: '#111' },
  nearbySub: { fontSize: 13, color: '#888', marginTop: 3 },
  nearbyDistance: { fontSize: 16, fontWeight: 'bold', color: '#333', marginLeft: 8 },
  nearbyMain: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  pinButton: {
    marginLeft: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  pinButtonPinned: { backgroundColor: '#FFF3C4' },
  pinText: { fontSize: 22, opacity: 0.35 },
  pinTextActive: { opacity: 1 },
  favButtons: { flexDirection: 'row', alignItems: 'center' },
  moveButton: { paddingVertical: 6, paddingHorizontal: 6 },
  moveText: { fontSize: 20, fontWeight: 'bold', color: '#333' },
  moveTextDisabled: { color: '#CCC' },
  favToolbar: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  toolButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#CCC',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  toolButtonText: { fontSize: 15, fontWeight: 'bold', color: '#333' },
  favCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    marginBottom: 8,
    overflow: 'hidden',
  },
  favHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 12 },
  favBoard: {
    backgroundColor: '#F2F2F2',
    borderTopWidth: 1,
    borderTopColor: '#EEE',
    padding: 12,
  },
  chevron: { fontSize: 20, color: '#888', marginLeft: 8 },
  deleteButton: { marginLeft: 4, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8 },
  deleteText: { fontSize: 20 },
  limitNote: { fontSize: 15, color: '#D43D2A', marginBottom: 8 },
  backLink: { fontSize: 16, color: '#0070C0', fontWeight: 'bold', marginBottom: 12 },
  detailHead: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  detailName: { fontSize: 20, fontWeight: 'bold', color: '#111' },
  routeCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  routeCardHead: { flexDirection: 'row', alignItems: 'baseline' },
  routeNumber: { fontSize: 22, fontWeight: 'bold', color: '#111', marginRight: 10 },
  routeDest: { fontSize: 16, color: '#333', flex: 1 },
  routeNote: { fontSize: 15, color: '#888', marginTop: 8 },
  etaRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  etaChip: {
    flex: 1,
    backgroundColor: '#F2F2F2',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  etaMins: { fontSize: 19, fontWeight: 'bold', color: '#111' },
  etaSub: { fontSize: 12, color: '#888', marginTop: 2 },
});
