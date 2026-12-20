// A mutant's identity: the smallest function around it, found by brackets alone, and where
// in it the mutant is.

import { describe, expect, it } from "vitest"
import { identityOf, offsetOf, scopeOf } from "./mutant.ts"

/** The scope around the first `target` in `text`. */
const around = (text: string, target: string): string => {
  const at = text.indexOf(target)
  return scopeOf(text, at, at + target.length).text
}

describe("a mutant's function", () => {
  it("is the smallest function around it, past statement blocks", () => {
    const text = `export function outer(a) {
  const inner = (b) => {
    if (b) {
      return b + 1
    }
  }
  for (const x of a) { use(x * 2) }
  return inner(a)
}
`
    expect(around(text, "b + 1")).toBe("(b) => {\n    if (b) {\n      return b + 1\n    }\n  }")
    expect(around(text, "x * 2")).toBe(text.slice(text.indexOf("(a)"), text.lastIndexOf("}") + 1))
  })

  it("reads a TypeScript return type, a method and a whole body", () => {
    const text = `class A {
  size(n: number): Map<string, number[]> | undefined {
    return n > 1 ? new Map() : undefined
  }
}
const f = async (x: string): Promise<string> => {
  return x.trim()
}
`
    expect(around(text, "n > 1")).toBe(
      "(n: number): Map<string, number[]> | undefined {\n    return n > 1 ? new Map() : undefined\n  }",
    )
    expect(around(text, "x.trim()")).toBe("(x: string): Promise<string> => {\n  return x.trim()\n}")
    expect(around(text, "{\n  return x.trim()\n}")).toBe(
      "(x: string): Promise<string> => {\n  return x.trim()\n}",
    )
  })

  it("is the whole file for top-level code, and where the brackets do not balance", () => {
    expect(around("export const N = 1 + 2\n", "1 + 2")).toBe("export const N = 1 + 2\n")
    expect(around("function f() { return 1 + 2 }}\n", "1 + 2")).toBe(
      "function f() { return 1 + 2 }}\n",
    )
  })
})

const mutant = (line: number, column: number, length: number) => ({
  file: "src/a.js",
  mutatorName: "ArithmeticOperator",
  replacement: "a - b",
  location: { start: { line, column }, end: { line, column: column + length } },
})

describe("a mutant's identity", () => {
  const text = "export function add(a, b) {\n  return a + b\n}\n"

  it("stays while only text outside its function moves it", () => {
    const moved = `// a comment\n\nexport const other = () => 1\n${text}`
    expect(identityOf(mutant(4, 9, 5), moved)).toBe(identityOf(mutant(1, 9, 5), text))
  })

  it("changes with its function, and is none where its location is past the text", () => {
    const edited = text.replace("return", "return  ")
    expect(identityOf(mutant(1, 11, 5), edited)).not.toBe(identityOf(mutant(1, 9, 5), text))
    expect(identityOf(mutant(9, 0, 1), text)).toBeUndefined()
    expect(offsetOf(text, 1, 2)).toBe(text.indexOf("return"))
  })
})
