// logic: from the functions V8 counted no call to, the spans of the original source an
// edit may touch without the test noticing.
//
// **Only a body, and only from inside it.** A function's name and its parameters are
// visible without calling it — a rename changes what the module exports, and a parameter
// changes `length`, which some libraries dispatch on — so the span starts after the `{`,
// or after the `=>` of an arrow whose body is an expression.
//
// **An expression body is a span of its own kind.** No bracket of the function's closes
// around it, so an edit can leave the expression while staying between its offsets;
// `confined` holds an edit there to guards a block body does not need.

import { closing } from "./lex.ts"
import type { InlineMap, Mapping } from "./source-map.ts"

export type Span = readonly [number, number]

/** The body of a function: inside its braces, or the whole of an arrow's expression. */
export interface Body {
  readonly kind: "block" | "expression"
  readonly span: Span
}

/** The spans a file's uncalled functions leave open to an edit, by the kind of body. */
export interface Allowed {
  readonly blocks: readonly Span[]
  readonly expressions: readonly Span[]
}

/**
 * What may come before a function's parameters: keywords, its name, `*` and `#`. A quoted
 * name and a computed `[key]` are read whole, once. Anything else — the `=` of a class
 * field V8 reports as a function of its own, say — is a head this cannot read, and the
 * function gets no span.
 */
const HEAD = /[\w$#*\s]/

const skipSpace = (text: string, i: number): number => {
  let j = i
  while (j < text.length && /\s/.test(text.charAt(j))) j++
  return j
}

/**
 * Where the head of the function at `start` ends, and whether it held a quoted or computed
 * name; `undefined` for a head that does not read as a function's.
 */
const headOf = (
  text: string,
  start: number,
  end: number,
): { readonly at: number; readonly named: boolean } | undefined => {
  let i = start
  let named = false
  while (i < end) {
    const c = text.charAt(i)
    if (HEAD.test(c)) i++
    else if (!named && (c === '"' || c === "'" || c === "[")) {
      const closed = closing(text, i)
      if (closed === undefined) return undefined
      i = skipSpace(text, closed)
      named = true
      // A method's parameters follow its name; anything else is a field.
      if (text.charAt(i) !== "(") return undefined
    } else break
  }
  return { at: i, named }
}

/**
 * The body of the function at `start` in `text`, which has to end by `end`: inside the
 * braces of a block body, or from after `=>` to `end` for an arrow whose body is an
 * expression. `undefined` for a head that does not read as a function's.
 */
export const bodyOf = (text: string, start: number, end: number): Body | undefined => {
  const head = headOf(text, start, end)
  if (head === undefined) return undefined
  let after: number
  if (text.charAt(head.at) === "(") {
    const closed = closing(text, head.at)
    if (closed === undefined) return undefined
    after = skipSpace(text, closed)
  } else after = head.at
  const arrow = text.startsWith("=>", after)
  if (arrow) after = skipSpace(text, after + 2)
  if (text.charAt(after) === "{") {
    const closed = closing(text, after)
    if (closed === undefined || closed > end) return undefined
    return { kind: "block", span: [after + 1, closed - 1] }
  }
  if (!arrow || head.named || after >= end) return undefined
  return { kind: "expression", span: [after, end] }
}

/** The index of the first mapping at or after `generated`. */
const firstAt = (mappings: readonly Mapping[], generated: number): number => {
  let low = 0
  let high = mappings.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if ((mappings[mid]?.generated ?? 0) < generated) low = mid + 1
    else high = mid
  }
  return low
}

/**
 * Where a body of the generated text came from: from the first token mapped inside it to
 * the end of the last. The last token ends where the generated text after its mapping
 * stops matching the original — for a block body that is its closing brace, so nothing.
 * Narrower than the body whenever a token at either end has no mapping, which only ever
 * refuses an edit that was safe.
 */
const mapped = (
  map: InlineMap,
  generated: string,
  original: string,
  body: Body,
): Span | undefined => {
  const [start, end] = body.span
  // A block's span ends at its `}`, which is mapped; an expression's is the offset after it.
  const last = body.kind === "block" ? end : end - 1
  let low = Number.POSITIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  let final: Mapping | undefined
  for (let k = firstAt(map.mappings, start); k < map.mappings.length; k++) {
    const m = map.mappings[k]
    if (m === undefined || m.generated > last) break
    low = Math.min(low, m.original)
    high = Math.max(high, m.original)
    final = m
  }
  if (final !== undefined && final.original === high) {
    const tail = generated.slice(final.generated, end).trimEnd()
    if (original.startsWith(tail, final.original)) high += tail.length
  }
  return low < high ? [low, high] : undefined
}

/**
 * The spans of the original text an edit may fall in, from the uncalled functions'
 * `[start, end)` in `generated`. With no map, `generated` is the original text itself.
 */
export const allowedSpans = (
  generated: string,
  original: string,
  uncalled: readonly Span[],
  map: InlineMap | undefined,
): Allowed => {
  const blocks: Span[] = []
  const expressions: Span[] = []
  for (const [start, end] of uncalled) {
    const body = bodyOf(generated, start, end)
    if (body === undefined) continue
    const span = map === undefined ? body.span : mapped(map, generated, original, body)
    if (span === undefined) continue
    if (body.kind === "block") blocks.push(span)
    else expressions.push(span)
  }
  return { blocks, expressions }
}
