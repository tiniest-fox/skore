// The file store: one empty file per whole-command pass under `passes/`, one directory of
// unit files per unit key under `unit-runs/`, one file per name and checkout under `trees/`
// naming the tree it last passed on there, and up to `PRINTS_PER_UNIT` prints per unit under
// `prints/<key>/`, beside `prints/texts/` — the source texts a print's `Code` and `Barrel`
// inputs were recorded from, by sha, which a later checkout is diffed against. A copy of
// one print key's records laid out the same way — its prints and their texts, its kill
// records and its dry-run records — is what `packed` hands out and `adopt` takes in.
//
// Passes, unit files, kill records and dry-run records are never pruned: a pass is an empty
// file, a unit file is the lines its run wrote, a kill or dry-run record is a few names and
// numbers, and a key nothing will ask
// for again costs one directory entry. Prints are, because every worktree shares them.
//
// **Each writer of units has a file of its own**, which nothing writes once that writer is
// done. A stage appends to its file as each unit passes, so a killed one can leave a last
// line cut short; reading drops each file's unterminated last line, and since no later
// append can land after it, a cut line is never joined into a name that did not pass.
//
// **A print is named by its unit and its inputs**, so a run on other content — `main`'s,
// or another branch's — adds a print beside the one a branch relies on rather than
// replacing it. A unit is skipped when any of its prints holds. Its least recently used
// print goes first once it has more than `PRINTS_PER_UNIT`, and a print is used when it is
// written, adopted or skipped on: its modified time is that use. A text goes when the
// print evicted last naming it does.
//
// **A print made on a skeptical machine says so** (see `Mark`), and a skeptical machine
// skips only on such a print. A kill or dry-run record needs no mark: it vouches only
// through prints that hold, which a skeptical machine has already narrowed to its own.
//
// **A kill record is kept under `kills/<key>/`**, one file per mutant: what the Stryker
// plugin stores for a mutant a test killed, naming the prints its covering test files had
// then. The plugin names the key: `<print key>/<more>`, the prints' key with what else the
// record depends on, so the records of one print key travel with its prints.
// A record is replaced whole when the same mutant is killed again. **A dry-run record is
// kept under `dry-runs/<key>/`** the same way, one file per test file: what the Stryker plugin
// stores of that file's part of Stryker's dry run, replaced whole each time the file runs in one.

import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat as statFile,
  utimes,
  writeFile,
} from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path"
import { lastTreeKey } from "./keys.ts"
import { type Machine, markOf, THIS_MACHINE } from "./machine.ts"
import { barrelGrows } from "./recording/barrel.ts"
import { confined } from "./recording/confined.ts"
import { decodePrint, decodeRecording, decodeRunnerRecording, parsed } from "./recording/decode.ts"
import { factValueWith } from "./recording/facts.ts"
import { joined, type Printed, printOf } from "./recording/print.ts"
import { acceptedOn } from "./recording/trust.ts"
import type { Facet, Mark, Print, RunnerRecording, UnitRecording } from "./recording/types.ts"
import { commonDir } from "./tree.ts"

/** One file of a packed copy of a print key's records: its path inside the store, and where it is now. */
export interface PackedFile {
  readonly name: string
  readonly path: string
}

