# tools — 資料 crawl 腳本（2026-11-30 Phase 2 起車站庫嗰陣用過）

- `crawl-bus-stops.py` — 九巴 + 城巴：逐條綫 crawl route-stop，再逐個站攞 lat/lng，輸出 `data/stops-kmb.json`（6,744 站）同 `data/stops-ctb.json`（2,593 站）。
- `crawl-gmb-stops.py` — 綠色小巴：572 條綫 → route-stop → 逐個站攞座標，輸出 `data/stops-gmb.json`（4,775 站）。

兩個腳本都係直接打政府 open data API（data.etabus.gov.hk / rt.data.gov.hk/v2 / data.etagmb.gov.hk），唔使 key。重跑之前睇返各自開頭嘅用法註解；車站資料有變（新綫／改站）先需要重跑。
