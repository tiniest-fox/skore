#!/bin/bash
# ---
# description: >
#   Runs everything `pnpm verify` runs — formatting, types, lint, dead code and tests —
#   then `pnpm test:packed`, which builds the npm package, installs it into a project
#   of its own and runs the flow tests against that install. It runs through this
#   checkout's own skore, so a test file already proven, on this tree or by its print,
#   is skipped, and a stage that passed on this tree is not run again. It names each
#   stage as it passes, and the test stage with how many files ran; on failure it adds
#   the failing command's own complaint, and each failing test.
# timeout_seconds: 600
# ---

# **This is skore checking itself.** The stages run through `packages/cli/bin/skore.js` from
# this checkout rather than the engine's `ORKESTRA_STAGES`, so every change is also a run of
# the change. A change that breaks the runner fails here, which is the answer we want; one
# that makes it wrongly skip a file is what GitHub's `checks.yml` catches, because it runs
# plain `pnpm verify` and `pnpm test:packed` with no skore in between.
#
# skore keeps its own unit proofs and prints, under the git common directory, so every trak's
# worktree shares them. That is why this header names no `units:` and no `fingerprint:`:
# those are the engine's copy of the same records.
#
# `--seal` names the tools a test may start in a directory it made and still keep a print.
# The flow tests run `git` and `pnpm` in fixture projects they create, directly or through a
# shell, whose script the hook judges command by command. Leave one out and the test files
# that start it run on every change. `sh` is not sealed, since a sealed shell would run
# whatever its script says unseen, so `test/stages.test.ts`, whose fixtures run
# `sh ./say.sh`, runs on every changed tree.
#
# `pnpm test:packed` is a run of its own, without `--parallel`: that flag would start its
# `pnpm build` and the script that packs the build together.
set -euo pipefail

SKORE=(node packages/cli/bin/skore.js --seal git --seal pnpm)
"${SKORE[@]}" --parallel 'pnpm verify'
exec "${SKORE[@]}" 'pnpm test:packed'
