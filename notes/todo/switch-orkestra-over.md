# Switch Orkestra to orkatest

Orkestra still runs its own copy of the stage runner, the recording hook and the unit
proofs, built from the host's commit. Its `notes/todo/checking-tooling-leaves-the-engine.md`
settles that they move to a package the project installs; orkatest is that package. The
steps are in `notes/2026-11/orkestra-adopts-orkatest.md`.

**Trigger:** the one Orkestra's note names — a dependency bump that crashes checks across
traks until a redeploy, or another project asking for the stage runner. Settled once a
bump of vitest or pnpm in an Orkestra branch passes that branch's own checks with no host
rebuild.
