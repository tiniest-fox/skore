# Build the packages for npm

The packages run from source with Node's type stripping, which Node refuses for files
under `node_modules`. So a project can use orkatest only from a checkout. Publishing needs
an esbuild bundle of the CLI, the hook (`recording-hook.mjs`), `vitest-stage.mjs` and
`setup.mjs`, with `paths.ts` and `plugin.ts` resolving the bundled names.

**Trigger:** a project other than Orkestra wants to install orkatest. Settled by a `build`
script, a check that the bundled CLI passes the flow tests, and `RECORDING_FORMAT` rules
written into the release notes.
