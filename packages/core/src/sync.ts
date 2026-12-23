// The shared store: a store's records carried between machines through git refs on a remote
// that `--sync <remote>` names, so a checkout on any machine starts from what every other
// one proved. Each ref holds a commit whose tree is laid out as the store lays out its own
// records:
//
// | Ref | What its tree holds |
// |---|---|
// | `refs/skore/prints/<print key>/<mark>` | the prints of one print key made on one kind of machine, the texts they name, the key's kill and dry-run records, and `published` |
// | `refs/skore/trees/<tree>` | `units/<unit key>`, the units proven on the tree, one per line, and `passes/<pass key>`, an empty file per pass |
//
// A trusting machine reads both marks of a print key, and a skeptical one only `skeptical`
// (see `Mark`). Each machine writes only its own mark, so CI's pushes never race a laptop's.
//
// **A publish never forces.** It commits the merge of what the remote held, as last fetched,
// and what the local store holds, with the commit fetched as its parent. A push the remote
// rejects, because another machine pushed first, fetches again, merges again, and pushes once
// more; a second rejection drops the publish, which the next run makes again. A print ref
// keeps each unit's `PRINTS_PER_UNIT` most recently published prints: `published` lists when
// each print was last published, which is when a publishing run last made, adopted or skipped
// on it. Tree refs are never trimmed.
//
// **A run also publishes while it works** (`publishDuring`), so one that is killed has shared
// what it proved: the tree ref alone, since a print is made from the runner's whole
// recording, which is there only once the stages end.
//
// **Syncing never fails a run.** Every git call is bounded by `SYNC_TIME_LIMIT_MS`, and a
// sync that cannot finish answers why, for the caller to say in one line and carry on.

import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { markOf } from "./machine.ts"
import type { Mark } from "./recording/types.ts"
import { openStore, type PackedFile, type Store } from "./store.ts"

/** How long any one git call of a sync may take: a machine with no network loses only this. */
export const SYNC_TIME_LIMIT_MS = 10_000

const printRef = (key: string, mark: Mark): string => `refs/skore/prints/${key}/${mark}`
const treeRef = (tree: string): string => `refs/skore/trees/${tree}`

/** The file of a print ref that says when each of its prints was last published. */
const PUBLISHED = "published"

/** Where a sync runs: a directory of the repository, the remote, and the store. */
export interface Shared {
  readonly cwd: string
  readonly remote: string
  readonly store: Store
}

/** What one git call came to: its output, or why it failed, and whether by the time limit. */
type Answer =
  | { readonly ok: true; readonly out: Buffer }
  | { readonly ok: false; readonly why: string; readonly late: boolean }

/** The line of git's complaint worth repeating: its first `fatal:` or `error:`, else its last. */
const complaintOf = (err: string): string | undefined => {
  const lines = err.split("\n").map((l) => l.trim())
  const said = lines.filter((l) => l !== "")
  return said.find((l) => l.startsWith("fatal:") || l.startsWith("error:")) ?? said.at(-1)
}

/**
 * git in `cwd`, fed `input`, ended with every process it started where it takes longer than
 * `SYNC_TIME_LIMIT_MS`. It never prompts: a remote that wants a password fails.
 */
const git = async (
  cwd: string,
  args: readonly string[],
  input?: Buffer | string,
  env: Readonly<Record<string, string>> = {},
): Promise<Answer> => {
  const child = spawn("git", args, {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env },
    stdio: "pipe",
    // A group of its own, so the time limit ends the transport git started as well.
    detached: true,
  })
  const out: Buffer[] = []
  const err: Buffer[] = []
  child.stdout.on("data", (chunk: Buffer) => out.push(chunk))
  child.stderr.on("data", (chunk: Buffer) => err.push(chunk))
  child.stdin.on("error", () => undefined)
  child.stdin.end(input)
  const ended = once(child, "close").then(
    ([code]): Answer =>
      code === 0
        ? { ok: true, out: Buffer.concat(out) }
        : {
            ok: false,
            why: complaintOf(Buffer.concat(err).toString("utf8")) ?? `git ${args[0] ?? ""} failed`,
            late: false,
          },
    (error: unknown): Answer => ({ ok: false, why: String(error), late: false }),
  )
  const stop = new AbortController()
  const limit = delay(SYNC_TIME_LIMIT_MS, "late" as const, { signal: stop.signal })
  limit.catch(() => undefined)
  const first = await Promise.race([ended, limit])
  stop.abort()
  if (first !== "late") return first
  if (child.pid !== undefined) {
    try {
      process.kill(-child.pid, "SIGKILL")
    } catch {
      // Already gone.
    }
  }
  child.stdout.destroy()
  child.stderr.destroy()
  child.unref()
  const seconds = String(SYNC_TIME_LIMIT_MS / 1000)
  return { ok: false, why: `git ${args[0] ?? ""} took longer than ${seconds}s`, late: true }
}

