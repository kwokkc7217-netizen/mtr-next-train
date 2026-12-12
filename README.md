# mtr-next-train

下一班車 (Next Station), a next-departures app for Hong Kong transport. One React Native codebase for web, Android, and iOS.

Live web app: https://next.hkdailyplaces.win

Only the web version is published. The iOS and Android versions are not on the App Store or Google Play yet; they are waiting to be submitted.

## What it does

- Nearby tab: uses the phone location to list MTR, bus, minibus, and light rail stops within 500 metres, nearest first (up to 20). If there is nothing within 500 metres, it shows the nearest stops within 2 km. Each stop opens a live departure board. The list can be filtered by typing a bus route number at the top (for example `63X`); the search looks through all stops within 500 metres, not just the first 20. The location line shows the fix accuracy and time (for example `±10 m · 15:32:10`), and re-locating uses high accuracy with a 10-second timeout.
- Departure boards show the route, destination, and minutes until arrival, and refresh every 30 seconds. A train or bus due now shows as arriving soon.
- Favorites tab: pin a stop from the Nearby tab, or from a stop's detail page, and it appears here, with its departure board expanded in place. Pinned stops can be reordered or deleted. The list is capped at 30. If there is at least one pinned stop, the app opens on this tab; otherwise it opens on Nearby.
- The original MTR line-and-station picker (5 lines, 56 stations) is hidden for now (`SHOW_MTR_TAB = false` in `App.js`). The code is still there.
- If location is not shared, a Kowloon Tong demo location can be used instead.

## Data sources

All live departure data comes from Hong Kong government open data. No API key is needed.

| Mode | API |
| --- | --- |
| MTR | `rt.data.gov.hk/v1/transport/mtr/getSchedule.php` |
| KMB / Long Win | `data.etabus.gov.hk/v1/transport/kmb/stop-eta/{stop}` |
| Citybus | `rt.data.gov.hk/v2/transport/citybus/eta/CTB/{stop}/{route}` |
| Light rail | `rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule` |
| Green minibus | `data.etagmb.gov.hk/eta/route-stop/{route_id}/{stop_id}` |

Stop lists are bundled in the app (`data/`): KMB 6,744 stops, Citybus 2,593, green minibus 4,775, light rail 68, MTR 56 stations with coordinates. They were crawled from the same government APIs on 2026-11-30; the scripts are in `tools/`. Re-run them only when stops or routes change.

## Tech stack

- React Native 0.88.1, Expo SDK 58, React 19.3.0, react-native-web.
- `expo-location` for the Nearby tab. Pinned stops are stored with AsyncStorage (`pinnedStops.v1`; on web that is localStorage).
- No backend of its own. The app calls the government APIs directly from the client.

## How it runs

```mermaid
flowchart LR
    User([User]) --> Web[Web app<br/>next.hkdailyplaces.win]
    User --> Go[Expo Go<br/>exps://next.hkdailyplaces.win]
    Web --> NG[nginx + Let's Encrypt TLS<br/>GCP VM next-metro]
    Go --> NG
    NG --> Metro[Metro :8082<br/>Expo dev server]
    Web --> GOV[(Government open data APIs<br/>MTR, KMB, Citybus, GMB, LRT)]
    Go --> GOV
```

Full system design diagram: https://app.eraser.io/workspace/V8w1TpfCjr6ScyJlWrwC (the 下一班車 section of the node-notes diagram)

- The web app is served by Metro, the Expo dev server, running as a systemd service (`metro-mtr.service`, port 8082) on a Google Cloud VM (`next-metro`, e2-medium, us-central1-a, static IP 136.116.60.207). nginx terminates TLS in front of it.
- The same Metro instance serves the Expo Go bundle, so the QR link is `exps://next.hkdailyplaces.win`.
- The VM runs on Google trial credit (HK$2,353.66, valid to 2027-03-01). After that it costs about US$28 a month unless the VM is stopped.
- An older build is still sitting in a Google Cloud Storage bucket (`storage.googleapis.com/mtr-next-train`). It is not updated any more; the Metro link is the current one.

## Run it locally

```bash
npm install
npm start
```

Then press `w` for web, or scan the QR code with Expo Go (phone and computer on the same Wi-Fi). `npm run android` and `npm run ios` do the same for one platform. `npm run web` starts the web version directly.

## Limits

- Only the web version is live. iOS and Android builds exist in the same codebase but are not published to the App Store or Google Play yet.
- Underground location is not reliable. GPS does not work underground, so the phone falls back to its last known position or a Wi-Fi estimate. Tested on 2026-12-06 at Admiralty station: the Nearby list showed Tsim Sha Tsui instead. The location line shows the accuracy and time, so a stale position is visible, but it cannot be corrected underground. Re-locate after leaving the station.
- Reloading the web app shows a white screen for 1–2 seconds. Metro serves the uncompressed dev bundle with no cache. A static-export fix is planned, not done yet.
- Expo Go opens the project only when the CLI and the app sign in to the same Expo account, so the QR link works for the owner only. Share the web link, not the QR code.
- No accounts and no login. Pinned stops live only on the device that pinned them.
- Departure times come from the operators' APIs. If an API is down, that mode shows no times. What the station displays is final.
