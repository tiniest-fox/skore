# Share records between a filtered and an unfiltered run

A stage's identity keeps positional file filters, so `vitest run a.test.js` keeps its
records apart from `vitest run`. That is safe and loses sharing. Dropping positional
filters needs to know which flags take a value, so a flag's value is not taken for a
filter. vitest's own `parseCLI` knows, but the CLI does not load vitest.

**Trigger:** someone runs single files through orkatest and expects the full run to skip
them. Settled by an identity without positional filters, and a release note, because a
label change discards every record kept under the old label.
