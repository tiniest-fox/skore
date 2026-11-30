# Cache oxfmt per file

oxfmt runs whole, skipped only on a tree it passed on. Formatting is file-local, so a key
of each file's bytes, the formatter's configuration and its version is sound. The design,
and why oxlint is harder, is in `notes/2026-11/oxlint-oxfmt.md`.

**Trigger:** `fmt:check` is slow enough in a project using orkatest that skipping it per
file would matter. Settled by a file-local plugin shape beside runner plugins.
