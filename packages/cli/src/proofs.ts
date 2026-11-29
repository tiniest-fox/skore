// `orkatest proofs publish | read | fetch <command>…`: a checkout's unit proofs and prints,
// carried to another machine through `origin`. The command is the run's, as it is written
// there, so the records are the ones its stages are kept under.
//
// The records stay on the machine that made them, so CI sees none of them, and a CI job
// that runs the suite runs everything — the safe default. To let CI skip what a laptop
// already proved, publish the records with the commit and fetch them on CI before the run:
//
//   orkatest proofs publish 'pnpm test'                       after the commit, nothing uncommitted
//   orkatest proofs fetch [--prints-from <tree>] 'pnpm test'  on CI, then run it as usual
//
// The published text is one line per unit, `<label>\t<platform part>\t<unit>`, under
// `refs/passes/<HEAD^{tree}>`, with the prints beside it under `prints/`. The commit's tree
// names it, so a merge commit CI builds finds the units when the base has not moved. Prints
// hold on any tree, so `--prints-from` takes them from the pull request's head instead.
//
// **A record crosses machines only when the machines match.** A unit proof is read only on
// its platform part, and a print only on its OS and architecture; under CI, a print that
// names an assumption is not used at all (see `trustsOn`).

import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { printKey, unitKey } from "@orkatest/core/keys"
import { platformPart } from "@orkatest/core/machine"
import { openStore, type PackedFile } from "@orkatest/core/store"
import { git, gitSays, workingTree } from "@orkatest/core/tree"
import { labelOf } from "./label.ts"
import { parse, storeDir } from "./options.ts"
import { PLUGINS, RESOLVERS } from "./plugins.ts"
import { Refused } from "./refused.ts"
import { resolveAll } from "./resolve.ts"

/** Where one tree's records are kept, here and on `origin`. */
const proofsRef = (tree: string): string => `refs/passes/${tree}`
const PROOFS_FILE = "proofs"
const PRINTS_DIR = "prints"

/** git with `input` on its stdin. */
const gitFed = (
  cwd: string,
  args: readonly string[],
  input: string,
  env: Readonly<Record<string, string>> = {},
): string =>
  execFileSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "ignore"],
  }).trim()

