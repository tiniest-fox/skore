# Sequencing

- All work reaches `main` through a pull request: every plan that changes a tracked file
  ends with a `pull-request` step.
- Most work runs `scope-and-approach`, then the step that does the work (usually
  `build`), then `exercise`, then `review`, then `pull-request`.
