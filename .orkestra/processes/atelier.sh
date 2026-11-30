#!/bin/bash
# ---
# description: >
#   The atelier gallery for this checkout: every study under `.atelier/`, with its
#   control panel. It reloads on any change to a design, so it never needs a restart
#   for one. `atelier dev` run while this is up prints this gallery's URL and exits.
# page: true
# ready_seconds: 60
# ---

# atelier is installed on PATH by Orkestra's tools; skore does not depend on it.
set -euo pipefail

exec atelier dev --port "$PORT"
