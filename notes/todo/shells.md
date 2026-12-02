# Print tests that run a shell script file they made

The hook reads the script a test hands to `sh -c`, `bash -c`, `exec` or `shell:`, and
judges each command in it as a direct spawn. A shell script _file_ the test wrote into a
directory it made is still judged as one tool, the interpreter its `#!` line names, so
`sh ./say.sh` keeps no print unless `sh` is sealed. `test/stages.test.ts` runs on every
changed tree for this reason. The narrower rule would read the file's text, which the test
wrote, through the same lexer (`packages/core/src/recording/shell.ts`), and judge each
command in it with the file's arguments refused where the script could read them (`$1`,
`$*`, `$@`).

**Trigger:** a shell script file is still the largest reason in `--explain`, in this
repository or once Orkestra runs on skore. Settled by that rule, with `RECORDING_FORMAT`
raised.
