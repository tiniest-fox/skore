# Print RSpec spec files

The rspec plugin keeps unit proofs only, so a spec file is skipped only on the tree it
passed on. `notes/2026-12/ruby-prints.md` decides against a Ruby recording hook for now,
and says what a first hook would record.

**Trigger:** a project runs its RSpec suite through `skore -- bundle exec rspec`, and its
runs on a changed tree are slow enough that someone asks for spec files to skip there.
Settled by measuring how many of that suite's spec files make no database connection and
load no C extension that reads files on its own, then by the first hook the note describes
if that share is large enough to matter.
