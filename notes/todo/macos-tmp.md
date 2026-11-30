# Treat `/tmp` as temp on macOS

Node's temp directory on macOS is under `/var/folders`, so a write to `/tmp` (real path
`/private/tmp`) is unsure rather than covered by the `tmpdir` assumption, and the test
keeps no print.

**Trigger:** `--explain` names a write under `/tmp` or `/private/tmp` as why a file keeps
no print. Settled by the hook treating both as temp. That loosens a rule, so raise
`RECORDING_FORMAT` with it.
