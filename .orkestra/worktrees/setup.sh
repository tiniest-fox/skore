#!/bin/bash
# ---
# description: >
#   Installs this project's dependencies into a fresh worktree, so the `verify` check has
#   something to run against.
# timeout_seconds: 300
# reaches: local
# ---

# A worktree holds the tracked files and nothing else. `install` rather than a link to the
# main checkout's `node_modules`, because a step may change dependencies; pnpm's store makes
# the copy hardlinks.
set -euo pipefail

exec pnpm install --frozen-lockfile --prefer-offline
