import { Script } from "node:vm"
import { describe, expect, it } from "vitest"
import { type Allowed, bodyOf, type Span } from "./allowance.ts"
import { type Compiles, confined } from "./confined.ts"
import { closing, endsExpression, lex } from "./lex.ts"

const OLD = `export const used = (x: number): number => x + 1
export function unused(x: number): number {
  const y = { a: \`\${x}\` }
  return x * 2 + y.a.length
}
export function other(): string {
  return "}"
}
`

/**
 * The inside of each named function's braces in `text`, as the recorder would allow it —
 * found from the brace that ends the line, since the TypeScript here has return types the
 * head reader, which reads compiled code, does not expect.
 */
const bodies = (text: string, ...names: readonly string[]): readonly Span[] =>
  names.map((name) => {
    const open = text.indexOf("{\n", text.indexOf(`function ${name}`))
    const close = closing(text, open)
    if (close === undefined) throw new Error(`no body for ${name}`)
    return [open + 1, close - 1]
  })

const allowed: Allowed = { blocks: bodies(OLD, "unused", "other"), expressions: [] }

/**
 * V8 compiling the text without running it, as the adapter's child `node --check` does.
 * A script rather than a module, so `export` is blanked and strictness asked for.
 */
const compiles: Compiles = (javascript) => {
  try {
    return (
      new Script(`"use strict";${javascript.replaceAll("export ", "       ")}`) instanceof Script
    )
  } catch {
    return false
  }
}

describe("an edit inside the body of a function never called", () => {
  it("is confined", () => {
    expect(confined(OLD, OLD.replace("x * 2", "x * 3"), allowed, compiles)).toBe(true)
  })

  it("is confined across two such functions edited at once", () => {
    const next = OLD.replace("x * 2", "x * 3").replace('return "}"', 'return "{"')
    expect(confined(OLD, next, allowed, compiles)).toBe(true)
  })

  it("is confined when it adds a line", () => {
    expect(
      confined(
        OLD,
        OLD.replace("  return x * 2", "  const z = 1\n  return x * z"),
        allowed,
        compiles,
      ),
    ).toBe(true)
  })
})

describe("an edit that is not confined", () => {
  it("is one outside every allowed body", () => {
    expect(confined(OLD, OLD.replace("x + 1", "x + 2"), allowed, compiles)).toBe(false)
  })

  it("is one to the function's name or its parameters", () => {
    expect(
      confined(OLD, OLD.replace("function unused", "function unusual"), allowed, compiles),
    ).toBe(false)
    expect(
      confined(
        OLD,
        OLD.replace("unused(x: number)", "unused(x: number, y = 1)"),
        allowed,
        compiles,
      ),
    ).toBe(false)
  })

  it("is one that closes the body early and puts code at the top level", () => {
    const next = OLD.replace(
      "  return x * 2 + y.a.length\n",
      "  return 1 }\nsideEffect()\nfunction g() {\n",
    )
    expect(confined(OLD, next, allowed, compiles)).toBe(false)
  })

  it("is one that leaves the file failing to parse", () => {
    expect(confined(OLD, OLD.replace("const y", "const const y"), allowed, compiles)).toBe(false)
  })

  it("is one that adds a declaration the module then fails to compile", () => {
    expect(
      confined(
        OLD,
        OLD.replace("  return x * 2", "  let z = 1\n  let z = 2\n  return x * 2"),
        allowed,
        compiles,
      ),
    ).toBe(false)
  })

  it("is one with no body allowed at all", () => {
    expect(
      confined(OLD, OLD.replace("x * 2", "x * 3"), { blocks: [], expressions: [] }, compiles),
    ).toBe(false)
  })
})

/**
 * Arrows whose bodies are expressions, each body ending where V8 ends it: after its last
 * token, before any comment, separator or bracket that follows.
 */
