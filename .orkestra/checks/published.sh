#!/bin/bash
# ---
# description: >
#   Whether this trak's merge is in the version of @tiniestfox/skore npm serves as
#   `latest`. Not yet until the branch's pull request is merged. A merge that raises the
#   version is published once its tag's staged release is approved; a merge that does not
#   is published once a later release carries it.
# asked_every_seconds: 300
# ---

# A condition runs in the trak's worktree and is handed nothing, so this finds the merge
# commit itself: the merge commit of the merged pull request from the checked-out branch.
# A release is a tag `v<version>` on main, so a commit is published when it is an ancestor
# of the tag of the version npm serves. Every failure to reach git, GitHub or npm exits 1,
# "not yet": an outage is not an answer.
set -uo pipefail

PACKAGE=@tiniestfox/skore

branch=$(git symbolic-ref --quiet --short HEAD) || exit 1
merge=$(gh pr list --head "$branch" --state merged --json mergeCommit \
  --jq '.[0].mergeCommit.oid // empty' 2>/dev/null) || exit 1
if [ -z "$merge" ]; then
  printf '{"detail": "The pull request from %s is not merged yet."}\n' "$branch"
  exit 1
fi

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
