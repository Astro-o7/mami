#!/bin/bash
# Multiplayer on iOS: the app, built against the Firebase emulator on this Mac, signs up with the
# group code and records; a second crew member (src/lib/backend/ios-sync.bot.test.ts, the app's own
# backend under Node) must see it live and with stats, and the app must see that one.
# Usage: sync.sh path/to/App.app out-folder   (the emulators must already run)
set -uo pipefail
APP="$1"
OUT="$2"
BUNDLE=app.mami.ski
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
mkdir -p "$OUT"

RUNTIME=$(xcrun simctl list runtimes ios -j | python3 -c 'import json,sys; r=[x for x in json.load(sys.stdin)["runtimes"] if x.get("isAvailable")]; print(r[-1]["identifier"])')
TYPE=$(xcrun simctl list devicetypes -j | python3 -c '
import json,re,sys
plain=[x for x in json.load(sys.stdin)["devicetypes"] if re.fullmatch(r"iPhone \d+", x["name"])]
print(sorted(plain, key=lambda x: int(x["name"].split()[1]))[-1]["identifier"])')
DEV=$(xcrun simctl create MamiSync "$TYPE" "$RUNTIME")
xcrun simctl boot "$DEV"
xcrun simctl bootstatus "$DEV" -b >/dev/null
xcrun simctl install "$DEV" "$APP"
xcrun simctl privacy "$DEV" grant location-always "$BUNDLE"
DATA=$(xcrun simctl get_app_container "$DEV" "$BUNDLE" data)
mkdir -p "$DATA/Documents"
echo sync > "$DATA/Documents/selftest-request"
xcrun simctl spawn "$DEV" log stream --style compact --predicate 'process == "App"' > "$OUT/sync-device.log" 2>&1 &
LOGPID=$!
xcrun simctl location "$DEV" start --speed=12.5 --interval=1 $(cat "$HERE/route.txt") &

# the other crew member
rm -f "$OUT/bot.json" "$OUT/bot.exit"
(cd "$ROOT" && IOS_SYNC_OUT="$OUT/bot.json" npx vitest run src/lib/backend/ios-sync.bot.test.ts > "$OUT/bot.log" 2>&1; echo $? > "$OUT/bot.exit") &
for _ in $(seq 1 60); do [ -f "$OUT/bot.json" ] && break; sleep 1; done

xcrun simctl launch "$DEV" "$BUNDLE"
REPORT="$DATA/Documents/selftest-report.json"
for _ in $(seq 1 150); do
  python3 -c "import json,sys; sys.exit(0 if json.load(open('$REPORT')).get('sync',{}).get('done') else 1)" 2>/dev/null && break
  sleep 2
done
xcrun simctl io "$DEV" screenshot "$OUT/sync-map.png" >/dev/null 2>&1 || true
for _ in $(seq 1 90); do [ -f "$OUT/bot.exit" ] && break; sleep 2; done
kill $LOGPID 2>/dev/null
cp "$REPORT" "$OUT/sync-report.json" 2>/dev/null || echo '{}' > "$OUT/sync-report.json"

python3 - "$OUT/sync-report.json" "$OUT/bot.json" <<'PY'
import json, sys
app = json.load(open(sys.argv[1])).get("sync")
try:
    bot = json.load(open(sys.argv[2]))
except Exception:
    bot = {}
ok = True
if not app:
    print("✗ sync: did not run in the app"); ok = False
else:
    for c in app["checks"]:
        print(("✓" if c["ok"] else "✗"), "iPhone:", c["name"], json.dumps(c.get("detail"))[:200] if c.get("detail") is not None else "")
        ok = ok and c["ok"]
for key, name in (("iosLive", "sees the iPhone live on the mountain"), ("iosStats", "sees the iPhone's stats")):
    seen = bool(bot.get(key))
    print(("✓" if seen else "✗"), "other crew member:", name, json.dumps(bot.get(key))[:200] if seen else "")
    ok = ok and seen
print("SYNC TEST", "PASSED" if ok else "FAILED")
sys.exit(0 if ok else 1)
PY
