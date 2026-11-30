# Sequencing

- All work reaches `main` through a pull request: every plan that changes a tracked file
  ends with a `pull-request` step.
- Most work runs `scope-and-approach`, then the step that does the work (usually
  `build`), then `exercise`, then `review`, then `pull-request`.
- Every plan that changes behavior keeps `README.md`, `CLAUDE.md` and the `site/` page true
  in the same change: the step that changes the behavior updates them, before `review`.
