# Print tests that run a shell

`bash` and `sh` are the most common reason a flow test reruns. Sealing them outright is
unsound, since a shell runs whatever its script says. A narrower rule could accept
`sh -c` and `bash -c` when the script text is in the test's code and every command in it
is itself sealed, or a script file the test made in a temp directory, which the hook
already judges by its shebang.

**Trigger:** shells are still the largest reason in `--explain` once Orkestra runs on
orkatest. Settled by the narrower rule, with `RECORDING_FORMAT` raised.
