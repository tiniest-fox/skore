// What a mutant is, for a kill record: its file, its mutator and replacement, the text of
// the smallest function that contains it, and where in that text it is. Stryker's own `id`
// is a count that an edit above the mutant renumbers, so it is no part of it.
//
// The function is found with the lexer the recording uses, which follows brackets and
// knows no grammar. A `{` is a function's body where an arrow comes before it, or a `)`
// whose `(` follows no `if`, `for`, `while`, `switch`, `catch` or `with`, with at most a
// return type between. Where it misreads a head, the scope it settles on is an enclosing
// function or the whole file: more text, so more edits rerun the mutant, never fewer.

import { type Pair, pairs } from "@skore/core/recording/lex"

/** The words before a `(` whose block is a statement's, not a function's body. */
const CONTROL = new Set(["if", "for", "while", "switch", "catch", "with", "await"])

/** A `)`, then a return type and nothing a body could follow: a `:` and what follows it. */
const RETURN_TYPE = /\)\s*:\s*[\w$.<>[\]|&,\s'"?]*$/

/** The last offset before `at` that is not white space, or -1. */
const before = (text: string, at: number): number => {
  let i = at - 1
  while (i >= 0 && /\s/.test(text.charAt(i))) i -= 1
  return i
}

/** The word that ends just before `at`, white space skipped. */
const wordBefore = (text: string, at: number): string => {
  const end = before(text, at) + 1
  let start = end
  while (start > 0 && /[\w$]/.test(text.charAt(start - 1))) start -= 1
  return text.slice(start, end)
}

/**
 * The `(` of the parameters that end just before `at`, a return type between allowed, or
 * `undefined` where none do.
 */
const paramsBefore = (
  text: string,
  at: number,
  opens: ReadonlyMap<number, number>,
): number | undefined => {
  const last = before(text, at)
  if (text.charAt(last) === ")") return opens.get(last)
  const from = Math.max(0, at - 200)
  const typed = RETURN_TYPE.exec(text.slice(from, at))
  return typed === null ? undefined : opens.get(from + typed.index)
}

/**
 * Where the function whose body opens with the `{` at `brace` starts — its parameters' `(`,
 * or its arrow where those have none — or `undefined` where the block is not a body.
 */
const headOf = (
  text: string,
  brace: number,
  opens: ReadonlyMap<number, number>,
): number | undefined => {
  const last = before(text, brace)
  if (text.startsWith("=>", last - 1)) return paramsBefore(text, last - 1, opens) ?? last - 1
  const open = paramsBefore(text, brace, opens)
  if (open === undefined || CONTROL.has(wordBefore(text, open))) return undefined
  return open
}

/** The offset of a 0-based line and column in `text`, or `undefined` past its end. */
export const offsetOf = (text: string, line: number, column: number): number | undefined => {
  let at = 0
  for (let l = 0; l < line; l += 1) {
    const next = text.indexOf("\n", at)
    if (next === -1) return undefined
    at = next + 1
  }
  return at + column <= text.length ? at + column : undefined
}

/** The text of the smallest function around `[start, end)` and where it starts, or the whole text. */
export const scopeOf = (
  text: string,
  start: number,
  end: number,
): { readonly text: string; readonly at: number } => {
  const found: readonly Pair[] = pairs(text) ?? []
  const opens = new Map(found.map((p) => [p.close, p.open]))
  const around = found
    .filter((p) => text.charAt(p.open) === "{" && p.open <= start && end <= p.close + 1)
    .toSorted((x, y) => y.open - x.open)
  for (const pair of around) {
    const head = headOf(text, pair.open, opens)
    if (head !== undefined) return { text: text.slice(head, pair.close + 1), at: head }
  }
  return { text, at: 0 }
}

/** A mutant as Stryker hands it to a test runner: the parts its identity is made of. */
export interface MutantAt {
  /** The file, from the project's root. */
  readonly file: string
  readonly mutatorName: string
  readonly replacement: string
  readonly location: {
    readonly start: { readonly line: number; readonly column: number }
    readonly end: { readonly line: number; readonly column: number }
  }
}

/**
 * The identity of `mutant` in its file's `text`, or `undefined` where its location is not
 * in the text: the file changed since Stryker read it.
 */
export const identityOf = (mutant: MutantAt, text: string): string | undefined => {
  const { start, end } = mutant.location
  const from = offsetOf(text, start.line, start.column)
  const to = offsetOf(text, end.line, end.column)
  if (from === undefined || to === undefined) return undefined
  const scope = scopeOf(text, from, to)
  return JSON.stringify([
    mutant.file,
    mutant.mutatorName,
    mutant.replacement,
    scope.text,
    from - scope.at,
    to - scope.at,
  ])
}
