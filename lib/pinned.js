// 自選車站：用 AsyncStorage 儲存（web 版背後就係 localStorage）。
// 存成 JSON array，入面係 findNearby 返嚟嘅完整車站 object，
// 班次板需要嘅嘢（code、lines、routes、stop_id）全部齊晒。
// 最多 pin 30 個；addPin / removePin / movePin 係純函數，方便測試。
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'pinnedStops.v1';

export const MAX_PINS = 30;

export function pinKey(item) {
  return `${item.kind}:${item.id}`;
}

export function isPinned(list, item) {
  const key = pinKey(item);
  return list.some((p) => pinKey(p) === key);
}

export function addPin(list, item) {
  if (isPinned(list, item)) return list;
  if (list.length >= MAX_PINS) return list;
  return [...list, item];
}

export function removePin(list, item) {
  const key = pinKey(item);
  return list.filter((p) => pinKey(p) !== key);
}

export function movePin(list, index, dir) {
  const next = index + dir;
  if (index < 0 || index >= list.length || next < 0 || next >= list.length) {
    return list;
  }
  const out = [...list];
  [out[index], out[next]] = [out[next], out[index]];
  return out;
}

export async function loadPinned() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function savePinned(list) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 儲存失敗唔阻礙使用
  }
}
