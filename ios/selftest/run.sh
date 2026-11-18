#!/bin/bash
# Runs Mami's self-test (src/lib/selftest.ts) inside the real app on the iOS Simulator:
#   1. start       sign up, native plugin, jump detector Swift = TypeScript, GPS with a simulated
#                  descent at 45 km/h, the 3D map
#   2. background  another app in front for a minute while the descent goes on: no hole in the track
#   3. restart     the app killed and started again: still signed in, still recording, nothing lost,
#                  then a whole simulated ski day through the analysis and the achievements
# Usage: run.sh path/to/App.app out-folder
set -uo pipefail
APP="$1"
OUT="$2"
BUNDLE=app.mami.ski
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"

RUNTIME=$(xcrun simctl list runtimes ios -j | python3 -c 'import json,sys; r=[x for x in json.load(sys.stdin)["runtimes"] if x.get("isAvailable")]; print(r[-1]["identifier"])')
TYPE=$(xcrun simctl list devicetypes -j | python3 -c '
import json,re,sys
# a plain current iPhone ("iPhone 16"): the size most people have
plain=[x for x in json.load(sys.stdin)["devicetypes"] if re.fullmatch(r"iPhone \d+", x["name"])]
print(sorted(plain, key=lambda x: int(x["name"].split()[1]))[-1]["identifier"])')
echo "Simulator: $TYPE on $RUNTIME"
DEV=$(xcrun simctl create MamiSelfTest "$TYPE" "$RUNTIME")
xcrun simctl boot "$DEV"
xcrun simctl bootstatus "$DEV" -b >/dev/null
xcrun simctl install "$DEV" "$APP"
# what a person allows when asked: location always (precise), motion, notifications
xcrun simctl privacy "$DEV" grant location-always "$BUNDLE"
xcrun simctl privacy "$DEV" grant motion "$BUNDLE" 2>/dev/null || true
if command -v applesimutils >/dev/null; then
  applesimutils --byId "$DEV" --bundle "$BUNDLE" --setPermissions notifications=YES || true
else
  echo "applesimutils missing: the notification question may show on the screenshots"
fi

DATA=$(xcrun simctl get_app_container "$DEV" "$BUNDLE" data)
mkdir -p "$DATA/Documents"
REPORT="$DATA/Documents/selftest-report.json"
request() { echo "$1" > "$DATA/Documents/selftest-request"; }
shot() { xcrun simctl io "$DEV" screenshot "$OUT/$1.png" >/dev/null 2>&1 || true; }
wait_phase() {
  for _ in $(seq 1 "$2"); do
    if [ -f "$REPORT" ] && python3 -c "import json,sys; sys.exit(0 if json.load(open('$REPORT')).get('$1',{}).get('done') else 1)" 2>/dev/null; then
      echo "phase $1 done"
      return 0
    fi
    sleep 2
  done
  echo "phase $1 did not finish in time"
  return 1
}
launch() { xcrun simctl launch "$DEV" "$BUNDLE" | tee -a "$OUT/launches.txt"; }

# the app's own log (Capacitor prints the page's console there)
xcrun simctl spawn "$DEV" log stream --style compact --predicate 'process == "App"' > "$OUT/device.log" 2>&1 &
LOGPID=$!

# the descent down the Faschingalm piste and back up, three times, at 12.5 m/s, a fix a second
xcrun simctl location "$DEV" start --speed=12.5 --interval=1 $(cat "$HERE/route.txt") &
sleep 3

request start
launch
wait_phase start 150
shot 1-start-3d-map

# away for a minute: Settings in front while the descent goes on
xcrun simctl launch "$DEV" com.apple.Preferences >/dev/null
sleep 65
shot 2-away-settings
request background
launch
wait_phase background 60
shot 3-back

# killed, then started again
xcrun simctl terminate "$DEV" "$BUNDLE"
sleep 2
request restart
launch
wait_phase restart 150
shot 4-after-restart

kill $LOGPID 2>/dev/null
xcrun simctl location "$DEV" clear 2>/dev/null || true
cp "$REPORT" "$OUT/report.json" 2>/dev/null || echo '{}' > "$OUT/report.json"

python3 - "$OUT/report.json" <<'PY'
import json, sys
r = json.load(open(sys.argv[1]))
ok = True
for phase in ("start", "background", "restart"):
    p = r.get(phase)
    if not p:
        print(f"✗ {phase}: did not run"); ok = False; continue
    for c in p["checks"]:
        mark = "✓" if c["ok"] else "✗"
        detail = f"  {json.dumps(c.get('detail'))[:300]}" if c.get("detail") is not None else ""
        print(f"{mark} {phase}: {c['name']}{detail}")
        ok = ok and c["ok"]
print("SELF-TEST", "PASSED" if ok else "FAILED")
sys.exit(0 if ok else 1)
PY
