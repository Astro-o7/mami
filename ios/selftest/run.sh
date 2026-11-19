#!/bin/bash
# Runs Mami's self-test (src/lib/selftest.ts) inside the real app on the iOS Simulator:
#   1. start       sign up, native plugin, jump detector Swift = TypeScript, GPS with a simulated
#                  descent at 45 km/h, the 3D map
#   2. background  another app in front for a minute while the descent goes on: no hole in the
#                  track; then a whole simulated ski day through the analysis and achievements
#   3. restart     the app killed and started again: still signed in, still recording, nothing lost
#   4. tour        every screen, photographed, on this iPhone and on a small and a large one
# Usage: run.sh path/to/App.app out-folder
set -uo pipefail
APP="$1"
OUT="$2"
BUNDLE=app.mami.ski
HERE="$(cd "$(dirname "$0")" && pwd)"
TOUR=(ski map-3d map-2d crew ranks me settings)
mkdir -p "$OUT"

RUNTIME=$(xcrun simctl list runtimes ios -j | python3 -c 'import json,sys; r=[x for x in json.load(sys.stdin)["runtimes"] if x.get("isAvailable")]; print(r[-1]["identifier"])')
TYPES=$(xcrun simctl list devicetypes -j)
pick() { # the first of the given device names this Xcode knows
  python3 -c '
import json,sys
names={x["name"]:x["identifier"] for x in json.loads(sys.argv[1])["devicetypes"]}
for n in sys.argv[2:]:
    if n in names: print(names[n]); break' "$TYPES" "$@"
}
MAIN=$(python3 -c '
import json,re,sys
plain=[x for x in json.loads(sys.argv[1])["devicetypes"] if re.fullmatch(r"iPhone \d+", x["name"])]
print(sorted(plain, key=lambda x: int(x["name"].split()[1]))[-1]["identifier"])' "$TYPES")
SMALL=$(pick "iPhone SE (3rd generation)" "iPhone 16e" "iPhone 13 mini" "iPhone 12 mini")
LARGE=$(pick "iPhone 17 Pro Max" "iPhone 16 Pro Max" "iPhone 15 Pro Max")
echo "Runtime $RUNTIME; main $MAIN; small $SMALL; large $LARGE"

DEV=""
DATA=""
setup() { # $1 device type, $2 name: a fresh simulator with Mami installed and allowed what a person allows
  DEV=$(xcrun simctl create "$2" "$1" "$RUNTIME") || return 1
  xcrun simctl boot "$DEV"
  xcrun simctl bootstatus "$DEV" -b >/dev/null
  xcrun simctl install "$DEV" "$APP"
  xcrun simctl privacy "$DEV" grant location-always "$BUNDLE"
  xcrun simctl privacy "$DEV" grant motion "$BUNDLE" 2>/dev/null || true
  DATA=$(xcrun simctl get_app_container "$DEV" "$BUNDLE" data)
  mkdir -p "$DATA/Documents"
}
request() { echo "$1" > "$DATA/Documents/selftest-request"; }
shot() { xcrun simctl io "$DEV" screenshot "$OUT/$1.png" >/dev/null 2>&1 || true; }
launch() { xcrun simctl launch "$DEV" "$BUNDLE" | tee -a "$OUT/launches.txt"; }
wait_phase() {
  for _ in $(seq 1 "$2"); do
    if [ -f "$DATA/Documents/selftest-report.json" ] && python3 -c "import json,sys; sys.exit(0 if json.load(open('$DATA/Documents/selftest-report.json')).get('$1',{}).get('done') else 1)" 2>/dev/null; then
      echo "phase $1 done"
      return 0
    fi
    sleep 2
  done
  echo "phase $1 did not finish in time"
  return 1
}
tour() { # $1 file prefix: the app opens a screen and names it; we photograph it and say so
  rm -f "$DATA/Documents/selftest-tour.json"
  request tour
  for name in "${TOUR[@]}"; do
    for _ in $(seq 1 120); do
      grep -q "\"$name\"" "$DATA/Documents/selftest-tour.json" 2>/dev/null && break
      sleep 0.5
    done
    # the 3D map builds its mountain first
    if [ "$name" = map-3d ]; then sleep 9; else sleep 3; fi
    shot "$1-$name"
    request "tour-shot:$name"
  done
  wait_phase tour 30
}

# ---- the main iPhone: the full test ----
setup "$MAIN" MamiSelfTest || { echo "no simulator"; exit 1; }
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
request background
launch
wait_phase background 90
shot 2-back

# killed, then started again
xcrun simctl terminate "$DEV" "$BUNDLE"
sleep 2
request restart
launch
wait_phase restart 120
shot 3-after-restart

tour main
kill $LOGPID 2>/dev/null
xcrun simctl location "$DEV" clear 2>/dev/null || true
cp "$DATA/Documents/selftest-report.json" "$OUT/report.json" 2>/dev/null || echo '{}' > "$OUT/report.json"
xcrun simctl shutdown "$DEV" 2>/dev/null

# ---- a small and a large iPhone: every screen ----
for size in small large; do
  type=$([ $size = small ] && echo "$SMALL" || echo "$LARGE")
  [ -z "$type" ] && { echo "no $size iPhone in this Xcode"; continue; }
  setup "$type" "Mami-$size" || continue
  request tour
  launch
  tour "$size"
  xcrun simctl shutdown "$DEV" 2>/dev/null
done

python3 - "$OUT/report.json" <<'PY'
import json, sys
r = json.load(open(sys.argv[1]))
ok = True
for phase in ("start", "background", "restart", "tour"):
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
