# Sequencing

- All work reaches `main` through a pull request: every plan that changes a tracked file
  ends with a `pull-request` step, except a release, below.
- Most work runs `scope-and-approach`, then the step that does the work (usually
  `build`), then `exercise`, then `review`, then `pull-request`.
- Every plan that changes behavior keeps `README.md`, `CLAUDE.md` and the `site/` page true
  in the same change: the step that changes the behavior updates them, before `review`.
- A plan that raises the version in `packages/cli/package.json` is a release:
  - It starts with a quick audit, in a `write-docs` step: everything changed since the last
    `v*` tag is accounted for in `README.md`, `site/index.html`, `site/llms.txt` and
    `CHANGELOG.md`. Gaps are fixed before `pull-request`.
  - It ends, after `pull-request`, with an `operator` step held by `wait_for: "merged"`. That
    step pushes an annotated tag `v<version>`, with the tag name as its message, on the pull
    request's merge commit on `main`. `<version>` is exactly what `packages/cli/package.json`
    says at that commit, or the `release` workflow fails.