export interface Store {
  /** The directory the store keeps everything under. */
  readonly dir: string
  readonly machine: Machine
  /** Whether a whole command passed under `key`. */
  readonly passed: (key: string) => Promise<boolean>
  readonly recordPass: (key: string) => Promise<void>
  /** The tree `name` last passed on in the checkout at `cwd`, whatever the command said then. */
  readonly lastPassed: (name: string, cwd: string) => Promise<string | undefined>
  readonly passedOn: (name: string, cwd: string, tree: string) => Promise<void>
  /** The units proven under a unit key, each once. */
  readonly proven: (key: string) => Promise<readonly string[]>
  readonly prove: (key: string, units: readonly string[]) => Promise<void>
  /**
   * A new file of units under `key`, for one writer alone, its directory made: a stage that
   * appends each unit to it as the unit passes, whole line and newline in one write, proves it.
   */
  readonly unitsFile: (key: string) => Promise<string>
  /** The units whose prints under a print key still hold in the checkout at `cwd`. */
  readonly printed: (key: string, cwd: string) => Promise<readonly string[]>
  /**
   * Which prints under a print key still hold in the checkout at `cwd`: the name of each,
   * by its unit. A name stays a print's while it is kept, since it is made of its inputs.
   */
  readonly holding: (key: string, cwd: string) => Promise<ReadonlyMap<string, readonly string[]>>
  /**
   * The state now of every input of the print `name` under a print key, in the checkout at
   * `cwd`: a sha of each input's fact as it stands, with no allowance for an uncalled
   * function or a barrel's new names, so it changes with any byte of any input. With it,
   * the path of each input. `undefined` where the print is gone or does not decode.
   */
  readonly snapshot: (
    key: string,
    name: string,
    cwd: string,
  ) => Promise<{ readonly sha: string; readonly paths: readonly string[] } | undefined>
  /**
   * The kill record kept under `key` for `mutant`, an identity of the caller's. Read
   * as it is called, so a caller sees the record as it stood then, whenever it awaits it.
   */
  readonly kill: (key: string, mutant: string) => Promise<string | undefined>
  /** Keep `record` as `mutant`'s kill record under `key`, in place of any before it. */
  readonly keepKill: (key: string, mutant: string, record: string) => Promise<void>
  /** The dry-run record kept under `key` for the test file `unit`, read as it is called. */
  readonly dryRun: (key: string, unit: string) => Promise<string | undefined>
  /** Keep `record` as `unit`'s dry-run record under `key`, in place of any before it. */
  readonly keepDryRun: (key: string, unit: string, record: string) => Promise<void>
  /**
   * Why each unit under a print key that has prints holds none in the checkout at `cwd`:
   * the first input of its most recently used print that no longer agrees.
   */
  readonly misses: (key: string, cwd: string) => Promise<ReadonlyMap<string, string>>
  /**
   * The files each unit's prints under a print key depend on the contents of, for the prints
   * that hold in the checkout at `cwd`: every file inside it and outside `node_modules`, by
   * its path from `cwd`, the unit's own among them. Asking does not count as using a print.
   */
  readonly dependencies: (
    key: string,
    cwd: string,
  ) => Promise<ReadonlyMap<string, ReadonlySet<string>>>
  /**
   * Keep a print for each of `units` the recording under `recording` covers once and surely.
   * Answers why each unit left without one was.
   */
  readonly print: (
    key: string,
    cwd: string,
    recording: string,
    units: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>
  /**
   * Every file of the records under the print key `key`: its prints — those with the mark
   * `made` alone, where given — the texts they name, and its kill and dry-run records.
   */
  readonly packed: (key: string, made?: Mark) => Promise<readonly PackedFile[]>
  /**
   * Copy the records under the print key `key` in the store laid out at `from` over this
   * store's own — its prints with the mark `made` alone, where given — and answer the units
   * whose prints came with them. A print keeps the later of its two last uses, here and there.
   */
  readonly adopt: (key: string, from: string, made?: Mark) => Promise<readonly string[]>
  /** Drop every unit's least recently used prints under `key` past `PRINTS_PER_UNIT`. */
  readonly trim: (key: string) => Promise<void>
}

const sha = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex")

const codeOf = (cause: unknown): unknown =>
  typeof cause === "object" && cause !== null && "code" in cause ? cause.code : undefined

/**
 * Each unit once, and none where nothing was ever proven under the key. A last line with no
 * newline is a write a killed stage cut short, and names no unit.
 */
const readUnits = async (dir: string): Promise<readonly string[]> => {
  const names = await readdir(dir).catch((cause: unknown) => {
    if (codeOf(cause) === "ENOENT") return []
    throw cause
  })
  const texts = await Promise.all(names.map((name) => readFile(join(dir, name), "utf8")))
  const lines = texts.flatMap((text) => text.split("\n").slice(0, -1))
  return [...new Set(lines.filter((u) => u !== ""))]
}

/**
 * A file's text, or `""` — which decodes as nothing — where it is gone. Another run's
 * `keepPrints` evicts prints, so one listed a moment ago may be removed before it is read;
 * any other failure is still the store's.
 */
const textOrEmpty = async (path: string): Promise<string> => {
  try {
    return await readFile(path, "utf8")
  } catch (cause) {
    if (codeOf(cause) === "ENOENT") return ""
    throw cause
  }
}

let nodeSha: string | undefined

/**
 * A file's sha. Every print names the Node binary that made it, over 100 MB, and a caller that
 * reads prints one at a time asks for it each time: this process's own is hashed once.
 */
const contentOf = (path: string): string =>
  path === process.execPath ? (nodeSha ??= sha(readFileSync(path))) : sha(readFileSync(path))

/** One fact about a path, computed as the hook computed it when the test ran. */
const factValue = factValueWith({
  statSync: (path) => statSync(path),
  readdirSync: (path) => readdirSync(path),
  content: contentOf,
  sha,
})

/**
 * Whether JavaScript compiles as a module, asked of a child `node --check`: Node compiles a
 * module without running it only that way or behind a flag. With no `NODE_OPTIONS`, so no
 * loader of the run compiles it instead. Only an edit already confined to uncalled bodies
 * gets this far.
 */
const compiles = (javascript: string): boolean => {
  const { NODE_OPTIONS: _, ...env } = process.env
  const checked = spawnSync(process.execPath, ["--input-type=module", "--check"], {
    input: javascript,
    env,
    stdio: ["pipe", "ignore", "ignore"],
  })
  return checked.status === 0
}

const textAt = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return undefined
  }
}