/** Run `use` with an index file no checkout reads. */
const withScratchIndex = <A>(use: (env: Readonly<Record<string, string>>) => A): A => {
  const dir = mkdtempSync(join(tmpdir(), "orkatest-proofs-"))
  try {
    return use({ GIT_INDEX_FILE: join(dir, "index") })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const hasOrigin = (cwd: string): boolean =>
  gitSays(cwd, ["remote", "get-url", "origin"]) !== undefined

const publishTo = (
  cwd: string,
  tree: string,
  text: string,
  prints: readonly PackedFile[],
): void => {
  const holding = withScratchIndex((env) => {
    const blob = gitFed(cwd, ["hash-object", "-w", "--stdin"], text)
    const blobs =
      prints.length === 0
        ? []
        : gitFed(
            cwd,
            ["hash-object", "-w", "--stdin-paths"],
            prints.map((p) => `${p.path}\n`).join(""),
          ).split("\n")
    const listing = [
      `100644 ${blob}\t${PROOFS_FILE}`,
      ...prints.map((p, i) => `100644 ${blobs[i] ?? ""}\t${PRINTS_DIR}/${p.name}`),
    ]
    gitFed(
      cwd,
      ["update-index", "--add", "--index-info"],
      listing.map((l) => `${l}\n`).join(""),
      env,
    )
    return git(cwd, ["write-tree"], env)
  })
  const commit = git(cwd, ["commit-tree", holding, "-m", `orkatest proofs for ${tree}`])
  const ref = proofsRef(tree)
  git(cwd, ["update-ref", ref, commit])
  // Forced: a later publish of the same tree holds every unit the earlier one did.
  git(cwd, ["push", "--force", "origin", `${ref}:${ref}`])
}

/** The text `origin` holds for `tree`, with its prints written under `prints` where given. */
const readFrom = (cwd: string, tree: string, prints: string | undefined): string | undefined => {
  if (!hasOrigin(cwd)) return undefined
  const ref = proofsRef(tree)
  if ((gitSays(cwd, ["ls-remote", "origin", ref]) ?? "") === "") return undefined
  git(cwd, ["fetch", "--no-tags", "origin", `+${ref}:${ref}`])
  if (
    prints !== undefined &&
    gitSays(cwd, ["cat-file", "-e", `${ref}:${PRINTS_DIR}`]) !== undefined
  ) {
    mkdirSync(prints, { recursive: true })
    withScratchIndex((env) => {
      git(cwd, ["read-tree", `${ref}:${PRINTS_DIR}`], env)
      git(cwd, ["checkout-index", "--all", "--force", `--prefix=${resolve(prints)}/`], env)
    })
  }
  return gitSays(cwd, ["cat-file", "blob", `${ref}:${PROOFS_FILE}`])
}

/** The units `text` holds for `label` on `part`. */
const provenIn = (text: string | undefined, label: string, part: string): readonly string[] =>
  (text ?? "").split("\n").flatMap((line) => {
    const [l, linePart, ...unit] = line.split("\t")
    return l === label && linePart === part && unit.length > 0 ? [unit.join("\t")] : []
  })

const headTree = (cwd: string): string => git(cwd, ["rev-parse", "HEAD^{tree}"])

/** `--prints-from <tree>`, taken off the arguments before the rest are parsed as a run's. */
const printsFrom = (args: readonly string[]): { from?: string; rest: readonly string[] } => {
  const at = args.indexOf("--prints-from")
  if (at === -1) return { rest: args }
  const from = args[at + 1]
  if (from === undefined) throw new Refused("--prints-from needs a tree")
  return { from, rest: args.filter((_, i) => i !== at && i !== at + 1) }
}

const USAGE =
  "proofs publish | read | fetch [--prints-from <tree>] [run options] <command>…, the run's command as written"

/** The label of every claimed stage `commands` resolve to, each once; `given` alone where named. */
const labelsOf = (
  root: string,
  commands: readonly string[],
  given: string | undefined,
): readonly string[] => {
  if (given !== undefined) return [given]
  const stages = resolveAll(root, commands, RESOLVERS, PLUGINS)
  const labels = stages.flatMap((stage) => {
    const plugin = PLUGINS.find((p) => p.claims(stage))
    return plugin === undefined ? [] : [labelOf(root, plugin, stage, undefined)]
  })
  return [...new Set(labels)]
}

export const proofs = (root: string, args: readonly string[]): Promise<number> => {
  const { from, rest } = printsFrom(args)
  const parsed = parse(rest)
  const [verb, ...commands] = parsed.commands
  if (from !== undefined && verb !== "fetch") throw new Refused("--prints-from is for fetch")
  if (verb !== "publish" && verb !== "read" && verb !== "fetch") throw new Refused(USAGE)
  const labels = labelsOf(root, commands, parsed.label)
  if (labels.length === 0)
    throw new Refused(
      `proofs ${verb}: name the run's command, or a --label, so its records are found`,
    )
  const store = openStore(storeDir(root, parsed.store))
  const part = platformPart(store.machine, parsed.across)
  const printsOf = (label: string) =>
    printKey({ label, machine: store.machine, sealed: parsed.sealed })
  const head = headTree(root)

  if (verb === "publish") {
    const dirty = git(root, ["status", "--porcelain"])
    // The ref is named by the commit's tree and the proofs were made on the working tree:
    // with anything uncommitted, the two are different files.
    if (dirty !== "")
      throw new Refused(`commit first — the proofs are published for the commit:\n${dirty}`)
    return (async () => {
      const tree = workingTree(root, parsed.ignoreGenerated)
      const lines: string[] = []
      const files: PackedFile[] = []
      for (const label of labels) {
        // oxlint-disable-next-line no-await-in-loop -- one label at a time, a few at most
        const units = await store.proven(
          unitKey({ tree, label, machine: store.machine, across: parsed.across }),
        )
        lines.push(...units.toSorted().map((u) => `${label}\t${part}\t${u}\n`))
        // oxlint-disable-next-line no-await-in-loop -- as above
        files.push(...(await store.packed(printsOf(label))))
      }
      if (lines.length === 0 && files.length === 0) {
        console.error(`nothing proven or printed on ${head}; published nothing.`)
        return 0
      }
      publishTo(root, head, lines.join(""), files)
      const count = files.filter((f) => f.name.endsWith(".json")).length
      console.error(
        `published ${String(lines.length)} unit(s) and ${String(count)} print(s) for ${head}.`,
      )
      return 0
    })()
  }

  if (verb === "read") {
    const text = readFrom(root, head, undefined)
    for (const label of labels)
      for (const unit of provenIn(text, label, part)) process.stdout.write(`${unit}\n`)
    return Promise.resolve(0)
  }

  // Only `fetch` is left.
  return (async () => {
    const hostDir = mkdtempSync(join(tmpdir(), "orkatest-host-prints-"))
    try {
      const tree = from ?? head
      const text = readFrom(root, head, tree === head ? hostDir : undefined)
      if (tree !== head) readFrom(root, tree, hostDir)
      const onTree = workingTree(root, parsed.ignoreGenerated)
      let units = 0
      let adopted = 0
      for (const label of labels) {
        const proven = provenIn(text, label, part)
        units += proven.length
        // oxlint-disable-next-line no-await-in-loop -- one label at a time, a few at most
        adopted += (await store.adopt(printsOf(label), hostDir)).length
        // oxlint-disable-next-line no-await-in-loop -- as above
        await store.prove(
          unitKey({ tree: onTree, label, machine: store.machine, across: parsed.across }),
          proven,
        )
      }
      console.error(
        `fetched ${String(units)} unit(s) proven on ${head} and the prints of ${String(adopted)} unit(s).`,
      )
      return 0
    } finally {
      rmSync(hostDir, { recursive: true, force: true })
    }
  })()
}
