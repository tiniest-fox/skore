// shell: the commands a `sh -c` script runs, for the hook to judge one by one.
//
// The grammar is deliberately small. A script either falls entirely inside it, and every
// command it can run is listed here with its literal arguments, or it is refused and the
// hook doubts the whole shell, as it would without this file. So nothing that expands —
// a variable, a command substitution, a glob, a tilde, a brace — is accepted, and neither
// is a builtin that changes what a later command sees, such as `cd` or `export`.
//
// Nothing here imports anything at runtime, so the hook may import it.

/** One command of a script: its words, and the files its redirects name, as written. */
export interface ShellCommand {
  readonly argv: readonly string[]
  /** A builtin that reads nothing, such as `echo`: only its redirects are left to judge. */
  readonly builtin: boolean
  /** The targets of its `<` redirects. */
  readonly reads: readonly string[]
  /** The targets of its `>` and `>>` redirects. */
  readonly writes: readonly string[]
}

/** Builtins that read no file and change nothing a later command sees. */
const READS_NOTHING = new Set(["echo", "true", "false", ":", "exit"])

/**
 * Builtins and reserved words that change what later commands see or run, or what a
 * command's words mean, so the commands around them cannot be judged alone.
 */
const REFUSED = new Set([
  "cd",
  ".",
  "source",
  "eval",
  "exec",
  "export",
  "set",
  "test",
  "[",
  "if",
  "then",
  "elif",
  "else",
  "fi",
  "for",
  "while",
  "until",
  "do",
  "done",
  "case",
  "esac",
  "in",
  "function",
  "select",
  "!",
])

/** Characters that end an unquoted word. */
const BREAKS = new Set([" ", "\t", "\n", ";", "&", "|", "<", ">"])

/** Characters that expand, group or escape when unquoted, which the grammar refuses. */
const EXPANDS = new Set(["$", "`", "\\", "*", "?", "[", "~", "{", "}", "(", ")", "#", "!"])

/** A leading `NAME=value`, which sets the environment of the command it starts. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

type Token =
  | { readonly kind: "word"; readonly text: string; readonly raw: string }
  | { readonly kind: "redirect"; readonly op: "<" | ">" | ">>" | "2>&1" }
  | { readonly kind: "separator"; readonly op: "&&" | "||" | ";" | "|" | "\n" }

const OPERATORS: readonly (readonly [string, Token])[] = [
  ["2>&1", { kind: "redirect", op: "2>&1" }],
  [">>", { kind: "redirect", op: ">>" }],
  ["&&", { kind: "separator", op: "&&" }],
  ["||", { kind: "separator", op: "||" }],
  [">", { kind: "redirect", op: ">" }],
  ["<", { kind: "redirect", op: "<" }],
  [";", { kind: "separator", op: ";" }],
  ["|", { kind: "separator", op: "|" }],
  ["\n", { kind: "separator", op: "\n" }],
]

/** One word from `at`: its text with the quotes taken off, and where it ends. */
const wordAt = (
  script: string,
  at: number,
): { readonly text: string; readonly end: number } | undefined => {
  let text = ""
  let i = at
  while (i < script.length) {
    const char = script.charAt(i)
    if (BREAKS.has(char)) break
    if (char === "'" || char === '"') {
      const close = script.indexOf(char, i + 1)
      if (close === -1) return undefined
      const quoted = script.slice(i + 1, close)
      if (char === '"' && /[$`\\]/.test(quoted)) return undefined
      text += quoted
      i = close + 1
    } else if (EXPANDS.has(char)) return undefined
    else {
      text += char
      i += 1
    }
  }
  return { text, end: i }
}

/** The script as words, redirects and separators, or `undefined` outside the grammar. */
const tokensOf = (script: string): Token[] | undefined => {
  const tokens: Token[] = []
  let i = 0
  while (i < script.length) {
    const char = script.charAt(i)
    if (char === " " || char === "\t") {
      i += 1
      continue
    }
    const operator = OPERATORS.find(([op]) => script.startsWith(op, i))
    if (operator !== undefined) {
      const [op, token] = operator
      const after = script.charAt(i + op.length)
      // `<<`, `<>`, `>&`, `>|` and `2>&12` are all outside the grammar.
      const joined = op === "2>&1" ? after !== "" && !BREAKS.has(after) : /[<>&|]/.test(after)
      if (token.kind === "redirect" && joined) return undefined
      tokens.push(token)
      i += op.length
      continue
    }
    if (char === "&") return undefined
    const word = wordAt(script, i)
    if (word === undefined) return undefined
    // A word of digits right before a redirect names a descriptor: only `2>&1` is accepted.
    if (/^\d+$/.test(script.slice(i, word.end)) && /[<>]/.test(script.charAt(word.end)))
      return undefined
    tokens.push({ kind: "word", text: word.text, raw: script.slice(i, word.end) })
    i = word.end
  }
  return tokens
}

/** Every command `script` can run, in order, or `undefined` for a script outside the grammar. */
export const shellCommands = (script: string): readonly ShellCommand[] | undefined => {
  const tokens = tokensOf(script)
  if (tokens === undefined) return undefined
  const commands: ShellCommand[] = []
  let argv: string[] = []
  let reads: string[] = []
  let writes: string[] = []
  // Whether the last separator was `&&`, `||` or `|`, which a command has to follow.
  let owed = false
  const finish = (): boolean => {
    const [name] = argv
    if (name === undefined) return false
    commands.push({ argv, builtin: READS_NOTHING.has(name), reads, writes })
    argv = []
    reads = []
    writes = []
    return true
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token === undefined) return undefined
    if (token.kind === "word") {
      if (argv.length === 0 && (REFUSED.has(token.text) || ASSIGNMENT.test(token.raw)))
        return undefined
      argv.push(token.text)
    } else if (token.kind === "redirect") {
      if (token.op === "2>&1") continue
      const target = tokens[i + 1]
      if (target?.kind !== "word" || target.text === "") return undefined
      i += 1
      if (target.text === "/dev/null") continue
      if (token.op === "<") reads.push(target.text)
      else writes.push(target.text)
    } else if (argv.length > 0 || reads.length > 0 || writes.length > 0) {
      // A command with only redirects is refused, as is a separator after nothing.
      if (!finish()) return undefined
      owed = token.op !== ";" && token.op !== "\n"
    } else if (token.op !== "\n") return undefined
  }
  if (argv.length > 0 || reads.length > 0 || writes.length > 0) {
    if (!finish()) return undefined
  } else if (owed) return undefined
  return commands
}
