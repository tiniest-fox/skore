# Let a test read back what it wrote to the temp directory

A test that writes a file under a new random path in the temp directory, then reads it,
never keeps a print that holds. The write falls under the `tmpdir` assumption, but the
read is recorded as an input, and the next run's path is different. Orkestra's
`attachments.test.ts` and `http-api.test.ts` do this. The file always reruns, which is
safe. A read of a path the same test wrote earlier could be left out of its inputs.

**Trigger:** `--explain` names a temp-directory read as why a file ran, in a suite that
uses orkatest. Settled by the hook leaving such reads out, with `RECORDING_FORMAT` raised.
