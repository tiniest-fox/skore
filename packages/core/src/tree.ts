// The checkout as git would hash it, and what changed since a tree.
//
// **The tree** is the checkout's files as `git write-tree` hashes them through a scratch
// copy of its index: tracked and untracked, committed or not, ignored files left out. Two
// checkouts holding the same files have the same tree, so a record made in one worktree
// is found in another.

import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

/** The files `.gitattributes` marks `linguist-generated`, as a pathspec. */
const GENERATED = ":(attr:linguist-generated)"

/** git in `cwd`, its output trimmed; throws where git fails. */
export const git = (
  cwd: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  }).trim()

/** What git says, or `undefined` where it fails. */
export const gitSays = (cwd: string, args: readonly string[]): string | undefined => {
  try {
    return git(cwd, args)
  } catch {
    return undefined
  }
}

/** The repository's directory every worktree shares, or `undefined` outside a repository. */
export const commonDir = (cwd: string): string | undefined =>
  gitSays(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"])

/** The top of the worktree holding `cwd`, or `undefined` outside a repository. */
export const topLevel = (cwd: string): string | undefined =>
  gitSays(cwd, ["rev-parse", "--show-toplevel"])

/**
 * The tree of the checkout at `cwd` as it would be committed. With `ignoreGenerated`, less
 * the files `.gitattributes` marks `linguist-generated`, so a change to only those keeps
 * the tree; nothing checks that the command never reads them.
 *
 * The scratch index keeps the real index's mtime: git takes an entry whose file is no older
 * than the index as racy and reads its content, which is what sees an edit made in the
 * second of the last commit to a file of the same size. A copy dated now would read it as
 * unchanged.
 */
export const workingTree = (cwd: string, ignoreGenerated = false): string => {
  const index = git(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"])
  const scratch = join(mkdtempSync(join(tmpdir(), "orkatest-index-")), "index")
  try {
    if (existsSync(index)) {
      copyFileSync(index, scratch)
      const { atime, mtime } = statSync(index)
      utimesSync(scratch, atime, mtime)
    }
    const env = { GIT_INDEX_FILE: scratch }
    git(cwd, ["add", "-A", "."], env)
    // After the `add`, because `add` refuses the attribute pathspec on older git.
    if (ignoreGenerated)
      git(cwd, ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", GENERATED], env)
    return git(cwd, ["write-tree"], env)
  } finally {
    rmSync(dirname(scratch), { recursive: true, force: true })
  }
}

/** Whether the repository at `cwd` holds `tree`. */
export const holdsTree = (cwd: string, tree: string): boolean =>
  gitSays(cwd, ["cat-file", "-e", `${tree}^{tree}`]) !== undefined

/**
 * Every file that differs between `from` and the checkout as it would be committed, from
 * the top of the worktree, less the files `.gitattributes` marks `linguist-generated`.
 */
export const diffSince = (cwd: string, from: string): readonly string[] => {
  const tree = workingTree(cwd)
  const names = git(cwd, [
    "diff",
    "--name-only",
    "--no-renames",
    from,
    tree,
    "--",
    `:(exclude,attr:linguist-generated)`,
  ])
  return names.split("\n").filter((name) => name !== "")
}

/**
 * Where the branch began: its merge base with `base`, the commit it was cut from, where
 * that is given and held; otherwise where it left the default branch, which `origin/HEAD`
 * names, then `main`, then `HEAD` itself.
 */
export const branchBase = (cwd: string, base: string | undefined): string => {
  if (base !== undefined && gitSays(cwd, ["cat-file", "-e", `${base}^{commit}`]) !== undefined) {
    const began = gitSays(cwd, ["merge-base", "HEAD", base])
    if (began !== undefined) return began
  }
  const remote =
    gitSays(cwd, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]) ??
    "origin/main"
  return (
    gitSays(cwd, ["merge-base", "HEAD", remote]) ??
    gitSays(cwd, ["merge-base", "HEAD", "main"]) ??
    "HEAD"
  )
}
