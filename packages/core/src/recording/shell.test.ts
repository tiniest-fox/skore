import { describe, expect, it } from "vitest"
import { shellCommands } from "./shell.ts"

/** A command that runs a tool, with no redirects. */
const run = (...argv: string[]) => ({ argv, builtin: false, reads: [], writes: [] })

describe("shellCommands, accepting", () => {
  it.each([
    ["git init -q", [run("git", "init", "-q")]],
    ["  git\tinit  ", [run("git", "init")]],
    ["", []],
    ["git commit -m 'a $b `c` \\d'", [run("git", "commit", "-m", "a $b `c` \\d")]],
    ['git commit -m "a b"', [run("git", "commit", "-m", "a b")]],
    [`a"b"'c' "" x=y`, [run("abc", "", "x=y")]],
    ["a && b || c; d | e\nf", [run("a"), run("b"), run("c"), run("d"), run("e"), run("f")]],
    ["a;", [run("a")]],
    ["\n\na\n\nb\n", [run("a"), run("b")]],
    ["a &&\n  b", [run("a"), run("b")]],
    ["vitest run 2>&1", [run("vitest", "run")]],
    ["a >/dev/null 2>&1", [run("a")]],
    ["a < /dev/null", [run("a")]],
  ])("%j", (script, commands) => {
    expect(shellCommands(script)).toEqual(commands)
  })

  it("lists each redirect's target, read or written", () => {
    expect(shellCommands("sort < in.txt > out.txt >> 'log file'")).toEqual([
      { argv: ["sort"], builtin: false, reads: ["in.txt"], writes: ["out.txt", "log file"] },
    ])
  })

  it("marks the builtins that read nothing, keeping their redirects", () => {
    expect(shellCommands("echo x >> ../outside && true; false || : && exit 1")).toEqual([
      { argv: ["echo", "x"], builtin: true, reads: [], writes: ["../outside"] },
      { argv: ["true"], builtin: true, reads: [], writes: [] },
      { argv: ["false"], builtin: true, reads: [], writes: [] },
      { argv: [":"], builtin: true, reads: [], writes: [] },
      { argv: ["exit", "1"], builtin: true, reads: [], writes: [] },
    ])
  })
})

describe("shellCommands, refusing", () => {
  it.each([
    // What expands, escapes or groups.
    "git init $X",
    "echo ${X}",
    "echo `pwd`",
    'echo "$X"',
    'echo "`pwd`"',
    'echo "a\\"b"',
    "echo a\\ b",
    "ls *.js",
    "ls a?",
    "ls [ab]",
    "ls ~",
    "echo {a,b}",
    "(cd x && ls)",
    "{ a; }",
    "echo a # comment",
    "! a",
    // Unclosed quotes.
    "echo 'a",
    'echo "a',
    // Here-docs and other redirects.
    "cat <<EOF\nx\nEOF",
    "cat <<< x",
    "a <> f",
    "a >| f",
    "a >&2",
    "a 2>/dev/null",
    "a 1> f",
    "a 2>&12",
    "a >",
    "a > ''",
    "a > && b",
    "> f",
    // Separators outside the grammar, or with no command beside them.
    "a & b",
    "a &",
    "a |& b",
    "&& a",
    "a && && b",
    "a ;; b",
    "; a",
    "a &&",
    "a |\n",
    // Assignments, and the builtins that change what a later command sees.
    "X=1 vitest",
    "a && X=1 b",
    "cd x && ls",
    ". ./env.sh",
    "source ./env.sh",
    "eval ls",
    "exec ls",
    "export X",
    "set -e",
    "test -f x",
    '"[" -f x ]',
    '"cd" x',
    "if a; then b; fi",
    "for x in a; do b; done",
  ])("%j", (script) => {
    expect(shellCommands(script)).toBeUndefined()
  })
})
