# Test the store under a capped heap

Orkestra has a test that reads a large print store under a small `--max-old-space-size`
(`test/contract/passes-heap.test.ts`). It was not ported.

**Trigger:** a store large enough to matter, or a change to how `store.ts` reads prints.
Settled by porting the test.