const ARROWS = `export const rule = (x) => Effect.gen(function* () {
  yield x
})
export const list = [(x) => x.a, 1]
export const tail = (x) => x.b // the last token
export const inc = (x) => x++
(globalThis.f)
export const typed = (x: number): number => x * 2
`

/** The expression body of the arrow written `head`, as `bodyOf` reads it. */
const expression = (text: string, head: string, last: string): Span => {
  const start = text.indexOf(head)
  const body = bodyOf(text, start, text.indexOf(last, start) + last.length)
  if (body?.kind !== "expression") throw new Error(`no expression body at ${head}`)
  return body.span
}

const arrows: Allowed = {
  blocks: [],
  expressions: [
    expression(ARROWS, "(x) => Effect", "})"),
    expression(ARROWS, "(x) => x.a", "x.a"),
    expression(ARROWS, "(x) => x.b", "x.b"),
    expression(ARROWS, "(x) => x++", "x++"),
    // Read from the compiled code, as with a block body above: here, by hand.
    [ARROWS.indexOf("x * 2"), ARROWS.indexOf("x * 2") + 5],
  ],
}

describe("an edit to the expression body of an arrow never called", () => {
  it("is confined inside a generator it holds, and to its last token", () => {
    expect(confined(ARROWS, ARROWS.replace("yield x", "yield x + 1"), arrows, compiles)).toBe(true)
    expect(confined(ARROWS, ARROWS.replace("x.b", "x.c"), arrows, compiles)).toBe(true)
    expect(confined(ARROWS, ARROWS.replace("x * 2", "x * 3"), arrows, compiles)).toBe(true)
  })

  it("is confined when it inserts at the end of the expression and stays one", () => {
    expect(confined(ARROWS, ARROWS.replace("x.b", "x.b.c"), arrows, compiles)).toBe(true)
  })

  it("is not confined where it adds an element, or a statement after a `;`", () => {
    const element = ARROWS.replace("x.a,", "x.b, sideEffect(),")
    expect(confined(ARROWS, element, arrows, compiles)).toBe(false)
    const statement = ARROWS.replace("x.b", "x.b; sideEffect()")
    expect(confined(ARROWS, statement, arrows, compiles)).toBe(false)
  })

  it("is not confined where a `/` the lexer reads as a pattern hides an element", () => {
    // After each of these, JavaScript reads `/` as division, so the commas are top-level.
    const hidden = ["x++", "x--", "'q'", "`q`"].map((before) =>
      confined(
        ARROWS,
        ARROWS.replace("x.a,", `${before} /a, sideEffect(), 2/1,`),
        arrows,
        compiles,
      ),
    )
    expect(hidden).toEqual([false, false, false, false])
  })

  it("is not confined where a `/` the lexer reads as a pattern hides a bracket that closes", () => {
    // In a computed key, `]: 0, [` would close the key and open another that runs at load.
    const key = "export const o = { [(x) => x]: 1 }\n"
    const keyed: Allowed = { blocks: [], expressions: [expression(key, "(x)", "x]")] }
    const nexts = [
      "x++ /a]: 0, [sideEffect()]: 0, [2/1",
      "'q' /a]: 0, ['\\\\]']: sideEffect(), [2/1",
    ].map((after) => key.replace("x]", `${after}]`))
    // Each is a module that compiles, so only the guards stand between it and a skip.
    expect(nexts.map(compiles)).toEqual([true, true])
    expect(nexts.map((next) => confined(key, next, keyed, compiles))).toEqual([false, false])
  })

  it("is not confined where it puts a statement on a line of its own", () => {
    const next = ARROWS.replace("x.b", "x.b\nsideEffect()")
    expect(confined(ARROWS, next, arrows, compiles)).toBe(false)
  })

  it("is not confined where it closes a bracket the arrow sits in", () => {
    const next = ARROWS.replace("x.a,", "x.a], sideEffect([")
    expect(confined(ARROWS, next, arrows, compiles)).toBe(false)
  })

  it("is not confined where what follows could join a new last token", () => {
    expect(confined(ARROWS, ARROWS.replace("x++", "x"), arrows, compiles)).toBe(false)
  })

  it("is not confined where it reaches outside the expression", () => {
    expect(confined(ARROWS, ARROWS.replace("(x) => x.b", "(y) => x.b"), arrows, compiles)).toBe(
      false,
    )
  })
})

