#!/bin/bash
# ---
# description: >
#   Whether the merge commit is in the version of @tiniestfox/skore npm serves as
#   `latest`. A merge that raises the version is live once its tag's staged release is
#   approved; a merge that does not is live once a later release carries it.
# asked_every_seconds: 300
# ---

# $1 is the merge commit. This runs in the main checkout, which may not have fetched it yet.
# A release is a tag `v<version>` on main, so a commit is live when it is an ancestor of the
# tag of the version npm serves. Every failure to reach git or npm exits 1, "not yet": an
# outage is not an answer.
set -uo pipefail

PACKAGE=@tiniestfox/skore
merge=$1

git fetch --quiet --tags origin main || exit 1
git cat-file -e "$merge^{commit}" 2>/dev/null || exit 1

latest=$(npm view "$PACKAGE" dist-tags.latest 2>/dev/null) || exit 1
named=$(git show "$merge:packages/cli/package.json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version') || exit 1

if git merge-base --is-ancestor "$merge" "v$latest" 2>/dev/null; then
  printf '{"url": "https://www.npmjs.com/package/%s/v/%s", "version": "%s"}\n' "$PACKAGE" "$latest" "$latest"
  exit 0
fi

if [ "$named" = "$latest" ]; then
  detail="The merge leaves the version at $named, which is already released, so the next release carries it."
else
  detail="npm serves $latest. Push the tag v$named, then approve the staged version: npm stage list, then npm stage approve <id>."
fi
printf '{"version": "%s", "detail": "%s"}\n' "$latest" "$detail"
exit 1
