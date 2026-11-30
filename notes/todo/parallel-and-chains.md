# `--parallel` starts the parts of an `&&` chain together

The pnpm resolver splits `pnpm build && node test-packed.ts` into two stages, and
`--parallel` starts consecutive stages no runner claims together. So the second part reads
what the first is still writing: `skore --parallel 'pnpm verify' 'pnpm test:packed'` fails
in `npm pack` with exit 7. Orkestra's stage runner does the same. Its chains happen to hold
only stages that do not depend on one another.

`.orkestra/checks/verify.sh` works around it by running `pnpm test:packed` in a run of its
own, without `--parallel`.

**Trigger:** a second project's chain hits this, or the workaround in `verify.sh` gets in
the way. One fix is for `--parallel` to start together only stages that came from separate
commands or separate scripts, and to keep the order inside one `&&` chain.
