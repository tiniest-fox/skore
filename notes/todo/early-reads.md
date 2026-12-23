# See what Node reads before a test starts

Two kinds of file reach a test before the recording hook watches, and no print names them, so
a change to one skips the test wrongly. Both were seen on Node 24.22.1 and Vitest 5.1.2:

- a file that a `--require` in Vitest's `execArgv` reads, in the worker that runs the test
  file. The hook refuses such a preload only in a process the test starts;
- a file named by `--env-file` in a Node process the test starts, which Node reads itself.

**Trigger:** a project that uses skore has either. Settled by the hook applying `loadedUnseen`
to the test file's own process, and recording each `--env-file` as an input, with
`RECORDING_FORMAT` raised.