/** Where the checkout at `cwd` holds the path a print names: relative inside it, absolute outside. */
const pathIn = (cwd: string, path: string): string => (isAbsolute(path) ? path : join(cwd, path))

/** How a checkout is read: one fact of a path, and its text. */
interface Reading {
  readonly fact: (path: string, facet: Facet) => string | undefined
  readonly text: (path: string) => string | undefined
}

/** Whether one input of a print agrees with the checkout at `cwd`. */
const inputHolds = (
  input: Print["inputs"][number],
  cwd: string,
  texts: string,
  reading: Reading,
): boolean => {
  const path = pathIn(cwd, input.path)
  if (input._tag === "Exact") return reading.fact(path, input.facet) === input.value
  if (reading.fact(path, "content") === input.sha) return true
  const old = textAt(join(texts, input.sha))
  const now = reading.text(path)
  if (old === undefined || now === undefined) return false
  if (input._tag === "Code")
    return confined(
      old,
      now,
      { blocks: input.allowed, expressions: input.expressions ?? [] },
      compiles,
    )
  return barrelGrows(old, now, {
    path: input.path,
    loaded: new Set(input.loaded),
    manifest: (at) => reading.text(pathIn(cwd, at)),
  })
}

/**
 * Whether every input of `print` agrees with the checkout at `cwd`. `reading` is shared
 * across one lookup's prints, which mostly hold the same files.
 */
const holds = (print: Print, cwd: string, texts: string, reading: Reading): boolean =>
  print.inputs.every((input) => inputHolds(input, cwd, texts, reading))

/**
 * What a person is told of an input that no longer agrees with the checkout. A `Code` miss
 * names the test files before the test in its process too: its print holds what they ran,
 * so the function an edit landed in may be one only an earlier file called.
 */
const missOf = (input: Print["inputs"][number], cwd: string, reading: Reading): string => {
  const path = pathIn(cwd, input.path)
  if (reading.fact(path, input._tag === "Exact" ? input.facet : "content") === "absent")
    return `${input.path} is gone`
  if (input._tag === "Code")
    return `${input.path} changed outside a function that neither the test nor a test file before it in its process called`
  if (input._tag === "Barrel") return `${input.path} changed beyond the names it exports`
  if (input.facet === "listing") return `the entries of ${input.path} changed`
  if (input.facet === "kind") return `${input.path} is no longer a ${input.value}`
  return `${input.path} changed`
}

/**
 * Why `print` does not hold in the checkout at `cwd` on a machine that `trusts` or not, or
 * `undefined` where it does: the mark or the assumption the machine does not accept, or the
 * first input that no longer agrees.
 */
const whyNot = (
  print: Print,
  cwd: string,
  texts: string,
  reading: Reading,
  trusts: boolean,
): string | undefined => {
  if (!trusts && print.made !== "skeptical")
    return "it was made on a machine without CI set, which a machine with CI set does not accept"
  const accepts = acceptedOn(trusts)
  const refused = (print.assumes ?? []).find((a) => !accepts.includes(a))
  if (refused !== undefined)
    return `it leans on the ${refused} assumption, which a machine with CI set does not accept`
  const missed = print.inputs.find((input) => !inputHolds(input, cwd, texts, reading))
  return missed === undefined ? undefined : missOf(missed, cwd, reading)
}

/** This machine's disk, each fact computed once. */
const readingHere = (): Reading => {
  const facts = new Map<string, string | undefined>()
  return {
    fact: (path, facet) => {
      const key = `${facet}\n${path}`
      if (!facts.has(key)) facts.set(key, factValue(path, facet))
      return facts.get(key)
    },
    text: textAt,
  }
}

/** A path as a checkout at `cwd` names it in a print: relative inside it, absolute outside. */
const withinOf =
  (cwd: string) =>
  (path: string): string => {
    const inside = relative(cwd, path)
    return inside.startsWith(`..${sep}`) || isAbsolute(inside) ? path : inside
  }

/**
 * What a run left to make prints of, without the units' recordings themselves: those are
 * read one at a time by `eachPrintOf`, because a whole suite's can be larger than the heap.
 */
interface Recorded {
  /** Where the hook wrote its recordings. */
  readonly dir: string
  /** Every runner's recording, by its pid: each is small and shared by many units. */
  readonly runners: ReadonlyMap<number, RunnerRecording>
  /** The file of each wanted unit's recording, by the unit, for a unit recorded exactly once. */
  readonly files: ReadonlyMap<string, string>
  /**
   * Every unit's recording file, wanted or not, with the file its process wrote before it,
   * which it carries on from: `undefined` for a process's first.
   */
  readonly chain: ReadonlyMap<string, string | undefined>
  /** Why each wanted unit left out of `files` is: recorded never, or more than once. */
  readonly missing: ReadonlyMap<string, string>
}

