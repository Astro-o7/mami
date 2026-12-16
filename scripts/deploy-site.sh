#!/usr/bin/env bash
# Puts a built site (dist/, with mami.apk in it when there is one) on Vercel and checks the
# group's address answers. Used by the website and Android workflows.
# Needs VERCEL_TOKEN; MAMI_SITE is the address to check (falls back to what Vercel prints).
set -euo pipefail
dist=${1:-dist}
if [ -z "${VERCEL_TOKEN:-}" ]; then
  echo "::notice::No VERCEL_TOKEN secret: built, not deployed (see README.md, 'Website')"
  exit 0
fi
# the folder's name is the Vercel project's name: 'mami'
dir="$RUNNER_TEMP/mami"
rm -rf "$dir" && cp -R "$dist" "$dir" && cp vercel.json "$dir/"
# the push function (api/notify.js) runs next to the site; it needs no packages
cp -R api "$dir/api" && echo '{ "private": true, "type": "module" }' > "$dir/package.json"
envs=()
if [ -n "${FIREBASE_SERVICE_ACCOUNT:-}" ]; then
  key=$(grep -s '^VITE_FIREBASE_API_KEY=' .env.production | cut -d= -f2)
  envs=(--env "FIREBASE_SERVICE_ACCOUNT=$FIREBASE_SERVICE_ACCOUNT" --env "FIREBASE_API_KEY=$key")
else
  echo "::warning::No FIREBASE_SERVICE_ACCOUNT: the site goes up without push notifications"
fi
log="$RUNNER_TEMP/vercel.log"
url=$(npx -y vercel@latest deploy "$dir" --prod --yes --token "$VERCEL_TOKEN" "${envs[@]}" 2>"$log") || { cat "$log"; exit 1; }
echo "Deployed: $url"
alias=$(sed 's/\x1b\[[0-9;]*[A-Za-z]//g' "$log" | grep -oE 'Aliased[: ]+https://[a-z0-9.-]+' | head -1 | grep -oE 'https://.*' || true)
site=${MAMI_SITE:-${alias:-$url}}
# the address can take a moment to point at the new deployment: wait until it serves this build
# (its index.html) and, when there is one, the APK
want=$(md5sum < "$dist/index.html" | cut -d' ' -f1)
for i in $(seq 1 24); do
  code=$(curl -s -o "$RUNNER_TEMP/index.html" -w '%{http_code}' "$site/")
  apk=$(curl -sI "$site/mami.apk" | tr -d '\r' | awk 'tolower($1)=="content-type:"{print $2}')
  live=$(md5sum < "$RUNNER_TEMP/index.html" | cut -d' ' -f1)
  if [ "$code" = 200 ] && [ "$live" = "$want" ] && { [ ! -f "$dist/mami.apk" ] || [ "$apk" = application/vnd.android.package-archive ]; }; then break; fi
  sleep 5
done
push=$(curl -s "$site/api/notify" | jq -r '.push // "no answer"' 2>/dev/null || echo "no answer")
echo "site $site: $code, mami.apk: ${apk:-none}, push: $push"
{
  echo "### Mami website"
  echo "- **$site** answers $code"
  echo "- Android app on the site: ${apk:-none}"
  echo "- push notifications: $push"
  echo "- this deployment: $url"
} >> "$GITHUB_STEP_SUMMARY"
[ "$code" = 200 ] || { echo "::error::$site answers $code"; exit 1; }
[ "$live" = "$want" ] || echo "::warning::$site doesn't serve this build yet"
[ -z "${FIREBASE_SERVICE_ACCOUNT:-}" ] || [ "$push" = ready ] || echo "::warning::push notifications aren't working: $push"
if [ -f "$dist/mami.apk" ] && [ "$apk" != application/vnd.android.package-archive ]; then echo "::error::$site/mami.apk isn't the app (${apk:-nothing})"; exit 1; fi
