# `--parallel` starts the parts of an `&&` chain together

The pnpm resolver splits `pnpm build && node test-packed.ts` into two stages, and
`--parallel` starts consecutive stages no runner claims together. So the second part reads
what the first is still writing: `skore --parallel 'pnpm verify' 'pnpm test:packed'` failed
in `npm pack` with exit 7, when neither script called skore itself. Orkestra's stage runner
does the same. Its chains happen to hold only stages that do not depend on one another.

The root `test:packed` script works around it: it runs `pnpm build` before it starts skore,
which runs only the second part.

**Trigger:** a second project's chain hits this, or the workaround in `test:packed` gets
in the way. One fix is for `--parallel` to start together only stages that came from
separate commands or separate scripts, and to keep the order inside one `&&` chain.
