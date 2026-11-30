# 部署筆記 — 港鐵下一班車（web 版）

Live：https://storage.googleapis.com/mtr-next-train/index.html

## Hosting

- Google Cloud Storage bucket `mtr-next-train`，region `us-central1`
- Project：My First Project（`project-28e2883e-fdf5-4502-9ee`）
- 免費層級：Cloud Storage Always Free（US region 5 GB storage 等），未開任何付費服務

## 部署步驟（Cloud Shell）

```bash
git clone https://github.com/kwokkc7217-netizen/mtr-next-train.git
cd mtr-next-train
npm ci
npx expo export --platform web   # 產生 dist/
gsutil mb -p project-28e2883e-fdf5-4502-9ee -l us-central1 gs://mtr-next-train
gsutil -m cp -r dist/* gs://mtr-next-train/
gsutil pap set inherited gs://mtr-next-train
gsutil iam ch allUsers:objectViewer gs://mtr-next-train
gsutil web set -m index.html gs://mtr-next-train
```

## 注意：Expo export 用絕對路徑

`npx expo export --platform web` 產生嘅 `dist/index.html` 係用絕對路徑引用 JS
（`src="/_expo/static/js/..."`），放上 bucket 之後會載入失敗、頁面空白。
上傳之前要先將 `"/` 改做 `"./`（相對路徑），例如（留意：唔好用 `s#"/#./#g` 呢種 pattern——引號會被食咗，要錨定 attribute 名）：

```bash
sed -i -e 's#src="/#src="./#g' -e 's#href="/#href="./#g' dist/index.html
```

之後先 `gsutil cp`。2026-11-30 首次部署就係咁修好嘅。

## 再部署

改完 code → `npm ci`（如有需要）→ `npx expo export --platform web` →
上面嘅 `sed` → `gsutil -m cp -r dist/* gs://mtr-next-train/`。
