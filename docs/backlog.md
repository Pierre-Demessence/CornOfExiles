# Backlog

Next ID: B2

Everything not done yet. One line per item, with a `B<n>` ID that is never
renumbered or reused, and a pointer (file plus function or component name, not
a line number) where relevant. Delete an item in the same commit that
completes it, and bump `Next ID:` when adding one.

## Bugs

- B1 `src/world/world.test.ts` kills its Vitest worker with a native exit code (3221225477 or 2147483651) in about two runs of three, alone or in `npm test`; seen from M1.7 on, with no code of the test's import graph changed, and on a 13th-gen Intel CPU. Cause unknown: not yet tried on another machine or Node version.

## Tech debt

## Ideas