/** What `recordedIn` needs of a recording file: a unit's test, or a runner's whole recording. */
const outlineOf = (
  text: string,
):
  | { readonly kind: "unit"; readonly test: string; readonly after: string | undefined }
  | RunnerRecording
  | undefined => {
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null) return undefined
    const kind: unknown = Reflect.get(value, "kind")
    const test: unknown = Reflect.get(value, "test")
    const after: unknown = Reflect.get(value, "after")
    if (kind === "unit")
      return typeof test === "string" && (after === undefined || typeof after === "string")
        ? { kind: "unit", test, after }
        : undefined
    return decodeRunnerRecording(value)
  } catch {
    return undefined
  }
}

/**
 * What the hook wrote under `dir` for `units` of the checkout at `cwd`, a file at a time. A
 * unit file that is read here and then fails to decode whole still counts against its unit
 * being recorded once, which loses that unit a print and never makes a wrong one.
 */
const recordedIn = async (
  dir: string,
  cwd: string,
  units: readonly string[],
): Promise<Recorded> => {
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(".json"))
  const wanted = new Set(units)
  const runners = new Map<number, RunnerRecording>()
  // `undefined` for a unit recorded more than once, which no file covers surely.
  const files = new Map<string, string | undefined>()
  const chain = new Map<string, string | undefined>()
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- one recording at a time is the bound on the heap
    const outline = outlineOf(await readFile(join(dir, name), "utf8"))
    if (outline === undefined) continue
    if (outline.kind === "runner") {
      runners.set(outline.pid, outline)
      continue
    }
    chain.set(join(dir, name), outline.after === undefined ? undefined : join(dir, outline.after))
    const unit = relative(cwd, outline.test)
    if (wanted.has(unit)) files.set(unit, files.has(unit) ? undefined : join(dir, name))
  }
  const once = [...files].flatMap(([unit, file]): [string, string][] =>
    file === undefined ? [] : [[unit, file]],
  )
  const missing = new Map<string, string>()
  for (const unit of units) {
    if (!files.has(unit)) missing.set(unit, "the hook left no recording of it")
    else if (files.get(unit) === undefined)
      missing.set(unit, "more than one process recorded it as its test file")
  }
  return { dir, runners, files: new Map(once), chain, missing }
}

/** A print made, and the source texts its `Code` inputs name. */
type Made = Extract<Printed, { readonly _tag: "Printed" }>

/**
 * Hand `each` the print of each unit `recorded` covers once and surely, with the unit's
 * whole recording. Each process's recordings are read in the order it wrote them, one at a
 * time, each joined onto those before it, so a process that ran many test files is read
 * once however many it ran. A unit whose earlier recordings cannot all be joined keeps no
 * print: what it depended on is partly in them.
 */
const eachPrintOf = async (
  cwd: string,
  recorded: Recorded,
  each: (made: Made, recording: UnitRecording) => Promise<void>,
  unsure: (unit: string, reason: string) => void = () => undefined,
): Promise<void> => {
  const sources = {
    within: withinOf(cwd),
    generated: (s: string) => textAt(join(recorded.dir, "scripts", s)),
    text: (path: string) => textAt(pathIn(cwd, path)),
    sha,
  }
  const print = async (unit: string, whole: UnitRecording): Promise<void> => {
    const printed = printOf(unit, whole, recorded.runners.get(whole.runner), sources)
    if (printed._tag === "Printed") await each(printed, whole)
    else unsure(unit, printed.reason)
  }
  const unitOf = new Map([...recorded.files].map(([unit, file]) => [file, unit]))
  const followers = new Map<string, string[]>()
  for (const [file, prior] of recorded.chain)
    if (prior !== undefined) followers.set(prior, [...(followers.get(prior) ?? []), file])
  const reached = new Set<string>()
  for (const [first, prior] of recorded.chain) {
    if (prior !== undefined) continue
    // The recording joined so far, or why no later one in the process can be joined.
    let earlier: UnitRecording | string | undefined
    for (let file: string | undefined = first; file !== undefined;) {
      reached.add(file)
      // oxlint-disable-next-line no-await-in-loop -- one recording at a time is the bound on the heap
      const read = parsed(await readFile(file, "utf8"), decodeRecording)
      const recording = read?.kind === "unit" ? read : undefined
      const whole: UnitRecording | string =
        typeof earlier === "string"
          ? earlier
          : recording === undefined
            ? "a recording before it in its process did not decode"
            : earlier === undefined
              ? recording
              : joined(earlier, recording)
      const unit = unitOf.get(file)
      if (unit !== undefined && recording === undefined)
        unsure(unit, "its recording did not decode")
      else if (unit !== undefined && typeof whole === "string") unsure(unit, whole)
      // oxlint-disable-next-line no-await-in-loop -- as above: what `each` writes, it writes before the next is read
      else if (unit !== undefined && typeof whole !== "string") await print(unit, whole)
      earlier = whole
      const next: readonly string[] = followers.get(file) ?? []
      file = next.length === 1 ? next[0] : undefined
    }
  }
  for (const [unit, file] of recorded.files)
    if (!reached.has(file))
      unsure(unit, "the recordings before it in its process are not all there")
}

