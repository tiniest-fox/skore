# Prints for RSpec

**Status, 2026-12-01:** written when the rspec plugin shipped with unit proofs only. Frozen.
It decides not to build a Ruby recording hook yet. The deferred work is
`notes/todo/ruby-prints.md`.

## The decision

**Not yet.** A Ruby recording hook is possible, but the version skore could build now
would skip a spec file on a changed tree only when no Ruby file the suite loaded has
changed. The version that judges code method by method needs each spec file in a process
of its own, and an answer for the database. Each of those is a design of its own.

- **No project runs the rspec plugin yet**, so nothing has measured what unit proofs leave
  undone.
- **Almost all code is loaded before a spec file could be claimed**, so it matches only on
  exact bytes. See below.
- **Rails specs would mostly keep no print**, because of database connections and C
  extensions.
- **The hook would be a second hook in a second language.** Neither oxlint nor the types
  in `recording/decode.ts` check Ruby, as nothing checks `rspec-units.rb` today.

## What carries over from the Node hook

**Method coverage stands in for V8's uncalled functions.** Measured on Ruby 4.0.1:

- `Coverage.start(methods: true)` reports every method of a covered file, with its call
  count and its source range as start and end line and column. A `define_method` block is
  reported as a method too.
- `Coverage.result(clear: true, stop: false)` returns the counts and sets them back to 0,
  so the hook can read one window per spec file and keep measuring.
- A file loaded before `Coverage.start` is missing from every result. So the hook would
  have to start through `RUBYOPT=-r`, as the Node hook starts through
  `NODE_OPTIONS=--import`, before anything the project loads.
- Ruby has one coverage state per process. A second `Coverage.start` or `Coverage.setup`
  raises `coverage measurement is already setup`. So a hook that uses coverage breaks a
  suite that runs SimpleCov, and `clear: true` would empty the counts SimpleCov reports.

**The span an edit may touch could be found in Ruby.** `recording/allowance.ts` lexes
JavaScript to find a function's block body. A Ruby hook could find a method's body with
Prism, which Ruby has shipped since 3.3, and write plain spans. TypeScript would need no
Ruby lexer. As in `allowance.ts`, the `def` line and its parameters stay outside the span.

**The rest of the print format fits**: facts about paths, scripts with `fresh` and
`uncalled`, and `unsure`. `BY_FUNCTION` in `recording/rules.ts` would gain `.rb`.

**A spec file's examples do not run together.** Under `--order random`, RSpec shuffles
top-level groups across files. `rspec-units.rb` already counts top-level groups per file.
A hook would read a coverage window per top-level group and add it to the group's file.

## Why most code would match only on exact bytes

**RSpec loads every spec file before it runs any example.** Code the spec files load is in
the process before the first example. `RSpec.describe User` resolves `User` when the file
loads, so even code Rails autoloads is loaded in that phase. A Rails app also loads all of
`app/` at boot where `CI` is set: Rails 7 generates `config.eager_load = ENV["CI"].present?`
in `config/environments/test.rb`.

**A file loaded before the claim is not fresh, for two reasons.**

- **Earlier calls leave state.** A spec file may depend on a memoized value or class-level
  state that an earlier spec file's calls set, without calling the method itself. This is
  why the Node hook keeps a script that is not `fresh` whole (`Script` in
  `recording/types.ts`).
- **Load-time code configures behavior that no call of the file's own reaches.** A model's
  `validates` line runs when the class body loads. A spec that calls `user.valid?` calls a
  method of ActiveModel, never one in `user.rb`. A window of method coverage would show no
  call into `user.rb`, and the spec still depends on its bytes.

So a print would have to name every Ruby file loaded before its window as an input, by
exact bytes. In a Rails app that is nearly all of `app/`, `config/` and `lib/`, for every
spec file. A print would then skip only when a spec file, or a file no Ruby code loads,
changed.

**Only a process per spec file makes code fresh.** One design would fork the process after
boot and before each spec file loads. Then code that the spec file loads is fresh for it.
That is no longer running the command as written. A forked database connection has to
reconnect, `before(:suite)` runs once per fork, and skore would have to merge the forks'
output.

**Method coverage pays for nothing until then.** A first hook could leave `Coverage` out
and record exact bytes of every loaded file. That also avoids the SimpleCov conflict.

## What the hook would have to patch

In Node, every file read goes through `fs` and every process start goes through
`child_process`. The Node hook patches those modules and writes `unsure` for an `fs`
function it does not know. Ruby spreads the same calls across several classes:

| What               | Where Ruby has it                                                                                  |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| reads and writes   | `File` and `IO` (`read`, `binread`, `readlines`, `foreach`, `open`, `new`, `write`), `Kernel#open` |
| existence and stat | `File.exist?`, `file?`, `directory?`, `stat`, `lstat`, and `File::Stat`                            |
| listings           | `Dir.glob`, `Dir[]`, `children`, `entries`, `each_child`, `exist?`                                 |
| loaded code        | `require`, `load`, `autoload`, and `$LOADED_FEATURES`                                              |
| process starts     | `Kernel#system`, backticks, `exec`, `spawn`, `Process.spawn`, `IO.popen`, `fork`                   |

`Open3` and `FileUtils` are built on these, so the patches cover them. A patch sees only a
call that goes through the Ruby method, so C code that calls the C function directly
passes every patch.

## C extensions

Ruby projects load C extensions far more than Node projects load addons: `nokogiri`, `pg`,
`mysql2`, `sqlite3`, `bcrypt`, `msgpack`, `ffi`, `bootsnap`. Their reads, writes and sockets
pass every Ruby patch.

The Node hook keeps a loaded addon as an input by its bytes, and its own reads under the
`lockfile` assumption. `Gemfile.lock` could serve as that lockfile, but Bundler compiles
most extensions on the machine at install, against system libraries that the lockfile
does not pin. The extension's own bytes cover that. What the extension reads at run time
does not show: `sqlite3` opens a database file, and `bootsnap` reads its cache under
`tmp/cache`. So a Ruby hook would need a list of extensions known to read nothing on their
own, and would doubt every other one. skore would have to keep that list.

## Database connections in Rails specs

`pg` and `mysql2` open their socket in C, through `libpq` and `libmysqlclient`, so a patch
on `Socket` never sees it. The hook would have to doubt the connection where ActiveRecord
connects, or where the adapter's extension loads.

The database also holds state outside the tree. The schema comes from `db/schema.rb`, the
rows come from fixtures and factories, and an example may leave rows behind that a later
example reads. The Node hook writes `unsure` for a connection to the network. The same
rule makes every Rails spec that touches the database keep no print: most model, request
and system specs.

A named assumption could accept the connection, as `tmpdir` accepts a write under the temp
directory: "the test database holds only what the schema and the suite's own setup put
there, and every example rolls back". No recording can check that promise. A suite with
`use_transactional_fixtures = false`, a truncation strategy, or rows made in
`before(:all)` breaks it, and a wrong skip passes a failing spec. Whether skore offers that
assumption is a decision for when the hook is built.

## The trigger

**Trigger:** a project runs its RSpec suite through `skore -- bundle exec rspec`, and its
runs on a changed tree are slow enough that someone asks for spec files to skip there.

**Settled by** measuring that suite first: how many of its spec files make no database
connection and load no C extension that reads files on its own. Build the first hook,
which records exact bytes of every loaded file and uses no coverage, only if that share is
large enough to matter. Leave method coverage until spec files run in a process each.
