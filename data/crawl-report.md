# 巴士站資料庫 crawl 報告

日期：2026-11-30。用途：mtr-next-train「附近車站」功能嘅站庫（有座標先搵到附近嘅站）。

## 成果

| 檔案 | 站數 | 大小 | 來源 |
| --- | --- | --- | --- |
| `data/stops-kmb.json` | 6,744 | 1,173,100 bytes | 九巴／龍運 `data.etabus.gov.hk/v1/transport/kmb/` |
| `data/stops-ctb.json` | 2,593 | 546,137 bytes | 城巴 `rt.data.gov.hk/v2/transport/citybus/`（留意係 **v2**，v1 會 404） |

格式（兩個檔案一樣）：`[{"id", "name_tc", "name_en", "lat", "lng", "routes": [...]}]`，
按 `id` 排序，一個站一個 entry，同一站行經嘅所有路線合併咗喺 `routes` 入面。
`lat`／`lng` 全部係數字，全部喺香港範圍內；冇一個站係冇座標／冇路線嘅。

## 方法

1. 九巴：`GET /route`（1,571 個 route／方向／班次組合）→ 每組 `GET /route-stop/{route}/{bound}/{service_type}`
   （bound 係 `O`→`outbound`、`I`→`inbound`）→ `GET /stop/{id}` 攞名＋座標。
2. 城巴：`GET /route/ctb`（408 條綫）→ 每條綫 `GET /route-stop/CTB/{route}/outbound`＋`/inbound`
   → `GET /stop/{id}` 攞名＋座標。
3. 每次最多 5 個 concurrent request；失敗／429／5xx 最多重試 3 次（每次隔 2／4／6 秒）；
   404 當冇資料，直接 skip。進度每 100／200 個存一次 checkpoint 去 `data/tmp-crawl/`，
   完成後已刪除 checkpoint。
4. 座標一定係由 API 實測返嚟，冇作過任何座標；攞唔到座標嘅站唔會入檔案。

## 驗證（2026-11-30，兩個檔案都做過）

- 站數、id 唯一、按 id 排序、每個 entry 嘅 keys 齊全、lat／lng 係數字、每站至少一條路線、冇空站名。
- Spot check（同驗證例子完全一致）：
  - 九巴 `A3ADFCDF8487ADB9`：中秀茂坪，lat 22.318856，lng 114.231353，routes `["1A"]`。
  - 城巴 `001027`：中環 (港澳碼頭)，lat 22.288274152091，lng 114.15042248053，routes 包括 `1`（共 34 條）。

## 缺口

**冇。** 兩個檔案都完整：

- 九巴 route-stop 階段：0 個 404、0 個失敗。stop 詳情階段初版有 10 個站因網絡 timeout
  失敗（`87154BA98253B43D`、`8717C0140C940AE3`、`872110C8ADA14DA1`、`8731A302A4F4C930`、
  `873B57DCAC177674`、`8748720365CEA134`、`8753A8442C2FFF53`、`87549D6B12E322E5`、
  `876057D899CE09C9`、`8761A61C8F422D4D`），全部係 `<urlopen error timed out>`，唔係冇座標；
  第二次跑已全部攞返，最終 6,744 站、0 失敗、0 跳過。
- 城巴：0 個 404、0 個失敗，2,593 站全部一次過攞齊。

## 注意事項

- 城巴站數（2,593）比當初估嘅「4,000+」少——呢個係 API 實際回傳嘅數：408 條綫 × 兩個方向
  全部成功攞返，冇任何一條綫失敗，所以檔案係齊嘅，只係估算偏高。
- 九巴同城巴嘅站 ID 係兩個獨立 namespace（九巴係 32 位 hex，城巴係 6 位數字）；
  同一個實體車站喺兩個檔案會係兩個唔同 ID 嘅 entry，app 搵「附近」嗰陣要當兩個站處理，
  或者按座標合併。
- 數據係 2026-11-30 嘅 snapshot。巴士站／路線會變，耐唔耐要重新 crawl 一次。
  重跑方法：`python3 /tmp/mtr-crawl/crawl.py kmb`／`ctb`（checkpoint 機制會跳過已完成嘅部分）。
  注意：`/tmp/mtr-crawl/crawl.py` 喺 /tmp，VM 重裝會唔見；要長期保留就搬入 repo。