const text = (answer: Answer): string | undefined =>
  answer.ok ? answer.out.toString("utf8").trim() : undefined

/** Why a sync stopped: what it says to a person. */
class Stopped extends Error {}

/** The output of git, or a stop where it failed. */
const must = async (
  cwd: string,
  args: readonly string[],
  input?: Buffer | string,
  env?: Readonly<Record<string, string>>,
): Promise<Buffer> => {
  const answer = await git(cwd, args, input, env)
  if (!answer.ok) throw new Stopped(answer.why)
  return answer.out
}

/**
 * Fetch each of `refs` the remote holds into the same ref here, and answer those it holds.
 * A ref the remote does not hold is no failure: nothing was published there yet.
 */
const fetchRefs = async (at: Shared, refs: readonly string[]): Promise<readonly string[]> => {
  const listed = (await must(at.cwd, ["ls-remote", at.remote, ...refs])).toString("utf8")
  const held = new Set(listed.split("\n").map((line) => line.split("\t")[1] ?? ""))
  const there = refs.filter((ref) => held.has(ref))
  if (there.length === 0) return []
  await must(at.cwd, [
    "fetch",
    "--quiet",
    "--no-tags",
    "--no-write-fetch-head",
    at.remote,
    ...there.map((ref) => `+${ref}:${ref}`),
  ])
  return there
}

/** The commit `ref` names here, or `undefined` where there is none. */
const commitAt = async (cwd: string, ref: string): Promise<string | undefined> =>
  text(await git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]))

/** A path a ref's tree may hold: names of a word's characters, none of them `..`. */
const safe = (path: string): boolean =>
  path.split("/").every((part) => /^[\w.-]+$/.test(part) && part !== "." && part !== "..")

/**
 * Every file of `commit`'s tree, by its path, read as git keeps it: no filter of the
 * repository's applies. A path that could leave the directory it is written to is left out.
 */
const filesOf = async (cwd: string, commit: string): Promise<ReadonlyMap<string, Buffer>> => {
  const listing = (await must(cwd, ["ls-tree", "-r", "-z", commit])).toString("utf8")
  const entries = listing
    .split("\0")
    .filter((e) => e !== "")
    .flatMap((entry) => {
      const [head = "", path = ""] = entry.split("\t")
      const [, type, sha] = head.split(" ")
      return type === "blob" && sha !== undefined && safe(path) ? [{ sha, path }] : []
    })
  const files = new Map<string, Buffer>()
  if (entries.length === 0) return files
  const batch = await must(cwd, ["cat-file", "--batch"], entries.map((e) => `${e.sha}\n`).join(""))
  let at = 0
  for (const { path } of entries) {
    const end = batch.indexOf(10, at)
    const size = Number(batch.subarray(at, end).toString("utf8").split(" ")[2])
    files.set(path, batch.subarray(end + 1, end + 1 + size))
    at = end + 1 + size + 1
  }
  return files
}

/** `published` as text: each print's path in the ref, by when it was last published. */
const timesOf = (published: Buffer | undefined): ReadonlyMap<string, number> =>
  new Map(
    (published?.toString("utf8") ?? "").split("\n").flatMap((line): [string, number][] => {
      const [ms, path] = line.split("\t")
      return path === undefined || Number.isNaN(Number(ms)) ? [] : [[path, Number(ms)]]
    }),
  )

/**
 * Write `files` under `dir`, each print dated when `published` says it was last published,
 * or long ago where it says nothing, so the store takes it as used then.
 */
