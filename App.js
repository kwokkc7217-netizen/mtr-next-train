import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LINES, stationName } from './data/stations';

const API_URL = 'https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php';
const REFRESH_SECONDS = 30;

function formatClock(date) {
  if (!date) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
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

export default function App() {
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
      const res = await fetch(
        `${API_URL}?line=${lineCode}&sta=${stationCode}&lang=TC`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.status !== 1) throw new Error(json.message || 'API 暫時未能提供資料');
      const key = `${lineCode}-${stationCode}`;
      const data = json.data && json.data[key];
      if (!data) throw new Error('呢個站暫時冇班次資料');
      const clean = (list) =>
        (list || [])
          .filter((t) => t.valid === 'Y')
          .slice(0, 4);
      setSchedule({ up: clean(data.UP), down: clean(data.DOWN) });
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
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchSchedule} />
        }
      >
        <Text style={styles.title}>港鐵下一班車</Text>
        <Text style={styles.subtitle}>即時班次 · 每 30 秒自動更新</Text>

        {/* 揀綫 */}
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

        {/* 揀站 */}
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

        {/* 班次板 */}
        <Text style={styles.sectionLabel}>
          3 · {station.name}站 — 下一班車
        </Text>
        {loading && !schedule ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={line.color} />
            <Text style={styles.loadingText}>載入班次中…</Text>
          </View>
        ) : error && !schedule ? (
          <View style={styles.centerBox}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={fetchSchedule}>
              <Text style={styles.retryButtonText}>再試一次</Text>
            </TouchableOpacity>
          </View>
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

        {/* 更新狀態 */}
        <View style={styles.statusBox}>
          <Text style={styles.statusText}>
            最後更新：{formatClock(lastUpdated)}　·　{countdown} 秒後自動更新
          </Text>
          <TouchableOpacity style={styles.refreshButton} onPress={fetchSchedule}>
            <Text style={styles.refreshButtonText}>立即更新</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.footer}>
          資料來源：香港政府「資料一線通」data.gov.hk「港鐵－下一班列車」即時數據。
          班次資料由港鐵提供，實際情況以車站顯示為準。
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F2F2F2' },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  title: { fontSize: 28, fontWeight: 'bold', color: '#111' },
  subtitle: { fontSize: 15, color: '#666', marginTop: 4, marginBottom: 16 },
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
});