/**
 * How many prints one unit keeps: `main`'s and one for each branch open at once on other
 * content, each still saving reruns, without one busy unit's history growing unbounded.
 */
export const PRINTS_PER_UNIT = 10

/** Every file name of `unit`'s prints starts with this. */
const unitPrefix = (unit: string): string => `${sha(unit)}.`

/**
 * A print's file name: its unit, and its inputs in an order that does not depend on the
 * order the hook happened to record them in, so a rerun on the same content renames nothing.
 */
const printName = (print: Print): string =>
  `${unitPrefix(print.unit)}${sha(JSON.stringify([print.inputs.map((i) => JSON.stringify(i)).toSorted(), print.assumes ?? []]))}.json`

/** The shas of the texts `print`'s `Code` and `Barrel` inputs name. */
const textsOf = (print: Print): readonly string[] =>
  print.inputs.flatMap((input) => (input._tag === "Exact" ? [] : [input.sha]))

/** The prints under `at` whose names start with `prefix` past the `PRINTS_PER_UNIT` most recently used. */
const leastUsed = async (
  at: string,
  names: readonly string[],
  prefix: string,
): Promise<readonly string[]> => {
  const own = names.filter((n) => n.startsWith(prefix) && n.endsWith(".json"))
  if (own.length <= PRINTS_PER_UNIT) return []
  const used = await Promise.all(
    own.map(async (name) => ({ name, at: (await statFile(join(at, name))).mtimeMs })),
  )
  return used
    .toSorted((x, y) => y.at - x.at || x.name.localeCompare(y.name))
    .slice(PRINTS_PER_UNIT)
    .map((u) => u.name)
}

/**
 * Hand `each` every print in `paths` that decodes, with its place in `paths`, one at a
 * time, so the heap holds one print however many the store keeps.
 */
const eachPrint = async (
  paths: readonly string[],
  each: (print: Print, at: number) => void,
  read: (path: string) => Promise<string> = textOrEmpty,
): Promise<void> => {
  for (const [at, path] of paths.entries()) {
    // oxlint-disable-next-line no-await-in-loop -- one print at a time is the bound on the heap
    const print = parsed(await read(path), decodePrint)
    if (print !== undefined) each(print, at)
  }
}

/**
 * Whether `input` is the contents of a file of the checkout's own. A path the test looked
 * for and did not find, or found to be a directory, is a `content` fact too.
 */
const isOwnFile = (input: Print["inputs"][number]): boolean =>
  !isAbsolute(input.path) &&
  !input.path.split(sep).includes("node_modules") &&
  (input._tag !== "Exact" ||
    (input.facet === "content" && input.value !== "absent" && input.value !== "dir"))

/** The shas the prints in `paths` name. A file gone or undecodable names none. */
const textsNamedBy = async (paths: readonly string[]): Promise<ReadonlySet<string>> => {
  const named = new Set<string>()
  await eachPrint(
    paths,
    (print) => {
      for (const s of textsOf(print)) named.add(s)
    },
    (path) => readFile(path, "utf8").catch(() => ""),
  )
  return named
}