describe("the lexer", () => {
  it("finds the bracket that closes, past strings, templates and comments", () => {
    const text = 'f(a, "(", `${g(")")}`, /* ) */ b) + 1'
    expect(text.slice(0, closing(text, 1))).toBe('f(a, "(", `${g(")")}`, /* ) */ b)')
  })

  it("refuses text that closes a bracket it did not open", () => {
    expect(lex("a }", 0, 3)).toBeUndefined()
  })

  it("reads a slash after a word as division and after `return` as a pattern", () => {
    expect(lex("a / b / c", 0, 9)).toEqual({ open: "", mode: "code" })
    expect(lex("return /}/", 0, 10)).toEqual({ open: "", mode: "code" })
  })

  it("ends an expression before a separator, a bracket that closes, or a word on a new line", () => {
    for (const after of [", 1", " ;", ")", " // c\n}", "\nexport const", ""])
      expect(endsExpression(`x${after}`, 1)).toBe(true)
    for (const after of ["\n(f)", "\n[0]", "\n`t`", " + 1", "\nin y", "\n/* c */ .y"])
      expect(endsExpression(`x${after}`, 1)).toBe(false)
  })
})

/** The kind and the text of the body of the function at `start`, read to the end of `text`. */
const inside = (text: string, start: number) => {
  const body = bodyOf(text, start, text.length)
  return body === undefined ? undefined : [body.kind, text.slice(...body.span)]
}

describe("the body of a function, from where V8 says it starts", () => {
  it("is inside the braces of a declaration, a method and a block arrow", () => {
    const text =
      "function f(a = ()=>{}) { return a }\nclass C { m() { x } }\nconst g = async (b) => { y }"
    expect(inside(text, 0)).toEqual(["block", " return a "])
    expect(inside(text, text.indexOf("m()"))).toEqual(["block", " x "])
    expect(inside(text, text.indexOf("async"))).toEqual(["block", " y "])
  })

  it("is inside the braces of a method with a quoted or a computed name", () => {
    const text = `class K { "quoted"(a) { 1 } ['comp' + 1](b) { 2 } async *[Symbol.iterator]() { 3 } get 'g'() { 4 } }`
    expect(inside(text, text.indexOf('"quoted"'))).toEqual(["block", " 1 "])
    expect(inside(text, text.indexOf("['comp'"))).toEqual(["block", " 2 "])
    expect(inside(text, text.indexOf("async"))).toEqual(["block", " 3 "])
    expect(inside(text, text.indexOf("get"))).toEqual(["block", " 4 "])
  })

  it("is the whole expression of an arrow whose body is one, after its `=>`", () => {
    const text = "const f = (x) =>\n  ({ y: x })\nconst g = x => x ? 1 : 2"
    const f = text.indexOf("(x)")
    expect(bodyOf(text, f, text.indexOf("\nconst g"))).toEqual({
      kind: "expression",
      span: [text.indexOf("({"), text.indexOf("\nconst g")],
    })
    expect(inside(text, text.indexOf("x =>"))).toEqual(["expression", "x ? 1 : 2"])
  })

  it("is nothing for a class field, or a quoted or computed name not followed by parameters", () => {
    const text = "class C { a = 1; [k()] = () => 1; 'q' = 2 }"
    expect(bodyOf(text, text.indexOf("a = 1"), text.length)).toBeUndefined()
    expect(bodyOf(text, text.indexOf("[k"), text.length)).toBeUndefined()
    expect(bodyOf(text, text.indexOf("'q'"), text.length)).toBeUndefined()
  })
})
