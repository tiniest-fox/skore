// logic: the recording and print files read back from disk, checked field by field.
//
// A file that does not decode is one the store treats as unsure — a unit with no print, or
// a print that never holds — so every decoder returns `undefined` rather than throwing.

import {
  ASSUMPTIONS,
  type Assumption,
  FACETS,
  type Fact,
  type Facet,
  type Input,
  type Print,
  type Recording,
  type RunnerRecording,
  type Script,
  type UnitRecording,
} from "./types.ts"

type Decoder<T> = (value: unknown) => T | undefined

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const string: Decoder<string> = (v) => (typeof v === "string" ? v : undefined)
const number: Decoder<number> = (v) => (typeof v === "number" ? v : undefined)
const boolean: Decoder<boolean> = (v) => (typeof v === "boolean" ? v : undefined)

const facet: Decoder<Facet> = (v) => FACETS.find((f) => f === v)
const assumption: Decoder<Assumption> = (v) => ASSUMPTIONS.find((a) => a === v)

const arrayOf =
  <T>(item: Decoder<T>): Decoder<readonly T[]> =>
  (v) => {
    if (!Array.isArray(v)) return undefined
    const out: T[] = []
    for (const each of v) {
      const decoded = item(each)
      if (decoded === undefined) return undefined
      out.push(decoded)
    }
    return out
  }

const span: Decoder<readonly [number, number]> = (v) => {
  if (!Array.isArray(v) || v.length !== 2) return undefined
  const a: unknown = v[0]
  const b: unknown = v[1]
  return typeof a === "number" && typeof b === "number" ? [a, b] : undefined
}

/** What `optional` answers for a field that is present and does not decode. */
const FAILED = Symbol("failed")

/** An optional field: absent is fine, present has to decode. */
const optional = <T>(item: Decoder<T>, v: unknown): T | undefined | typeof FAILED => {
  if (v === undefined) return undefined
  return item(v) ?? FAILED
}

const fact: Decoder<Fact> = (v) => {
  if (!isRecord(v)) return undefined
  const path = string(v["path"])
  const f = facet(v["facet"])
  const value = string(v["value"])
  return path === undefined || f === undefined || value === undefined
    ? undefined
    : { path, facet: f, value }
}

const script: Decoder<Script> = (v) => {
  if (!isRecord(v)) return undefined
  const path = string(v["path"])
  const fresh = boolean(v["fresh"])
  const id = optional(string, v["id"])
  const generated = optional(string, v["generated"])
  const uncalled = optional(arrayOf(span), v["uncalled"])
  if (
    path === undefined ||
    fresh === undefined ||
    id === FAILED ||
    generated === FAILED ||
    uncalled === FAILED
  )
    return undefined
  return {
    path,
    fresh,
    ...(id === undefined ? {} : { id }),
    ...(generated === undefined ? {} : { generated }),
    ...(uncalled === undefined ? {} : { uncalled }),
  }
}

export const decodeUnitRecording: Decoder<UnitRecording> = (v) => {
  if (!isRecord(v) || v["kind"] !== "unit") return undefined
  const test = string(v["test"])
  const runner = number(v["runner"])
  const after = optional(string, v["after"])
  const unsure = optional(string, v["unsure"])
  const assumes = optional(arrayOf(assumption), v["assumes"])
  const addons = optional(arrayOf(string), v["addons"])
  const scripts = arrayOf(script)(v["scripts"])
  const facts = arrayOf(fact)(v["facts"])
  if (
    test === undefined ||
    runner === undefined ||
    after === FAILED ||
    unsure === FAILED ||
    assumes === FAILED ||
    addons === FAILED ||
    scripts === undefined ||
    facts === undefined
  )
    return undefined
  return {
    kind: "unit",
    test,
    runner,
    ...(after === undefined ? {} : { after }),
    ...(unsure === undefined ? {} : { unsure }),
    ...(assumes === undefined ? {} : { assumes }),
    ...(addons === undefined ? {} : { addons }),
    scripts,
    facts,
  }
}

export const decodeRunnerRecording: Decoder<RunnerRecording> = (v) => {
  if (!isRecord(v) || v["kind"] !== "runner") return undefined
  const pid = number(v["pid"])
  const unsure = optional(string, v["unsure"])
  const facts = arrayOf(fact)(v["facts"])
  if (pid === undefined || unsure === FAILED || facts === undefined) return undefined
  return { kind: "runner", pid, ...(unsure === undefined ? {} : { unsure }), facts }
}

export const decodeRecording: Decoder<Recording> = (v) =>
  decodeUnitRecording(v) ?? decodeRunnerRecording(v)

const input: Decoder<Input> = (v) => {
  if (!isRecord(v)) return undefined
  const path = string(v["path"])
  if (path === undefined) return undefined
  switch (v["_tag"]) {
    case "Exact": {
      const f = fact(v)
      return f === undefined ? undefined : { _tag: "Exact", ...f }
    }
    case "Code": {
      const sha = string(v["sha"])
      const allowed = arrayOf(span)(v["allowed"])
      const expressions = optional(arrayOf(span), v["expressions"])
      return sha === undefined || allowed === undefined || expressions === FAILED
        ? undefined
        : {
            _tag: "Code",
            path,
            sha,
            allowed,
            ...(expressions === undefined ? {} : { expressions }),
          }
    }
    case "Barrel": {
      const sha = string(v["sha"])
      const loaded = arrayOf(string)(v["loaded"])
      return sha === undefined || loaded === undefined
        ? undefined
        : { _tag: "Barrel", path, sha, loaded }
    }
    default:
      return undefined
  }
}

export const decodePrint: Decoder<Print> = (v) => {
  if (!isRecord(v)) return undefined
  const unit = string(v["unit"])
  const inputs = arrayOf(input)(v["inputs"])
  const assumes = optional(arrayOf(assumption), v["assumes"])
  if (unit === undefined || inputs === undefined || assumes === FAILED) return undefined
  // Any other mark, or none, is a trusting machine's: the weaker claim.
  const made = v["made"] === "skeptical" ? { made: "skeptical" as const } : {}
  return { unit, inputs, ...(assumes === undefined ? {} : { assumes }), ...made }
}

/** JSON text decoded, or `undefined` where it does not parse or does not fit. */
export const parsed = <T>(text: string, decode: Decoder<T>): T | undefined => {
  try {
    const value: unknown = JSON.parse(text)
    return decode(value)
  } catch {
    return undefined
  }
}