const layOut = async (dir: string, files: ReadonlyMap<string, Buffer>): Promise<void> => {
  const times = timesOf(files.get(PUBLISHED))
  await Promise.all(
    [...files].map(async ([path, bytes]) => {
      if (path === PUBLISHED) return
      const to = join(dir, path)
      await mkdir(dirname(to), { recursive: true })
      await writeFile(to, bytes)
      if (!path.startsWith("prints/") || path.startsWith("prints/texts/")) return
      const when = (times.get(path) ?? 1000) / 1000
      await utimes(to, when, when)
    }),
  )
}

/** Run `use` with a directory of its own, removed after. */
const withScratch = async <A>(use: (dir: string) => Promise<A>): Promise<A> => {
  const dir = await mkdtemp(join(tmpdir(), "skore-sync-"))
  try {
    return await use(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** The marks of print refs a machine of `mark` reads. */
const readsOf = (mark: Mark): readonly Mark[] =>
  mark === "trusting" ? ["trusting", "skeptical"] : ["skeptical"]

/** Adopt what the tree ref of the commit `commit` holds into the store. */
const adoptTree = async (at: Shared, commit: string): Promise<void> => {
  const files = await filesOf(at.cwd, commit)
  await Promise.all(
    [...files].map(async ([path, bytes]) => {
      const [kind, key] = path.split("/")
      if (key === undefined) return
      if (kind === "passes") {
        await at.store.recordPass(key)
        return
      }
      if (kind !== "units") return
      const proven = new Set(await at.store.proven(key))
      const fresh = bytes
        .toString("utf8")
        .split("\n")
        .filter((u) => u !== "" && !proven.has(u))
      await at.store.prove(key, fresh)
    }),
  )
}

/**
 * Fetch the print refs of `prints` this machine reads, and the tree ref of `tree`, and adopt
 * what they hold into the store. Answers why it did not sync, or `undefined` where it did.
 */
export const fetchShared = async (
  at: Shared,
  keys: { readonly prints: readonly string[]; readonly tree: string | undefined },
): Promise<string | undefined> => {
  const reads = readsOf(markOf(at.store.machine))
  const printRefs = keys.prints.flatMap((key) =>
    reads.map((mark) => ({ key, ref: printRef(key, mark) })),
  )
  const tree = keys.tree === undefined ? [] : [treeRef(keys.tree)]
  try {
    const fetched = new Set(await fetchRefs(at, [...printRefs.map((p) => p.ref), ...tree]))
    for (const { key, ref } of printRefs.filter((p) => fetched.has(p.ref))) {
      // oxlint-disable-next-line no-await-in-loop -- one ref at a time, a few at most
      const files = await filesOf(at.cwd, ref)
      // oxlint-disable-next-line no-await-in-loop -- as above
      await withScratch(async (dir) => {
        await layOut(dir, files)
        await at.store.adopt(key, dir)
      })
    }
    for (const ref of tree.filter((r) => fetched.has(r)))
      // oxlint-disable-next-line no-await-in-loop -- one tree at most
      await adoptTree(at, ref)
    return undefined
  } catch (error) {
    if (error instanceof Stopped) return error.message
    throw error
  }
}

/** One file of a commit to be: its path in the tree, and where its bytes are now. */
type Entry = PackedFile

/** The blob of each of `entries`, written into the repository, by its path in the tree. */
const blobsOf = async (
  cwd: string,
  entries: readonly Entry[],
): Promise<ReadonlyMap<string, string>> => {
  if (entries.length === 0) return new Map()
  const out = await must(
    cwd,
    ["hash-object", "-w", "--no-filters", "--stdin-paths"],
    entries.map((e) => `${e.path}\n`).join(""),
  )
  const shas = out.toString("utf8").trim().split("\n")
  return new Map(entries.map((e, i) => [e.name, shas[i] ?? ""]))
}

/** What `commit`'s tree holds, a blob by its path, less `published`. */
const contentOf = async (
  cwd: string,
  commit: string | undefined,
): Promise<ReadonlyMap<string, string>> => {
  if (commit === undefined) return new Map()
  const listing = (await must(cwd, ["ls-tree", "-r", "-z", commit])).toString("utf8")
  return new Map(
    listing
      .split("\0")
      .filter((e) => e !== "")
      .flatMap((entry): [string, string][] => {
        const [head = "", path = ""] = entry.split("\t")
        const sha = head.split(" ")[2]
        return sha === undefined || path === PUBLISHED ? [] : [[path, sha]]
      }),
  )
}

const sameContent = (a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean =>
  a.size === b.size && [...a].every(([path, sha]) => b.get(path) === sha)

/** A machine's name for the commits it makes, which no setting of the repository's changes. */
const AUTHOR = {
  GIT_AUTHOR_NAME: "skore",
  GIT_AUTHOR_EMAIL: "skore@invalid",
  GIT_COMMITTER_NAME: "skore",
  GIT_COMMITTER_EMAIL: "skore@invalid",
}

/**
 * A commit of `entries` on `parent`, or `undefined` where it would hold what `parent` does
 * already, `published` aside: then there is nothing to push.
 */
const commitOf = async (
  cwd: string,
  entries: readonly Entry[],
  parent: string | undefined,
  message: string,
): Promise<string | undefined> => {
  const blobs = await blobsOf(cwd, entries)
  const content = new Map([...blobs].filter(([path]) => path !== PUBLISHED))
  if (sameContent(content, await contentOf(cwd, parent))) return undefined
  const tree = await withScratch(async (dir) => {
    const env = { GIT_INDEX_FILE: join(dir, "index") }
    const listing = [...blobs].map(([path, sha]) => `100644 ${sha}\t${path}\n`).join("")
    await must(cwd, ["update-index", "--add", "--index-info"], listing, env)
    return (await must(cwd, ["write-tree"], undefined, env)).toString("utf8").trim()
  })
  const parents = parent === undefined ? [] : ["-p", parent]
  const made = await must(
    cwd,
    ["commit-tree", "--no-gpg-sign", tree, ...parents, "-m", message],
    undefined,
    AUTHOR,
  )
  return made.toString("utf8").trim()
}

/** The entries of a print ref: the merge of what it held and this machine's records of `key`. */
const printEntries = async (
  at: Shared,
  dir: string,
  key: string,
  mark: Mark,
  parent: string | undefined,
): Promise<readonly Entry[]> => {
  if (parent !== undefined) await layOut(dir, await filesOf(at.cwd, parent))
  const merged = openStore(dir, at.store.machine)
  await merged.adopt(key, at.store.dir, mark)
  await merged.trim(key)
  const files = await merged.packed(key)
  const times = await Promise.all(
    files
      .filter((f) => f.name.endsWith(".json") && f.name.startsWith("prints/"))
      .map(async (f) => `${String(Math.round((await stat(f.path)).mtimeMs))}\t${f.name}\n`),
  )
  if (files.length === 0) return []
  const published = join(dir, PUBLISHED)
  await writeFile(published, times.toSorted().join(""))
  return [...files, { name: PUBLISHED, path: published }]
}

/** The entries of a tree ref: the merge of what it held and the store's units and passes under `keys`. */
const treeEntries = async (
  at: Shared,
  dir: string,
  keys: { readonly units: readonly string[]; readonly passes: readonly string[] },
  parent: string | undefined,
): Promise<readonly Entry[]> => {
  const held = parent === undefined ? new Map<string, Buffer>() : await filesOf(at.cwd, parent)
  const units = new Map<string, Set<string>>()
  for (const [path, bytes] of held) {
    if (!path.startsWith("units/")) continue
    units.set(
      path,
      new Set(
        bytes
          .toString("utf8")
          .split("\n")
          .filter((u) => u !== ""),
      ),
    )
  }
  for (const key of keys.units) {
    const path = `units/${key}`
    const own = units.get(path) ?? new Set<string>()
    // oxlint-disable-next-line no-await-in-loop -- a few keys at most
    for (const unit of await at.store.proven(key)) own.add(unit)
    if (own.size > 0) units.set(path, own)
  }
  const passes = new Set([...held.keys()].filter((p) => p.startsWith("passes/")))
  for (const key of keys.passes)
    // oxlint-disable-next-line no-await-in-loop -- a few keys at most
    if (await at.store.passed(key)) passes.add(`passes/${key}`)
  const entries: Entry[] = []
  for (const [name, of] of [
    ...units,
    ...[...passes].map((p): [string, Set<string>] => [p, new Set()]),
  ]) {
    const path = join(dir, name)
    // oxlint-disable-next-line no-await-in-loop -- written one at a time
    await mkdir(dirname(path), { recursive: true })
    // oxlint-disable-next-line no-await-in-loop -- as above
    await writeFile(
      path,
      [...of]
        .toSorted()
        .map((u) => `${u}\n`)
        .join(""),
    )
    entries.push({ name, path })
  }
  return entries
}

/**
 * Publish `ref` as the merge `entriesOf` makes on what it held, as last fetched; where the
 * remote rejects the push, fetch it again and try once more. Stops, saying why, where
 * neither push lands.
 */
const publishRef = async (
  at: Shared,
  ref: string,
  entriesOf: (dir: string, parent: string | undefined) => Promise<readonly Entry[]>,
): Promise<void> => {
  for (const attempt of [1, 2]) {
    // oxlint-disable-next-line no-await-in-loop -- the second attempt follows the first
    const parent = await commitAt(at.cwd, ref)
    // oxlint-disable-next-line no-await-in-loop -- as above
    const made = await withScratch(async (dir) => {
      const entries = await entriesOf(dir, parent)
      return entries.length === 0 ? undefined : commitOf(at.cwd, entries, parent, `skore: ${ref}`)
    })
    if (made === undefined) return
    // oxlint-disable-next-line no-await-in-loop -- as above
    const pushed = await git(at.cwd, [
      "push",
      "--quiet",
      "--no-verify",
      at.remote,
      `${made}:${ref}`,
    ])
    if (pushed.ok) {
      // oxlint-disable-next-line no-await-in-loop -- as above
      await must(at.cwd, ["update-ref", ref, made])
      return
    }
    if (pushed.late || attempt === 2) throw new Stopped(pushed.why)
    // Another machine pushed first: take what it pushed, and merge again.
    // oxlint-disable-next-line no-await-in-loop -- as above
    if ((await fetchRefs(at, [ref])).length === 0) throw new Stopped(pushed.why)
  }
}

/**
 * Publish the print refs of `prints` for this machine's mark, and the tree ref of `tree`
 * with the units and passes under `units` and `passes`, each the merge of what the remote
 * held and what the store holds. Answers why it did not sync, or `undefined` where it did.
 */
export const publishShared = async (
  at: Shared,
  keys: {
    readonly prints: readonly string[]
    readonly tree: string | undefined
    readonly units: readonly string[]
    readonly passes: readonly string[]
  },
): Promise<string | undefined> => {
  const mark = markOf(at.store.machine)
  try {
    for (const key of keys.prints)
      // oxlint-disable-next-line no-await-in-loop -- one ref at a time: the first failure stops the rest
      await publishRef(at, printRef(key, mark), (dir, parent) =>
        printEntries(at, dir, key, mark, parent),
      )
    if (keys.tree !== undefined)
      await publishRef(at, treeRef(keys.tree), (dir, parent) => treeEntries(at, dir, keys, parent))
    return undefined
  } catch (error) {
    if (error instanceof Stopped) return error.message
    throw error
  }
}

/** How long a run waits between one publish of its tree ref and the next. */
export const PUBLISH_EVERY_MS = 30_000

/**
 * Do `work`, publishing the tree ref of `tree` every `everyMs` until it ends. A publish that
 * finds nothing new since the last pushes nothing, two never overlap, and the first that fails
 * is the last. A failure goes unsaid: the publish the caller makes once this ends tries again,
 * and says why where it fails too. This ends only once a publish in progress has.
 */
export const publishDuring = async <A>(
  at: Shared,
  keys: {
    readonly tree: string | undefined
    readonly units: readonly string[]
    readonly passes: readonly string[]
  },
  everyMs: number,
  work: () => Promise<A>,
): Promise<A> => {
  const ended = new AbortController()
  const waited = (): Promise<boolean> =>
    delay(everyMs, true, { signal: ended.signal }).catch(() => false)
  const published = (): Promise<boolean> =>
    publishShared(at, { ...keys, prints: [] }).then(
      (why) => why === undefined,
      () => false,
    )
  const publishing = (async () => {
    // oxlint-disable-next-line no-await-in-loop -- one publish at a time, each after a wait
    while ((await waited()) && (await published()));
  })()
  try {
    return await work()
  } finally {
    ended.abort()
    await publishing
  }
}

/** The one line said where a sync with `remote` did not happen, for `why`. */
export const notSynced = (remote: string, why: string): string =>
  `skore: did not sync with ${remote}: ${why}\n`
