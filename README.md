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
| **🧭 Five tabs, by use** | Ski (your live speed and today), Map (where everyone is), Rankings (podium, crowns per piste, sprints), Crew (walkie-talkie, meetups, today's feed) and Me (your days first, then trip, records and achievements, one collection open at a time). The Ski screen orders its cards by how often they're needed, and the lifts card only shows lifts with news. |
| **⛷️ Day tracking** | Waits in the background during ski hours, but only within 30 km of Zettersfeld (checked every 10 minutes from the phone's rough last known position, without the GPS; at home the GPS stays off), starts on your first lift ride and stops at 16:15 (adjustable). A Stop button in the Android notification works even when the app was killed. Live km/h, GPS state chip (resting / searching / no signal / ±accuracy), ski vs. lift detection. |
| **🎯 Honest GPS** | Where the phone reports how sure it is of its speed (the apps), the top speed shows that margin, e.g. 71 km/h ±2. Doppler speed through a Kalman filter, accuracy gating, spike rejection. Height comes from the terrain model, not GPS altitude (which wanders ±15 m). A top speed only counts if the raw positions back it up; the ones that do get a ✓. In the phone apps it also uses the speed accuracy the phone reports for each fix (iOS, Android 8+): a reading the phone itself is unsure of never becomes your top speed. Poor fixes (under trees) give no top speed rather than a wrong one. |
| **🗺️ Live crew map (2D + 3D)** | Everyone moves smoothly between updates; markers fade when someone hasn't updated for 3 min and grey out after 10. Tap someone for distance, ETA, speed and last seen, follow them, favourite them, or compare with them. Measured smooth with 50 simulated skiers (`?crew=50`). |
| **🪂 Jumps** | In the Android and iPhone apps the motion sensor switches on by itself on the Speeltuin (blue 7, Fasching to the Bidner lift) and measures airtime there, even with the screen off; off the park it stays off. A jump counts on the park at skiing speed (not on a lift, not standing). Airtime is measured; height and distance are labelled as estimates. Personal best, history per day, crew board. |
| **↪️ Turn analysis** | In the Android and iPhone apps the gyroscope and accelerometer (25 Hz) measure every turn while you ski: left or right, how long, how far you turn and how far you lean (from the extra g-force: 1.2 g ≈ 34°). The GPS backs each turn (skiing speed, not a lift). Per day and per run: carve score (0–100: lean, rhythm and symmetry), lean left vs right, symmetry, rhythm and turn size. Works with the phone in any position in a pocket. Switch: Settings → Speed. |
| **⚡ Sprints** | The steepest 300 m of each piste is a timed sprint (`segments.ts`), with its own crew board (Rankings → Sprint) and your place under the last run. Times are interpolated where you cross the start and finish lines; joining halfway gives no time. |
| **🗣️ Voice coach** | Optional (Settings): after each run, on the lift, a short spoken summary in Dutch or English: carve score, the weaker side, the hardest turn, top speed and your sprint place. Works with the screen off in the apps. |
| **🆘 Fall detection** | On by default. A hard knock (≥ 3 g, from the apps' motion sensor) at skiing speed followed by 40 s lying still asks "Are you OK?" with a 60 s countdown; with no answer the crew gets an SOS meetup with your position. Lift rides and stops on your own never trigger it. |
| **📻 Walkie-talkie** | Hold the button in the Crew tab, or the round mic button on the map, to record up to 15 s (Opus/AAC, like a WhatsApp voice note); the crew hears it straight away (or gets a notification). Tiny 8 kHz clips, kept 6 hours. Your own messages have a bin next to them: deleted for the whole crew, with a few seconds to undo. |
| **🧭 The way there** | Tap a friend on the map: the fastest way over pistes (downhill only) and lifts (up only), with a real travel time; "Show the way" draws it in yellow on the 2D and 3D map. Meetups too: tap a meetup pin (or "Show on map" in Crew) for its card with your way, the travel time and when to leave ("leave in 5 min", "~3 min late"), and draw the way there. Times are learned on the mountain: every phone measures how long each piste takes top to bottom and each lift ride and queue, shares its medians with the crew (`pace.ts`), and the planner uses the crew’s median per piste and lift, falling back to rough defaults where nobody measured yet. With speed off, only the lift times are shared. Try it from any spot in Test mode → Route. It goes around lifts the crew reported closed, counts the queue someone just stood in (for half an hour) and takes another lift when that's faster. Settings → Ski day limits it to no black or only blue; if there's no other way, the step says so. |
| **❄️ Piste reports** | On the lift after a run: "How was it?" (great, icy, slushy, moguls, busy). One tap and the crew sees "4a is icy" in today's feed. |
| **👀 Keep an eye on** | On a friend's card on the map: "Warn me if far away". Mami says so when they get more than 800 m away, or when their phone has been quiet for 15 minutes (while Mami is on screen). For parents with kids in the crew. |
| **➕ Extra (hidden by default)** | To keep Mami simple, the less used features are off until you turn them on, each with its own switch in Settings → Extra: photos (camera button, photo wall, photos on the map), piste reports, the evening vote, "Keep an eye on" and the voice coach. Off, they are gone from the screens and don't run. Anyone who had the old one-for-all switch on keeps all of them on. |
| **🎫 Your day as a lift pass** | The day overview opens with a pass: your route drawn like a piste map (each run in its piste's colour, lifts dotted), the day's numbers and the real contour lines of Zettersfeld. **Share your day** turns it into a 1080×1350 picture for WhatsApp or Instagram via the phone's share sheet; where that can't share files, the picture opens to press-and-hold. |
| **🏁 Rankings** | Podium for top speed, distance, vertical, runs, longest run, airtime, best turns (carve score from the apps' turn analysis, days with 20+ turns) and more, for today or the whole trip; tap a category for the full list and tap a person to compare. Server-side limits reject impossible numbers. |
| **👑 Crowns** | Whoever of the crew has the fastest top-to-bottom time on a piste holds its crown: a crown on that piste's badge in Rankings → Fastest per slope, and a line with how many you hold. Win one and Mami says so quietly; when someone takes yours you hear who and their time, as a notification too if the phone is in your pocket. |
| **🆚 Head to head** | You vs. one friend: every category side by side, a score, race times on the pistes you both raced and lift rides together. |
| **📰 Today in the crew** | A feed of what really happened today: first lifts, best jumps, photos, meetups and lift reports. |
| **🏆 Achievements** | 62 badges in six collections (quick hunts you can clear in one afternoon, exploring, speed, jumps, endurance, together) and four tiers, bronze, silver, gold and platinum, set for a 7-day trip on this small mountain. Tier chips count and filter what's left per tier, every medal shows its tier. Rarity shows how many in the crew have one. No badge rewards reckless skiing; speed, crown and jump badges are hidden when speed is off. |
| **📊 Your trip** | Totals, a per-day chart (km, vertical, runs), personal records with the date, best times per piste, piste collection. |
| **📣 Meetups & SOS** | Pick a spot and time; everyone can answer coming / late / can't. SOS calls Bergrettung (140) or 112 and alerts the crew with your position. |
| **⏱️ Race timer, recap, Wrapped** | Top-to-bottom times per piste, a daily challenge, the 17:00 evening recap with crew awards and votes, and a holiday Wrapped story. |
| **⚔️ Duels** | Challenge someone from "You vs …" on one piste: whoever is fastest on it today wins. They get a ping, both see the times side by side on top of the rankings, and you hear it when they go ahead. Three a day, one tap to say no. It travels in the stats you already share, and is hidden with speed off (parent view). |
| **🎬 3D replay & photos** | Replay a day on the 3D mountain with the crew; photos pinned on the map where you took them. |
| **🔒 Privacy** | Stop sharing your location at any time (ghost mode); signing out removes your dot at once. Settings → Delete my data removes everything you shared. Profiles are private to their owner. A single day can be deleted at the bottom of its day overview (with a few seconds to undo): its points, turns and jumps leave the phone, its shared track leaves the server and the rankings update. |
| **🌙 Pocket mode** | For iPhones without the app: in the web app the screen goes black and stays on (Screen Wake Lock, or a silent looping video on older iOS), so Mami keeps sharing your position live and recording your day in your pocket. Touches do nothing; hold a finger on it for 1.5 s to unlock. Tested in WebKit and Chromium (`scripts/pocket-test.mjs`, run in CI). |
| **🧓 Speed optional** | Over 25, km/h and speed rankings are off by default and no speed data is shared. Anyone can switch it on. |
| **🔋 Battery** | While recording, the day card says plainly whether the phone lasts the ski day at this rate, or around when it reaches 10%. Still mode after 5 min standing, batched saves, no crew streaming in your pocket, a 3D map that only draws on change. `battery.test.ts` enforces the budget over a simulated day. |
| **🇳🇱 Dutch & English**, light/dark theme (light on the slopes, dark in the evening), installable PWA with cached map tiles. | |

## Try it right now (demo mode)

```bash
cd mami
npm install
npm run dev        # open the printed URL on your phone (same Wi-Fi) or desktop
```

With no Firebase config, Mami runs in **demo mode**. Your data stays on the device, simulated friends ski around Zettersfeld (add `?crew=50` to the URL for a bigger crew), and any email works (group code `SNOWHAPPY`).
Go to **Me → Simulate a ski day** to fill in a realistic day, then explore the speed graph, map replay, stats and achievements. Remove simulated days before the trip with **Me → Remove simulated days**.

## Going live for the group (about 20 minutes, free)

Everything fits in Firebase's free **Spark** plan for a group of 50: live positions and the stats behind the rankings go to the **Realtime Database**, which only counts bytes (10 GB a month free; a ski week with 50 people uses roughly 1–6 GB), not reads. In Firestore every position update would be read by everyone else: millions of reads a day, far over the free 50,000. Logins, meetups, photos, votes and jumps stay in Firestore, well inside its free limits.

### Automatic setup (recommended)

The **Mami Firebase setup** workflow does steps 2–7 below by itself from one key:

1. Firebase console → ⚙️ **Project settings → Service accounts → Generate new private key** (a JSON file).
2. GitHub → **Settings → Secrets and variables → Actions → Secrets → New repository secret**:
   - `FIREBASE_SERVICE_ACCOUNT`: the whole content of that JSON file
   - `MAMI_GROUP_CODE`: the code friends join with, e.g. `ZETTERSFELD27`
3. **Actions → Mami Firebase setup → Run workflow.** It fetches the web-app configuration, switches on
   Email/Password sign-in, checks Firestore, publishes both rules files, puts the group code in both
   databases, checks from outside that nobody without the code reads anything, and commits the
   configuration as `.env.production`. Every Android, iPhone and web build after that is live.

The Realtime Database must exist first (Build → Realtime Database, `europe-west1`, locked mode). The
key can do a lot: once the setup has run, you can delete the secret (and the key under Service
accounts); run it again only to change the code or the rules.

### By hand

1. Create a project at <https://console.firebase.google.com> (Spark plan) and add a **Web app**.
2. Under **Authentication**, enable **Email/Password**.
3. Create a **Firestore** database (region `europe-west`).
4. Create a **Realtime Database** (Build → Realtime Database, location `europe-west1`, *locked mode*).
5. Copy `.env.example` to `.env.production` and fill in the web-app config, including `VITE_FIREBASE_DATABASE_URL` (shown at the top of the Realtime Database page, e.g. `https://mami-ski-default-rtdb.europe-west1.firebasedatabase.app`).
6. **Set the group code in both databases** (without it nobody can join, and nobody sees the live map):
   - Firestore: collection `config`, document `group`, string field `code`, e.g. `ZETTERSFELD27`.
   - Realtime Database: in the data view, add `config` → `code` with the same text.
   The app never contains the code; the security rules compare it on the server, and nobody can read `config` from the app.
7. Publish the security rules:
   ```bash
   npm i -g firebase-tools && firebase login
   firebase use --add            # select your project
   firebase deploy --only firestore:rules,database
   ```
8. Build and host (Firebase Hosting is free too):
   ```bash
   npm run build
   firebase deploy --only hosting
   ```
9. Share the URL and the group code in the group chat. On iPhone: Safari → Share → **Add to Home Screen**. On Android: Chrome → **Install app**, or the APK (below).

**Push notifications on the website (free).** When someone makes a meetup or sends an SOS, everyone who switched on *Settings → Alerts → Meetups and SOS* on the website gets a notification, also with Mami closed. On an iPhone this works when Mami is on the home screen (Share → Add to Home Screen, iOS 16.4+), not in a Safari tab. The sender is `api/notify.js`, a small function that runs free on Vercel next to the site (Firebase's own functions need the paid Blaze plan): the website workflow gives it the `FIREBASE_SERVICE_ACCOUNT` secret, and the deploy check shows whether push is ready. Only the maker of a fresh meetup can trigger it, once. Chrome (Android, computers) also wants the project's own key: Firebase console → Project settings → Cloud Messaging → Web Push certificates → *Generate key pair*, and save the public key as a repository *variable* (not a secret) named `VITE_FIREBASE_VAPID_KEY`: GitHub → Settings → Secrets and variables → Actions → Variables. The phone apps installed with a cable can't receive push (Apple wants a paid developer account), but their meetups do reach the web users.

`firestore.rules` and `database.rules.json` make sure only people who joined with the right code can see anything, that you can only write your own position, stats and photos, and that numbers stay physically possible (top speed ≤ 180 km/h, airtime ≤ 4 s). `npm run test:firebase` checks all of this against the Firebase emulators.

## All-day tracking in your pocket (Android app)

Browsers pause GPS when the screen locks. The Android app in `android/` keeps tracking in a foreground service, journals every fix to disk (so nothing is lost if Android kills the app) and measures jumps and turns with the motion sensors.

The **Mami Android** GitHub workflow builds the APK, runs the Java unit tests and puts it on the website and the `mami-apk` release: every night at about 03:00 (Amsterdam) when the app changed since the last release, and whenever it is started by hand. The nightly release needs the saved signing key (`MAMI_KEYSTORE_B64`, `MAMI_KEYSTORE_PASSWORD`), so that each APK installs over the previous one. Firebase config comes from the repository variables `VITE_FIREBASE_*`.

Battery: a full day of GPS uses roughly 25–40% on a modern phone. Each day's overview shows what it really cost (% per hour).

## iPhone app

`ios/` is the same app for iPhone (iOS 15 or newer), built with Capacitor around the same web code. Everything the Android app does natively has a Swift twin in `native/ios-power` (`MamiPowerPlugin.swift`, the same methods as `MamiPowerPlugin.java`):

| | iPhone |
|---|---|
| GPS in your pocket | One location manager with the `location` background mode: about one fix a second while skiing, a 40 m filter while you stand still. Every fix also goes to a journal on disk, so the track has no holes when iOS pauses the page. The blue pill in the status bar shows Mami is measuring. |
| Starting by itself | With location **Always**, Mami keeps waiting for your first lift in the background, and iOS relaunches it after it was ended in the background (significant location changes). Not after you swipe it away: iOS never relaunches a force-quit app. |
| Stop from the lock screen | A quiet notification (no sound, no banner) with a **Stop** button, updated through the day. iOS has no notification that can't be swiped away. |
| Jumps on the Speeltuin | CoreMotion at 100 Hz, switched on by itself on the park, the same detector (ported line for line; the self-test checks Swift against TypeScript on 150 random runs). |
| Turn analysis | CoreMotion device motion (gravity, acceleration, rotation) at 25 Hz while you ski, the same turn detector ported line for line (the self-test checks Swift against TypeScript on 60 random runs). |
| Battery per day | From the phone's own level; iOS reports it in 5% steps, so short days are rougher than on Android. |
| Low Power Mode | Asked to switch off when the ski day starts and back on when it ends. iOS has no link to that switch, so Mami says where it is (Control Centre). |
| Notifications | Meetups, lift news, the evening summary and SOS as local notifications while Mami runs. Push notifications with the app closed need an Apple Developer account (APNs). |

### Install it on an iPhone

The **Mami iOS app** GitHub workflow builds an unsigned `Mami.ipa`, tests it in the iOS Simulator and puts it on the `mami-ios` release: every night at about 03:30 (Amsterdam) when the app changed since the last release, and when started by hand (Actions → Mami iOS app → Run workflow).

- **Step by step in Dutch, for the group:** [docs/iphone-installeren.md](docs/iphone-installeren.md).
- **Without a paid Apple account:** install [Sideloadly](https://sideloadly.io) (Windows or Mac) or AltStore, connect the iPhone with a cable, drop `Mami.ipa` on it and sign in with your Apple ID. On the iPhone: Settings → General → VPN & Device Management → trust your Apple ID, and turn on Developer Mode (Settings → Privacy & Security) when iOS asks. A free Apple ID signs for 7 days: re-sign (Sideloadly/AltStore can do it automatically) before it expires; your data stays.
- **With an Apple Developer account (€99/year):** open `ios/App/App.xcworkspace` in Xcode, choose your team under Signing, and run it on the phone or upload it to TestFlight for the whole group (builds last 90 days, installs like a normal app).

Then open Mami, allow location **Always** and **Precise**, motion and notifications. The "Ready for your pocket" check (Settings › About) shows what's still missing.

### Developing without rebuilding all the time

Only native changes need a new iOS build; everything in `src/` is web code.

| Change | What it takes |
|---|---|
| Screens, styles, logic (`src/`) | **Live reload:** `npm run dev`, then build the app once with `MAMI_DEV_URL=http://<your computer's IP>:5173 npx cap sync ios`. The phone loads the page from your computer and updates on every save. Without a Mac: start the **Mami iOS app** workflow by hand and fill in *dev_url* (e.g. `http://192.168.1.20:5173`); it builds a live-reload IPA (as a download with the run, never as the release). Install it once; after that every save on your computer shows on the iPhone, as long as both are on the same Wi-Fi. |
| Web code into a real build | `npm run build && npx cap copy ios`, then run again in Xcode: no pod install, no clean build. |
| Swift (`native/ios-power`), `Info.plist`, `Podfile`, a new Capacitor plugin | A native build: `npx cap sync ios`, then build in Xcode (or push: the workflow runs on exactly these paths). |

`npx cap sync ios` runs `pod install` only when plugins change; avoid `pod deintegrate` and Xcode's Clean Build Folder unless something is really stuck.

### The iOS self-test

Every run of the workflow tests the real app in the iOS Simulator (`ios/selftest/run.sh` and `sync.sh`, checks in `src/lib/selftest.ts`):

- **Start:** sign up, the native plugin answers, the jump detector in Swift gives exactly the TypeScript result on 150 random runs (280 jumps), and so does the turn detector on 60 runs (~550 turns), GPS through the native location manager on a descent down the Faschingalm at 45 km/h (speed measured within 1 km/h), recording, the 3D map.
- **Background:** another app in front for a minute while the descent goes on: the track has no hole (fixes a second apart), recording continues. Then a whole simulated ski day through the analysis, records and achievements on iOS's JavaScript engine.
- **Restart:** the app killed and started again: still signed in, recording picks up, nothing of the track, the day or the achievements lost.
- **Multiplayer:** the app against the Firebase emulator signs up with the group code; a second crew member (the app's own backend under Node) sees the iPhone live and with its stats, and the iPhone sees that one.
- **Screens:** every tab photographed on an iPhone SE, a standard iPhone and a Pro Max.

The report and the screenshots are kept with each run (and with the `mami-ios` release).

## The website (Vercel, free)

The same app as a website, for iPhones (Safari → Share → **Add to Home Screen**) and for anyone who doesn't want to install anything. The **Mami website** GitHub workflow builds it and puts it on [Vercel](https://vercel.com) (Hobby plan, free):

1. On vercel.com: sign in (GitHub works), then Account Settings → **Tokens** → create one.
2. On GitHub: Settings → Secrets and variables → Actions → **New repository secret** `VERCEL_TOKEN` with that token.
3. Actions → **Mami website** → Run workflow. The first run creates the Vercel project `mami`; the address is in the run's summary.

The group's address is **https://mami-tracker.vercel.app** (added under Vercel → project mami → Settings → Domains; the workflow checks that one after each deploy).

After that the site updates by itself on every push that changes the app. A new Android build started by hand (Actions → Mami Android app → Run workflow) puts itself on the site as `/mami.apk`: Android visitors get a card "Haal de Android-app" with a download button (the app tracks with the screen off, the website can't), iPhone visitors in Safari get a tip to put Mami on their home screen. Both can be closed and stay away.

On an iPhone the website tracks only while Mami is on screen. Use **pocket mode** (the button on the Ski screen): it keeps the screen on but nearly black, so Mami keeps sharing your position and recording your day with the phone in your pocket.

## Test mode (at home, before the trip)

Settings › Try out › **Test mode**: try everything far from Zettersfeld. Nothing in it counts for your ski days, records or the crew's rankings (simulated days and demo rides stay on the phone; with the real group they're left out of the stats the crew sees).

| | |
|---|---|
| **Location** | Shares your position over the same live connection as on the slopes, at the same rhythm (every 20 s while moving, every 2 min standing still), on an ordinary street map of where you are, with everyone else who's testing. Shows the last GPS fix, how often it went out and the longest gaps, so pocket mode can be checked on an iPhone. Auto mode's wait for the first lift steps aside during the test. |
| **Speed** | Big km/h and accuracy, to compare with a car's or bike's speedometer. |
| **Battery** | Type the % at the start and the end (Android fills it in itself); Mami keeps the times and works out % per hour and what a ski day from 9 to 4 costs. |
| **Crew** | Everyone who opened Mami: when last seen, on which device (Android app, iPhone home screen, iPhone in Safari, …) and build, and whether their location came through. |
| **More** | A demo ride on Zettersfeld in real time (the crew sees your dot on the mountain map), a simulated whole day for the day screens, and a notification test. |

Tested in Chromium and WebKit with a moving GPS around Amersfoort (`scripts/testmode-test.mjs`, in CI).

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
  vertical  = from the terrain model under each fix (GPS altitude only as fallback), 3 m hysteresis
  top speed = Doppler speed, only if the raw positions over ~3 s back it up (✓ verified)
            and only from fixes whose own speed accuracy (phone apps) is within 2 m/s
```

On the map your dot is **snapped**: on a lift it sits on the lift line, on a piste a vague fix is pulled onto the piste line (the vaguer the fix, the harder; max 85%, only within 45 m). Fixes the filter throws out (e.g. ±300 m on a phone's web browser) are not drawn or shared, also in test mode. Recorded stats always use the filtered positions, never the snapped ones.

Run `npm test` to see the engine checked against simulated ski days with realistic GPS noise.

## Tests

```bash
npm test               # 75 unit and simulation tests: GPS faults, jumps, journals, battery, achievements, live map
npm run test:firebase  # 9 security-rule tests against the Firestore + Auth emulators (needs firebase-tools and Java)
npm run build          # type check + production build
```

CI (`.github/workflows/mami-checks.yml`) runs all three on every push; the Android workflow adds the Java tests for the jump detector.

## Known limitations

- **Not yet tested on real phones on a real mountain.** Everything is checked against simulated GPS and sensor data; the first ski day is the real test.
- **Background tracking and all-day jumps need the Android or iPhone app.** In a browser Mami only measures with the screen on, and jumps only in the Speeltuin.
- **The iPhone app is tested in the iOS Simulator, not yet on a real iPhone.** The simulator checks GPS, background, restart, sync, the jump detector's logic, the 3D map and the layouts; still to check on a real phone: the motion sensor itself (the simulator has none), real GPS reception in a pocket, how long iOS keeps a locked phone recording over a whole day, battery use, the Stop button on the lock screen, and Low Power Mode. Installing needs Sideloadly/AltStore (7-day signing with a free Apple ID) or a paid Apple Developer account.
- **iPhone, push with the app closed:** the iPhone app (installed with a cable) gets meetups and SOS while Mami runs; push with it closed needs a paid Apple Developer account. Free alternative: Mami's website on the home screen gets push (see Firebase above).
- **Jump height and distance are estimates** (height as if landing on flat ground, distance ±25%). Airtime itself is measured to about 0.01 s in the apps (accelerometer at 100 Hz on the Speeltuin).
- **Turn analysis is an estimate from a phone in a pocket.** Lean comes from the g-force you feel (a carved turn at 1.5 g ≈ 48°); it is the lean of your body as a whole, not the edge angle of the ski, and a bumpy piste adds noise. Rhythm, symmetry and left vs right are the more reliable parts. Tuned on simulated data: the thresholds may need adjusting after the first real day.
- **Top speed** is honest but conservative: under trees or with a poor signal you may get no top speed for that run.
- **Map geometry** comes from OpenStreetMap (`npm run fetch-osm`); check piste numbers against the official piste map.
- **Firebase must be configured** (see above), otherwise the app stays in demo mode with simulated friends. Anyone who joined before the live map moved to the Realtime Database is put on it automatically at their next sign-in.
- **Android release signing**: without the repository secrets `MAMI_KEYSTORE_B64` and `MAMI_KEYSTORE_PASSWORD`, CI signs each build with a fresh key, so a new APK won't install over the old one (uninstall first). Add a fixed keystore as those secrets before the trip so updates install in place.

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
  lib/achievements.ts     badge definitions (collections, tiers, rarity)
  lib/jumps.ts            jump checks and estimates
  lib/live.ts             live/stale/old and glide timing for the crew map
  lib/feed.ts, compare.ts crew feed and head-to-head
  screens/                Track, DayDetail, MapScreen, Group, Compare, Jumps, MyTrip, Me, Settings, Login
android/                  Capacitor shell, background GPS journal, jump sensor (JumpDetector.java)
ios/                      Capacitor iOS shell; ios/selftest: the simulator self-test
native/ios-power/         the iOS native side in Swift (MamiPowerPlugin.swift, JumpDetector.swift)
  components/             MapView (Leaflet), SpeedChart, Speedometer, MeetupForm/SOS, UI kit
api/notify.js             push for meetups & SOS (free, on Vercel next to the site)
functions/                the same as a Firebase function (needs the paid Blaze plan; not used)
firestore.rules           group-only access, identity and sanity checks
```