/** The shas every print under every key in `prints` names. */
const namedTexts = async (prints: string): Promise<ReadonlySet<string>> => {
  const keys = (await readdir(prints, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name !== "texts")
    .map((e) => join(prints, e.name))
  const paths = await Promise.all(
    keys.map(async (at) =>
      (await readdir(at).catch(() => []))
        .filter((n) => n.endsWith(".json"))
        .map((n) => join(at, n)),
    ),
  )
  return textsNamedBy(paths.flat())
}

/** Where the prints are kept, and the source texts they name. */
interface Places {
  readonly prints: string
  readonly texts: string
}

/**
 * Keep a print for each unit `recorded` covers once and surely, and drop each such unit's
 * least recently used prints past `PRINTS_PER_UNIT`, with every text no print left names.
 * A unit that ran without a print keeps the prints it had: they may still hold on other
 * content.
 *
 * Another run keeping prints at the same time can lose a text this one removes as unnamed.
 * A `Code` input whose text is gone then matches only the exact content it was recorded
 * on, which costs a rerun and never skips wrongly.
 */
const keepPrints = async (
  places: Places,
  key: string,
  cwd: string,
  recorded: Recorded,
  made: Mark,
): Promise<ReadonlyMap<string, string>> => {
  const unprinted = new Map(recorded.missing)
  const at = join(places.prints, key)
  await mkdir(at, { recursive: true })
  await mkdir(places.texts, { recursive: true })
  const kept = new Set<string>()
  await eachPrintOf(
    cwd,
    recorded,
    async ({ print, texts }) => {
      await Promise.all([
        ...[...texts].map(([s, t]) => writeFile(join(places.texts, s), t)),
        writeFile(
          join(at, printName(print)),
          JSON.stringify(made === "skeptical" ? { ...print, made } : print),
        ),
      ])
      kept.add(print.unit)
    },
    (unit, reason) => unprinted.set(unit, reason),
  )
  await dropPast(places, key, [...kept].map(unitPrefix))
  return unprinted
}

/**
 * Drop the prints under `key` past the `PRINTS_PER_UNIT` most recently used of each unit
 * whose prints' names start with one of `prefixes`, and every text no print left names.
 */
const dropPast = async (
  places: Places,
  key: string,
  prefixes: readonly string[],
): Promise<void> => {
  const at = join(places.prints, key)
  const names = await readdir(at).catch(() => [])
  const dropped = (await Promise.all(prefixes.map((p) => leastUsed(at, names, p)))).flat()
  const orphans = await textsNamedBy(dropped.map((name) => join(at, name)))
  await Promise.all(dropped.map((name) => rm(join(at, name), { force: true })))
  if (orphans.size === 0) return
  const named = await namedTexts(places.prints)
  await Promise.all(
    [...orphans]
      .filter((s) => !named.has(s))
      .map((s) => rm(join(places.texts, s), { force: true })),
  )
}

/** The prefix of the name of every print of each unit under `at`. */
const prefixesIn = async (at: string): Promise<readonly string[]> => {
  const names = (await readdir(at).catch(() => [])).filter((n) => n.endsWith(".json"))
  return [...new Set(names.map((n) => `${n.slice(0, n.indexOf("."))}.`))]
}

/**
 * Whether a machine that `trusts` or not may skip on `print`: it leans on nothing the
 * machine does not accept, and on a skeptical machine, a skeptical machine made it.
 */
const accepted = (print: Print, trusts: boolean): boolean => {
  if (!trusts && print.made !== "skeptical") return false
  const accepts = acceptedOn(trusts)
  return (print.assumes ?? []).every((a) => accepts.includes(a))
}

/** A print that holds: the file it is kept in, and its unit. */
interface Kept {
  readonly path: string
  readonly unit: string
}

/** The prints in `paths` a machine that `trusts` or not accepts, and that `held` holds. */
const heldAmong = async (
  paths: readonly string[],
  trusts: boolean,
  held: (print: Print) => boolean,
): Promise<readonly Kept[]> => {
  const kept: Kept[] = []
  await eachPrint(paths, (print, at) => {
    if (accepted(print, trusts) && held(print))
      kept.push({ path: paths[at] ?? "", unit: print.unit })
  })
  return kept
}

/**
 * Mark `held` used, so they outlive prints nobody skips on, and answer the name of each, by
 * its unit. A print pruned meanwhile is left gone: marking it costs nothing it could save.
 */
const used = async (held: readonly Kept[]): Promise<ReadonlyMap<string, readonly string[]>> => {
  const now = new Date()
  await Promise.all(held.map((k) => utimes(k.path, now, now).catch(() => undefined)))
  const names = new Map<string, string[]>()
  for (const k of held) names.set(k.unit, [...(names.get(k.unit) ?? []), basename(k.path)])
  return names
}

/**
 * The files of one record directory, `<kind>/<key>/`, of the store laid out at `dir`, with
 * those of each directory in it: the records the Stryker plugin keeps under `<key>/<more>`.
 */
const recordsIn = async (dir: string, kind: string, key: string): Promise<PackedFile[]> => {
  const at = join(dir, kind, key)
  const entries = await readdir(at, { withFileTypes: true }).catch(() => [])
  const files = entries
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => ({ name: `${kind}/${key}/${e.name}`, path: join(at, e.name) }))
  const nested = await Promise.all(
    entries.filter((e) => e.isDirectory()).map((e) => recordsIn(dir, kind, `${key}/${e.name}`)),
  )
  return [...files, ...nested.flat()]
}

