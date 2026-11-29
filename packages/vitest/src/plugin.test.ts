// A vitest stage's identity: what decides which files it runs and how, so a file proven
// under one configuration is not skipped under another.

import { describe, expect, it } from "vitest"
import { identityOf } from "./plugin.ts"

describe("identityOf", () => {
  it("keeps what can change a file's result, and leaves out reporters and shards", () => {
    expect(identityOf("vitest run --project unit -c other.config.ts")).toBe(
      "vitest run --project unit -c other.config.ts",
    )
    expect(identityOf("vitest run -t 'a name'")).toBe("vitest run -t 'a name'")
    expect(
      identityOf("vitest run --reporter dot --reporter=json --outputFile x.json --shard=1/2"),
    ).toBe("vitest run")
    expect(identityOf("vitest   run  --shard 2/2   --silent")).toBe("vitest run")
  })
})
