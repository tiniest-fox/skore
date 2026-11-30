# Test the `--select` tables

The `reads:`, `run:<entry>` and `held_back:` tables were ported from Orkestra without
their tests (`test/check-stages-related.test.ts` and `test/check-stages-reads.test.ts`
there).

**Trigger:** the next change to `packages/vitest/src/related.ts`. Settled by porting those
tests first.
