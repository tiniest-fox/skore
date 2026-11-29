// logic: the rules the hook records by and the print is built by, written once.
//
// Orkestra restated each of these by hand inside its hook, which ran type-stripped and
// could import nothing. Here the hook imports this file, so it imports nothing at runtime
// but `./types.ts`: the hook loads it before patching anything, and it must never read a
// file itself.

/** Where pnpm keeps every package it installed, which its lockfile stands for. */
export const pnpmStore = (sep: string): string => `${sep}node_modules${sep}.pnpm${sep}`

/**
 * A store entry whose bytes the lockfile does not pin: a `file:` or `link:` dependency, whose
 * entry the lockfile names by path alone and which holds the project's own files, and the
 * links pnpm hoists under `.pnpm/node_modules/`, which may lead to a workspace's source.
 */
export const UNPINNED = /^(?:node_modules$|.*@(?:file|link)\+)/

/**
 * The files whose edits may be judged function by function: source, not a dependency's.
 * JSX is left out because the lexer reads its text as code.
 */
const BY_FUNCTION = /\.[cm]?[jt]s$/

/**
 * Whether the hook keeps a script's text. The store also refuses a path outside the
 * checkout (`eligible`); the hook cannot know the checkout — a runner may work in a
 * directory below it — so it keeps the text of every such path instead.
 */
export const keepsText = (path: string): boolean =>
  !path.includes("node_modules/") && BY_FUNCTION.test(path)

/** Whether the print may judge a file, by the path the checkout names it, function by function. */
export const eligible = (path: string): boolean => !path.startsWith("/") && keepsText(path)

/**
 * The entry of pnpm's store holding `path` — `node_modules/.pnpm/<name>@<version>` — where
 * the lockfile pins that entry's bytes; `undefined` for any other path.
 */
export const storeEntryWith = (path: string, sep: string): string | undefined => {
  const store = pnpmStore(sep)
  const at = path.indexOf(store)
  if (at === -1) return undefined
  const entry = path.slice(at + store.length).split(sep)[0] ?? ""
  return entry === "" || UNPINNED.test(entry)
    ? undefined
    : path.slice(0, at + store.length + entry.length)
}