/**
 * Every file of the records under the print key `key` in the store laid out at `dir`, by
 * its path inside that store: its prints with the mark `made`, where given, or all of them,
 * every text they name, and its kill and dry-run records. A print that does not decode is
 * left behind, as `printed` would ignore it. With them, the units whose prints are there.
 */
const packedIn = async (
  dir: string,
  key: string,
  made: Mark | undefined,
): Promise<{ readonly files: readonly PackedFile[]; readonly units: readonly string[] }> => {
  const at = join(dir, "prints", key)
  const names = (await readdir(at).catch(() => [])).filter((n) => n.endsWith(".json"))
  const unitOf = new Map<number, string>()
  const shas = new Set<string>()
  await eachPrint(
    names.map((name) => join(at, name)),
    (print, i) => {
      if (made !== undefined && (print.made ?? "trusting") !== made) return
      unitOf.set(i, print.unit)
      for (const s of textsOf(print)) shas.add(s)
    },
  )
  const files: PackedFile[] = []
  const found: string[] = []
  for (const [i, name] of names.entries()) {
    const unit = unitOf.get(i)
    if (unit === undefined) continue
    files.push({ name: `prints/${key}/${name}`, path: join(at, name) })
    found.push(unit)
  }
  for (const s of [...shas].toSorted()) {
    const path = join(dir, "prints", "texts", s)
    // A text that is gone leaves its print unable to match an edit, never to match wrongly.
    if (existsSync(path)) files.push({ name: `prints/texts/${s}`, path })
  }
  files.push(...(await recordsIn(dir, "kills", key)), ...(await recordsIn(dir, "dry-runs", key)))
  return { files, units: [...new Set(found)] }
}

/** When the file at `path` was last modified, or `undefined` where there is none. */
const modified = async (path: string): Promise<number | undefined> =>
  (await statFile(path).catch(() => undefined))?.mtimeMs

/**
 * Copy the records under the print key `key` in the store laid out at `from` over the store
 * at `dir`, each written aside and renamed, so a reader never sees half of one. A unit can
 * end up with more than `PRINTS_PER_UNIT` prints; the next print kept of it trims them. A
 * print keeps the later of its two last uses, so one adopted and never used here is not
 * taken for the most recently used.
 */
const adoptInto = async (
  dir: string,
  from: string,
  key: string,
  made: Mark | undefined,
): Promise<readonly string[]> => {
  const { files, units } = await packedIn(from, key, made)
  await Promise.all(
    [...new Set(files.map((f) => dirname(join(dir, f.name))))].map((d) =>
      mkdir(d, { recursive: true }),
    ),
  )
  await Promise.all(
    files.map(async (f) => {
      const to = join(dir, f.name)
      const aside = `${to}.${randomUUID()}`
      const [there, here] = await Promise.all([modified(f.path), modified(to)])
      await copyFile(f.path, aside)
      const last = Math.max(there ?? 0, here ?? 0) / 1000
      if (f.name.startsWith("prints/") && last > 0) await utimes(aside, last, last)
      await rename(aside, to)
    }),
  )
  return units
}

/** What each unit's prints under `key` that a machine that `trusts` or not may skip on depend on. */
const dependenciesIn = async (
  places: Places,
  key: string,
  cwd: string,
  trusts: boolean,
): Promise<ReadonlyMap<string, ReadonlySet<string>>> => {
  const at = join(places.prints, key)
  const paths = (await readdir(at).catch(() => [])).map((name) => join(at, name))
  const reading = readingHere()
  const files = new Map<string, Set<string>>()
  // One string per path, however many prints name it: each print decodes to its own.
  const names = new Map<string, string>()
  await eachPrint(paths, (print) => {
    if (!accepted(print, trusts) || !holds(print, cwd, places.texts, reading)) return
    const own = files.get(print.unit) ?? new Set<string>()
    files.set(print.unit, own)
    for (const { path } of print.inputs.filter(isOwnFile)) {
      const name = names.get(path) ?? path
      names.set(name, name)
      own.add(name)
    }
  })
  return files
}

/** The text of the file at `path`, read now, or `undefined` where there is none or it is empty. */
const textNow = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8") || undefined
  } catch {
    return undefined
  }
}

/** Write `record` as `<name>.json` in `dir`, in place of any before it. */
const replaceWhole = async (dir: string, name: string, record: string): Promise<void> => {
  await mkdir(dir, { recursive: true })
  // Written aside and renamed, so a worker reading it never sees half a record.
  const path = join(dir, `${name}.json`)
  const aside = `${path}.${randomUUID()}`
  await writeFile(aside, record)
  await rename(aside, path)
}

