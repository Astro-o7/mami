<p align="center"><img src="public/icon-192.png" width="96" alt="Mami logo"></p>

<h1 align="center">mami</h1>
<p align="center"><b>Snow happy together</b> · the ski app for our group of 50 at Zettersfeld Lienz</p>

<p align="center">
  <img src="docs/login.png" width="19%"> <img src="docs/track.png" width="19%"> <img src="docs/day.png" width="19%"> <img src="docs/group.png" width="19%"> <img src="docs/achievements.png" width="19%">
</p>

---

## What's inside

| | |
|---|---|
| **⛷️ Speedometer & day tracking** | Turn it on in the morning, off in the evening (or let it auto-stop at 17:30). Live km/h, GPS-accuracy badge, ski vs. lift detection. |
| **🎯 Accurate tracking** | Doppler speed from the GPS chip fused with a Kalman filter, accuracy gating, teleport/spike rejection. Top speed only counts if it was held across two consecutive fixes, so a GPS glitch can't give you 140 km/h. Tested against simulated noisy GPS: distances within ~1%, top speed within 2 km/h. |
| **📈 Speed graph ↔ map** | Drag along the speed graph and a marker follows your exact position on the map. The track is coloured by speed, with a ⚡ flag where you were fastest. Tap any run to zoom in on it. |
| **🚡 Ski vs. lift distance** | Separate totals for km skied, km on lifts, vertical metres, runs, ski time and average speed. Lift rides are matched to the actual lift. |
| **🗺️ Live group map** | See all 50 of you on the Zettersfeld piste map: skiing (with speed), on a lift, or taking a break. Filter by status and see who's nearest. Ghost mode if you want privacy. |
| **📣 Meetups** | Pick a spot (hut, lift, your location or anywhere on the map) and a time. Everyone gets a notification and can answer 👍 Coming / ⏳ Late / 🙅 Can't. You get a reminder 10 minutes before. |
| **🆘 SOS** | One tap to call Bergrettung (140) or 112, see your coordinates, and alert the whole group with your location. |
| **🏁 Fastest on the slope** | Leaderboard per piste: who was fastest on the Osthang? Also boards for top speed, distance, vertical, runs and lift km, for the whole trip or today only. |
| **📊 Stats** | Your stats: totals, piste collection (x/15), most skied pistes, lifts ridden, per-day chart, personal records. Group stats: combined km ("x% of the drive home"), hall of fame, most popular and least explored pistes. |
| **🏆 Achievements** | 22 badges with progress rings: ski every piste, all blues/reds, the Osthang, the Rottmann ski route, 50/70/90 km/h, Early Bird, Everest (8,849 m vertical), Ski Marathon, Lift Collector… |
| **🌤️ Weather** | Current conditions and a 5-day forecast at 2,000 m, with fresh snow totals (Open-Meteo). |
| **⏱️ Race timer** | Top-to-bottom times per piste, your best times, and a crew ranking per slope by time or top speed. |
| **🏆 Recap, challenge & Wrapped** | One daily challenge for the whole crew, an end-of-day recap with crew awards (fastest, first up, last down, Pannenkoeken champion…) and a Spotify-style Holiday Wrapped story. |
| **🤖 Auto-tracking** | During ski hours Mami waits in the background and starts recording on your first lift ride; the day ends automatically at 16:15. |
| **🎬 3D replay** | Play a day back on the 3D mountain at ×60–×900, with every crew member who shared their track moving along, and a camera that follows whoever you tap. |
| **📸 Photo wall** | Snap a photo and it's shared with the crew, pinned on the map where you took it, and shows up in the recap and Wrapped. Photos are shrunk to ~50 kB in the browser and stored in Firestore, so no extra storage setup. |
| **🎲 Crew games** | Holiday bingo (4×4, most squares tick themselves from tracking), the evening vote (crash / style / MVP of the day), automatic lunch-stop detection, lift buddies (who rode the same chair) and optional airtime from the motion sensor. |
| **🧓 Speed optional** | Everyone enters a birth year when joining. Over 25, km/h, top speeds, race times and speed rankings are off by default (the Ski screen shows km and vertical instead), and none of their speed data is shared. Anyone can flip it under Me → Show speed. |
| **🔋 Battery friendly** | Standing still for 5 minutes (breakfast, lunch) puts the GPS in still mode until you move 40 m. In a pocket the app analyses every 2 min, saves only new points, shares your position every 20 s while moving, and stops streaming the crew's data; the 3D map only draws when something changes. `battery.test.ts` runs a full simulated day and enforces the budget. |
| **🇳🇱 Dutch & English** | Dutch by default, with an English switch under Me. |
| **📱 Installable** | A PWA that works offline: map tiles are cached for patchy mountain reception and writes sync later. It can also be wrapped as a native iOS/Android app for background GPS. |

## Try it right now (demo mode)

```bash
cd mami
npm install
npm run dev        # open the printed URL on your phone (same Wi-Fi) or desktop
```

With no Firebase config, Mami runs in **demo mode**. Your data stays on the device, 5 simulated friends ski around Zettersfeld, and any email works (group code `SNOWHAPPY`).
Go to **Me → Simulate a ski day** to fill in a realistic day, then explore the speed graph, map replay, stats and achievements. Remove simulated days before the trip with **Me → Remove simulated days**.

## Going live for the group (about 20 minutes)

