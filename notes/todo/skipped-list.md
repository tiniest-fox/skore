# Write the list of skipped files

Orkestra's `ork proofs run --skipped <dir>` writes what a run skipped. `orkatest proofs
fetch` imports the records and the ordinary run skips on them, but nothing writes that
list.

**Trigger:** a CI job needs to report or upload which test files it skipped. Settled by a
`--skipped <file>` option on the run.
