#!/bin/bash
# ---
# description: >
#   Whether the merge commit is live on the site, https://skore.tiniestfox.com: live once
#   the commit its /health route reports contains the merge. Whether the merge is on npm is
#   the `published` condition.
# asked_every_seconds: 120
# ---

# $1 is the merge commit. This runs in the main checkout, which may not have fetched it yet.
# Dokploy rebuilds `site/Dockerfile` on every push to main, and the image serves the commit it
# was built from at /health, so a merge is live once that commit contains it. No answer is 1,
# "not yet": a deploy restarts the server. `unknown` is 2, giving up: an image built without
# .git never learns its commit. `DEPLOY_URL` replaces the address, to run this against a local
# container.
set -uo pipefail

url="${DEPLOY_URL:-https://skore.tiniestfox.com}"
url="${url%/}"
merge="${1:-}"

# No jq: every value printed is a URL, a sha or fixed text.
answer() {
  printf '{"url": "%s", "version": "%s", "detail": "%s"}\n' "$url" "$2" "$3"
  exit "$1"
}

[ -n "$merge" ] || answer 2 "" "deploy.sh was handed no merge commit."

health=$(curl --silent --show-error --fail --max-time 15 "$url/health") ||
  answer 1 "" "The site did not answer /health; a deploy restarts it."
live=$(sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' <<<"$health")

[ -n "$live" ] || answer 1 "" "The site's /health carries no commit."
[ "$live" != "unknown" ] ||
  answer 2 "unknown" "The site was built without .git, so no merge can be told live."

# The live commit may be newer than this clone.
if ! git cat-file -e "$live^{commit}" 2>/dev/null || ! git cat-file -e "$merge^{commit}" 2>/dev/null; then
  git fetch --quiet origin >&2 || true
fi
git cat-file -e "$merge^{commit}" 2>/dev/null ||
  answer 1 "$live" "The merge commit $merge is not in this clone after a fetch."
git cat-file -e "$live^{commit}" 2>/dev/null ||
  answer 1 "$live" "The live commit $live is not in this clone after a fetch."

git merge-base --is-ancestor "$merge" "$live" &&
  answer 0 "$live" "The site runs $live, which contains the merge."
answer 1 "$live" "The site runs $live, which does not contain the merge yet."
