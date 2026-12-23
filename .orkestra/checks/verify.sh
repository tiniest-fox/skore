#!/bin/bash
# ---
# description: >
#   Runs everything `pnpm verify` runs — formatting, types, lint, dead code and tests —
#   then `pnpm test:packed`, which builds the npm package, installs it into a project
#   of its own and runs the flow tests against that install, with two of the Stryker
#   flows, which `pnpm verify` runs in full. Both run through this
#   checkout's own skore, so a test file already proven, on this tree or by its print,
#   here or on another machine that syncs with `origin`, is skipped, and a stage that
#   passed on this tree is not run again; only the package is built every time. It names
#   each stage as it passes, and the test stage with how many files ran; on failure it adds
#   the failing command's own complaint, and each failing test.
# timeout_seconds: 600
# ---

# **This is skore checking itself.** Both scripts run their stages through
# `packages/cli/bin/skore.js` from this checkout rather than the engine's `ORKESTRA_STAGES`, so
# every change is also a run of the change. A change that breaks the runner fails here, which
# is the answer we want; one that makes it wrongly skip a file is what GitHub's `checks.yml`
# catches on `main`, because a push there runs `pnpm verify:full` and `pnpm test:packed:full`,
# with no skore in between, and with every Stryker flow against the package.
#
# skore keeps its own unit proofs and prints under the git common directory, which only the
# worktrees of one clone share. `--sync origin` carries them between clones and machines, as
# refs under `refs/skore/`, which are public as the repository is. That is why this header
# names no `units:` and no `fingerprint:`: those are the engine's copy of the same records.
#
# `--seal` names the tools a test may start in a directory it made and still keep a print.
# The flow tests run `git` and `pnpm` in fixture projects they create, directly or through a
# shell, whose script the hook judges command by command. Leave one out and the test files
# that start it run on every change. `sh` is not sealed, since a sealed shell would run
# whatever its script says unseen, so `test/stages.test.ts`, whose fixtures run
# `sh ./say.sh`, runs on every changed tree.
#
# `pnpm test:packed` starts skore only once `pnpm build` is done, since skore would skip the
# build on a tree it passed on, and `packages/cli/dist` is not in the tree.
set -euo pipefail

pnpm verify
exec pnpm test:packed