/** The store kept under `dir`, made on first write. */
export const openStore = (dir: string, machine: Machine = THIS_MACHINE): Store => {
  const passes = join(dir, "passes")
  const trees = join(dir, "trees")
  const units = join(dir, "unit-runs")
  /** A new file of units under `key`, named so no other writer's can share it. */
  const ownFile = async (key: string): Promise<string> => {
    await mkdir(join(units, key), { recursive: true })
    return join(units, key, randomUUID())
  }
  const places: Places = { prints: join(dir, "prints"), texts: join(dir, "prints", "texts") }
  const kills = join(dir, "kills")
  const dryRuns = join(dir, "dry-runs")
  const holdingIn = async (
    key: string,
    cwd: string,
  ): Promise<ReadonlyMap<string, readonly string[]>> => {
    const at = join(places.prints, key)
    const paths = (await readdir(at).catch(() => [])).map((name) => join(at, name))
    const reading = readingHere()
    const held = await heldAmong(paths, machine.trusts, (print) =>
      holds(print, cwd, places.texts, reading),
    )
    return used(held)
  }
  return {
    dir,
    machine,
    passed: (key) => Promise.resolve(existsSync(join(passes, key))),
    recordPass: async (key) => {
      await mkdir(passes, { recursive: true })
      await writeFile(join(passes, key), "")
    },
    // None kept is no pass in this checkout yet.
    lastPassed: async (name, cwd) =>
      (await textOrEmpty(join(trees, lastTreeKey(name, cwd)))).trim() || undefined,
    passedOn: async (name, cwd, tree) => {
      await mkdir(trees, { recursive: true })
      await writeFile(join(trees, lastTreeKey(name, cwd)), `${tree}\n`)
    },
    proven: (key) => readUnits(join(units, key)),
    prove: async (key, proved) => {
      if (proved.length === 0) return
      await writeFile(await ownFile(key), proved.map((u) => `${u}\n`).join(""))
    },
    unitsFile: ownFile,
    printed: async (key, cwd) => [...(await holdingIn(key, cwd)).keys()],
    holding: holdingIn,
    snapshot: async (key, name, cwd) => {
      const print = parsed(await textOrEmpty(join(places.prints, key, basename(name))), decodePrint)
      if (print === undefined) return undefined
      const reading = readingHere()
      const paths = print.inputs.map((input) => pathIn(cwd, input.path))
      const facts = print.inputs.map((input, at) => {
        const facet = input._tag === "Exact" ? input.facet : "content"
        return [input.path, facet, reading.fact(paths[at] ?? "", facet) ?? "unread"]
      })
      return { sha: sha(JSON.stringify([facts, print.assumes ?? []])), paths }
    },
    kill: (key, mutant) => Promise.resolve(textNow(join(kills, key, `${sha(mutant)}.json`))),
    keepKill: (key, mutant, record) => replaceWhole(join(kills, key), sha(mutant), record),
    dryRun: (key, unit) => Promise.resolve(textNow(join(dryRuns, key, `${sha(unit)}.json`))),
    keepDryRun: (key, unit, record) => replaceWhole(join(dryRuns, key), sha(unit), record),
    misses: async (key, cwd) => {
      const at = join(places.prints, key)
      const names = (await readdir(at).catch(() => [])).filter((n) => n.endsWith(".json"))
      // Most recently used first, so a unit's reason is from the print it last relied on.
      const byUse = await Promise.all(
        names.map(async (name) => ({
          path: join(at, name),
          at: (await statFile(join(at, name)).catch(() => undefined))?.mtimeMs ?? 0,
        })),
      )
      const paths = byUse.toSorted((x, y) => y.at - x.at).map((p) => p.path)
      const reading = readingHere()
      const reasons = new Map<string, string>()
      const held = new Set<string>()
      await eachPrint(paths, (print) => {
        if (held.has(print.unit)) return
        const why = whyNot(print, cwd, places.texts, reading, machine.trusts)
        if (why === undefined) {
          held.add(print.unit)
          reasons.delete(print.unit)
        } else if (!reasons.has(print.unit)) reasons.set(print.unit, why)
      })
      return reasons
    },
    dependencies: (key, cwd) => dependenciesIn(places, key, cwd, machine.trusts),
    print: async (key, cwd, recording, proved) => {
      const recorded = await recordedIn(recording, cwd, proved)
      return keepPrints(places, key, cwd, recorded, markOf(machine))
    },
    packed: async (key, made) => (await packedIn(dir, key, made)).files,
    adopt: (key, from, made) => adoptInto(dir, from, key, made),
    trim: async (key) => dropPast(places, key, await prefixesIn(join(places.prints, key))),
  }
}

/** Where records are kept: the repository's common directory, which every worktree shares. */
export const storeDir = (root: string, given: string | undefined): string => {
  if (given !== undefined) return given
  const common = commonDir(root)
  return common === undefined
    ? join(root, "node_modules", ".cache", "skore")
    : join(common, "skore")
}
