// The arguments of a run.

import { ACROSS, type Across } from "@skore/core/machine"
import { Refused } from "./refused.ts"

export const USAGE = `usage: skore [options] <command>…
       skore [options] -- <word>…
       skore changed [--select <file>] [--since-tree <tree>] [--base <commit>]

options:
  --label <name>         what units and prints are kept under (default: the stage's own)
  --seal <tool>          a tool a test may run in a directory it made and still be printed; repeatable
  --explain              after the run, say why each test file that ran had to
  --top <n>              after the run, list the <n> files the most test files depend on
  --no-prints            record nothing, and skip on no print
  --no-units             keep no unit proofs
  --no-pass-cache        run every unclaimed stage, even on a tree it passed on
  --across platform|os   what unit proofs and passes may cross (default: platform)
  --ignore-generated     leave files .gitattributes marks linguist-generated out of the tree
  --related              run only the test files related to what changed
  --select <file>        the project's reads: and held_back: tables, for --related
  --since-tree <tree>    measure change from this tree (default: the last pass here)
  --base <commit>        the commit the branch was cut from
  --parallel             start consecutive unclaimed stages together
  --keep-going           run every claimed stage after a failure
  --store <dir>          where records are kept (default: <git common dir>/skore)
  --sync <remote>        fetch records from the git remote before the run, and publish them to it during and after`

/** What the arguments ask for. */
export interface Parsed {
  readonly commands: readonly string[]
  readonly label: string | undefined
  readonly sealed: readonly string[]
  readonly prints: boolean
  readonly units: boolean
  readonly passCache: boolean
  readonly across: Across
  readonly ignoreGenerated: boolean
  readonly related: boolean
  readonly select: string | undefined
  readonly sinceTree: string | undefined
  readonly base: string | undefined
  readonly parallel: boolean
  readonly keepGoing: boolean
  readonly store: string | undefined
  readonly explain: boolean
  /** How many of the files the most test files depend on to list, where asked. */
  readonly top: number | undefined
  /** The git remote records are fetched from and published to, where one is named. */
  readonly sync: string | undefined
}

const SWITCHES = new Set([
  "--explain",
  "--no-prints",
  "--no-units",
  "--no-pass-cache",
  "--ignore-generated",
  "--related",
  "--parallel",
  "--keep-going",
])
export const VALUED: ReadonlySet<string> = new Set([
  "--label",
  "--seal",
  "--across",
  "--select",
  "--since-tree",
  "--base",
  "--store",
  "--sync",
  "--top",
])

/** The arguments as options and commands; refused, saying why, where one is malformed. */
export const parse = (args: readonly string[]): Parsed => {
  const switches = new Set<string>()
  const values = new Map<string, string[]>()
  const commands: string[] = []
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? ""
    if (arg === "--") {
      const words = args.slice(at + 1)
      if (words.length > 0) commands.push(words.join(" "))
      break
    }
    if (SWITCHES.has(arg)) switches.add(arg)
    else if (VALUED.has(arg)) {
      const value = args[at + 1]
      if (value === undefined || value.startsWith("--")) throw new Refused(`${arg} needs a value`)
      values.set(arg, [...(values.get(arg) ?? []), value])
      at += 1
    } else if (arg.startsWith("--")) throw new Refused(`${arg}: no such option`)
    else commands.push(arg)
  }
  const one = (name: string): string | undefined => values.get(name)?.at(-1)
  const across = one("--across") ?? "platform"
  const known = ACROSS.find((a) => a === across)
  if (known === undefined) throw new Refused(`--across ${across}: platform or os`)
  const select = one("--select")
  if (select !== undefined && !switches.has("--related"))
    throw new Refused("--select needs --related")
  const top = one("--top")
  if (top !== undefined && (!/^\d+$/.test(top) || Number(top) === 0))
    throw new Refused(`--top ${top}: a whole number of 1 or more`)
  return {
    commands,
    label: one("--label"),
    sealed: values.get("--seal") ?? [],
    prints: !switches.has("--no-prints"),
    units: !switches.has("--no-units"),
    passCache: !switches.has("--no-pass-cache"),
    across: known,
    ignoreGenerated: switches.has("--ignore-generated"),
    related: switches.has("--related"),
    select,
    sinceTree: one("--since-tree"),
    base: one("--base"),
    parallel: switches.has("--parallel"),
    keepGoing: switches.has("--keep-going"),
    store: one("--store"),
    explain: switches.has("--explain"),
    top: top === undefined ? undefined : Number(top),
    sync: one("--sync"),
  }
}
