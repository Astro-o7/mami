#!/usr/bin/env bash
# Puts files on a release (prerelease) at this commit, without ever leaving the download page empty:
# an existing release is updated in place (files replaced, tag moved), and only a missing one is
# created. GitHub sometimes answers this repository's token with a passing 403, so every call is
# tried a few times.
#   scripts/release.sh <tag> <title> <notes> <file>...
set -uo pipefail
tag=$1 title=$2 notes=$3
shift 3
repo=${GITHUB_REPOSITORY:?}
sha=${GITHUB_SHA:?}

try() {
  for i in 1 2 3 4 5; do
    "$@" && return 0
    echo "  attempt $i failed, again in $((i * 15)) s"
    sleep $((i * 15))
  done
  return 1
}

if gh release view "$tag" >/dev/null 2>&1; then
  echo "Updating release $tag"
  try gh release upload "$tag" "$@" --clobber || exit 1
  try gh api -X PATCH "repos/$repo/git/refs/tags/$tag" -f sha="$sha" -F force=true >/dev/null || exit 1
  try gh release edit "$tag" --title "$title" --notes "$notes" --prerelease || exit 1
  # files the new build no longer has (e.g. other screenshots) go
  keep=$(for f in "$@"; do basename "$f"; done)
  gh release view "$tag" --json assets --jq '.assets[].name' | while read -r a; do
    grep -qxF "$a" <<<"$keep" || gh release delete-asset "$tag" "$a" --yes || true
  done
else
  echo "Creating release $tag"
  try gh release create "$tag" "$@" --target "$sha" --title "$title" --notes "$notes" --prerelease || exit 1
fi
echo "Release $tag: https://github.com/$repo/releases/tag/$tag" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
