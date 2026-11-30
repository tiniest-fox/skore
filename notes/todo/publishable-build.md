# Build the packages for npm

The packages run from source with Node's type stripping, which Node refuses for files
under `node_modules`. So a project cannot install orkatest, from npm or from git, and can
use it only from a checkout. Publishing needs an esbuild bundle of the CLI, the hook
(`recording-hook.mjs`), `vitest-stage.mjs` and `setup.mjs`, with `paths.ts` and
`plugin.ts` resolving the bundled names.

This is the first step of `switch-orkestra-over.md`: Orkestra adopts orkatest as a dev
dependency, so its lockfile pins the runner.

**Trigger:** the trigger of `switch-orkestra-over.md`, or any other project wanting to
install orkatest. Settled by a `build` script, the flow tests run against the bundled CLI,
and the `RECORDING_FORMAT` rule written into the release notes.
