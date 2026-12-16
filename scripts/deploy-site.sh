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
log="$RUNNER_TEMP/vercel.log"
url=$(npx -y vercel@latest deploy "$dir" --prod --yes --token "$VERCEL_TOKEN" 2>"$log") || { cat "$log"; exit 1; }
echo "Deployed: $url"
alias=$(sed 's/\x1b\[[0-9;]*[A-Za-z]//g' "$log" | grep -oE 'Aliased[: ]+https://[a-z0-9.-]+' | head -1 | grep -oE 'https://.*' || true)
site=${MAMI_SITE:-${alias:-$url}}
# the alias can take a moment to point at the new deployment
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$site/")
  [ "$code" = 200 ] && break
  sleep 5
done
apk=$(curl -sI "$site/mami.apk" | tr -d '\r' | awk 'tolower($1)=="content-type:"{print $2}')
echo "site $site: $code, mami.apk: ${apk:-none}"
{
  echo "### Mami website"
  echo "- **$site** answers $code"
  echo "- Android app on the site: ${apk:-none}"
  echo "- this deployment: $url"
} >> "$GITHUB_STEP_SUMMARY"
[ "$code" = 200 ] || { echo "::error::$site answers $code"; exit 1; }
