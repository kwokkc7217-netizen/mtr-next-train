# 座標資料報告 — MTR 車站 + 輕鐵站

完成日期：2026-11-30

## 成果

| 檔案 | 內容 | 數量 |
| --- | --- | --- |
| `stations-coords.json` | MTR 車站座標（`code` / `name_tc` / `lat` / `lng`） | 56 個站 |
| `stops-lrt.json` | 輕鐵站座標（`id` / `code` / `name_tc` / `lat` / `lng` / `routes`） | 68 個站 |

- `stations-coords.json` 覆蓋 5 條綫全部真實車站（觀塘 17、荃灣 16、港島 17、將軍澳 8、東涌 8，66 個綫站 entry，56 個 unique code）。
- `stops-lrt.json` 覆蓋官方輕鐵 CSV 全部 68 個站，`id` / `code` / 中文名 / 路綫同 CSV 逐項對過，零差異。

## 資料來源

- **主來源：Photon geocoder（photon.komoot.io）**，即 OpenStreetMap 資料，用中文站名查詢，再篩 `railway=station` / `tram_stop` / `stop` feature。
- **交叉驗證**：MTR Next Train 即時 API（驗證站碼有效）、Wikipedia「List of MTR stations」（驗證站碼）、官方輕鐵 CSV（`opendata.mtr.com.hk/data/light_rail_routes_and_stops.csv`）。
- **Overpass API 試過但用唔到**：三個 mirror（overpass-api.de、kumi.systems、private.coffee）全部 502 / timeout，相信係呢台 VM 嘅網絡問題，唔係 Overpass 本身。

## 驗證結果

- 全部座標都在香港範圍內（MTR：緯度 22.15–22.55；輕鐵：屯門／元朗一帶）。
- 每條綫相鄰車站距離檢查：KTL 最大 1.83 km、TWL 2.16 km（金鐘→尖沙咀過海）、ISL 1.39 km、TKL 3.30 km（鰂魚涌→油塘過海）、TCL 10.81 km（欣澳→東涌，沿海長距離，合理）。
- Spot check（同任務要求嘅參考點比較）：
  - 九龍塘 KOT (22.336809, 114.177245)，差約 0.32 km（站體範圍內）
  - 中環 CEN (22.281938, 114.158077)，差約 0.01 km
  - 調景嶺 TIK (22.304075, 114.25237)，差約 0.14 km
  - 輕鐵 001 屯門碼頭 (22.372498, 113.966784)，差約 0.10 km

## ⚠️ 發現：stations.js 有 4 個站碼錯誤（要改 app 嗰邊）

`data/stations.js` 入面有 4 個站碼同 MTR 官方唔啱，已經用即時 API 逐個驗證過：

| 位置 | stations.js 而家 | 正確 |
| --- | --- | --- |
| 觀塘綫 藍田 | `LTI`（API 回 status 0，無資料） | **`LAT`**（status 1） |
| 荃灣綫 荔枝角 | `LAK`（錯名：LAK 係荔景） | **`LCK`**（status 1） |
| 荃灣綫 荔景 | `LAY`（API 回 status 0，無資料） | **`LAK`**（status 1） |
| 將軍澳綫 坑口 | `HKS`（API 回 status 0，無資料） | **`HAH`**（status 1） |

影響：而家個 app 撳荃灣綫「荔景」(`LAY`)、觀塘綫「藍田」(`LTI`)、將軍澳綫「坑口」(`HKS`) 三粒掣係攞唔到班次嘅；撳荃灣綫「荔枝角」(`LAK`) 會出荔景嘅班次但寫住荔枝角。

**`stations-coords.json` 用嘅係正確站碼**（`LAT` / `LCK` / `LAK`=荔景 / `HAH`），無效嘅 `LTI` / `LAY` / `HKS` 冇收入檔案。改 stations.js 嗰 4 個位之後，兩個檔案就對得上。

## 過程中修正過嘅錯配

- 初版有 6 個站配錯咗去內地同名地方（彩虹、坑口、香港、康城、南昌、灣仔），原因係 Photon 按名長度排序揀咗短名嘅內地 feature；已逐個用 `railway=station` + 香港範圍再驗證修正。
- 太子 PRE 初版配咗去「太子湾」（22.476, 113.907），已修正做 (22.324455, 114.168302)。
- 輕鐵 市中心 280 同 天秀 520 初版配咗去河南／甘肅，已修正（市中心 22.391380, 113.974973；天秀 22.465540, 114.002963）。
- 輕鐵 山景(北/南)、大興(北/南) 四個站：CSV 個名冇空格（`山景(北)`），OSM 個名有空格（`山景 (北)`），要分開處理；兩邊月台座標已分開列出。
- 青衣 TSY：OSM 個站點 (22.358497, 114.106753) 同 Wikipedia 站中心 (22.353, 114.108) 差約 0.6 km（站體北端），保留 OSM 原點，未另行估算。