1. Create a project at <https://console.firebase.google.com> and add a **Web app**.
2. Under **Authentication**, enable **Email/Password**.
3. Create a **Firestore** database (region `europe-west`).
4. Copy `.env.example` to `.env` and fill in the web-app config. Pick your own `VITE_GROUP_CODE`, which is what friends need to join.
5. For push notifications when the app is closed:
   - Go to **Project settings → Cloud Messaging → Web Push certificates**, generate a key and put it in `VITE_FIREBASE_VAPID_KEY`.
   - Deploy the function that sends the pushes. It needs the pay-as-you-go Blaze plan. With 50 people sharing live locations all day, expect around 80k Firestore writes a day, which comes to a few cents per day (set a €5 budget alert to be safe). The free Spark plan works for logins, stats and meetups, but caps writes at 20k/day, which live location for 50 people would exceed by mid-morning:
     ```bash
     npm i -g firebase-tools && firebase login
     firebase use --add            # select your project
     (cd functions && npm install)
     firebase deploy --only firestore:rules,functions
     ```
   Without the function, meetup alerts still show up whenever someone has Mami open.
6. Build and host:
   ```bash
   npm run build
   firebase deploy --only hosting
   ```
7. Share the URL and the group code in the group chat. On iPhone: Safari → Share → **Add to Home Screen**. On Android: Chrome → **Install app**.

`firestore.rules` makes sure only people who joined with the group code can see locations and stats.

## All-day tracking in your pocket (native app)

Browsers pause GPS when the screen locks, especially iOS Safari. The PWA works fine with the screen on ("Keep screen awake" in settings). For the real "turn it on in the morning and forget it" experience, build the native shell. The same code automatically switches to background GPS:

```bash
npm i -D @capacitor/ios @capacitor/android
npx cap add ios && npx cap add android
npm run native:sync
npx cap open ios        # or: npx cap open android
```

Then add the location permissions:

- **iOS `Info.plist`**: `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription` (e.g. "Mami tracks your ski day and shares your position with your group"), and `UIBackgroundModes` → `location`.
- **Android `AndroidManifest.xml`**: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`.

Battery: a full day of high-accuracy GPS uses roughly 25–40% on a modern phone. The 17:30 auto-stop keeps it from draining overnight.

## The Zettersfeld piste map

Lifts use the crew's own names: **Peppo** (Steinermandl), **Bidner** (Wartschenbrunn), **Fasching** (Faschingalm), **Anker** (Schoberköpfl T-bar), **Pannenkoeken** (Bidner button lift) and the Gondola. Pistes are shown only by colour and number, like the piste map; set piste-map numbers that differ from OSM in `PISTE_LABELS` in `src/data/resort.ts` (Osthang-Umfahrung is 2a). Map styles Snow, Terrain and Satellite are bundled under `public/tiles/` by the **Mami map data** GitHub workflow, which also refreshes the OSM data.


The built-in map has all 6 lifts (Zettersfeldbahn, Steinermandl, Faschingalm, Wartschenbrunn, Schoberköpfl, Biedner) and 15 named pistes from the official piste map. The **geometry is hand-drawn and approximate**, because OpenStreetMap was unreachable from the environment this was built in. Before the trip, run this once on any computer with internet:

```bash
npm run fetch-osm
```

It downloads the exact pistes and lifts from OpenStreetMap into `src/data/resort.osm.json`, which the app then uses automatically for both the map and piste detection. You can also check the real pistes in-app at any time: on the live map, the layers button cycles terrain → satellite → dark and toggles the **OpenSnowMap** piste overlay.

## How the tracking works

```
GPS fix ─▶ accuracy gate (>40 m dropped) ─▶ teleport check ─▶ Kalman filter (position + Doppler velocity)
        ─▶ tag nearest lift line (35 m) & piste (60 m) ─▶ stored in IndexedDB (survives reloads)

Day analysis:
  lift ride = near one lift line + real progress up it (trimmed to the actual ride, queue excluded)
              fallback: steady climbing > 60 m at > 0.4 m/s
  run       = everything between lift rides, split on breaks > 5 min; drop ≥ 25 m or ≥ 250 m long
  piste     = piste covered for ≥ 50% of its length (counts toward "every piste")
  distance  = moving fixes only (standing in a queue adds no GPS jitter)
  vertical  = descent with 3 m hysteresis (altitude noise doesn't add up)
```

Run `npm test` to see the engine checked against simulated ski days with realistic GPS noise.

## Brand

- **Name:** mami. **Motto:** *Snow happy together*
- **Colours:** midnight `#0A1631` / deep `#050C1E`, ice `#7CC4FF`, frost `#B9E2FF`, snow `#F4F8FF`
- **Mark:** two snow-capped Zettersfeld peaks forming an **M**, with a snow sparkle (`public/logo.svg`). Run `npm run icons` to regenerate the PNG app icons (needs Playwright).
- **Type:** Plus Jakarta Sans, ExtraBold for the numbers

## Project layout

```
src/
  data/resort.ts          lifts, pistes, POIs (auto-replaced by resort.osm.json)
  lib/tracker/            recorder (filtering), kalman, analyze (runs/lifts/pistes), sim, GPS source
  lib/backend/            Firebase + demo backends behind one interface
  lib/services.ts         tracking lifecycle, stats aggregation, achievements, meetup alerts
  lib/achievements.ts     badge definitions
  screens/                Track, DayDetail, MapScreen, Group, Stats, Me, Login
  components/             MapView (Leaflet), SpeedChart, Speedometer, MeetupForm/SOS, UI kit
functions/                push notifications for meetups & SOS
firestore.rules           group-only access
```
