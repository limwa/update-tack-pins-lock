# Releasing

This guide is for maintainers. Users of the action should read the
[README](README.md).

Users pin the action to the floating major tag,
`limwa/update-tack-pins-lock@v1`. A release creates the exact tag `vX.Y.Z`,
moves the floating tag `vX` to the same commit, and publishes a GitHub release
with generated notes.

## Cut a release

1. Merge the change to `main` and wait for CI on the merge commit to finish.
1. Open **Actions**, then **Release**, then **Run workflow**.
1. Leave the branch as `main`. The job skips any other branch.
1. Pick the bump and run the workflow.

Pick the bump by the change since the last release.

- `patch` for fixes.
- `minor` for new inputs or outputs that keep existing workflows working.
- `major` for a change that breaks existing workflows.

The first release must use `major`. It creates `v1.0.0` and `v1`. A first
`minor` or `patch` creates `v0.1.0` or `v0.0.1`, and the floating tag becomes
`v0`.

## What the workflow does

The workflow runs `node scripts/release/main.ts` on the head of `main`. It does
these steps in order.

1. Reads every check run on the commit and fails unless at least one exists and
   all of them are done. A check run must end as `success`, `skipped`, or
   `neutral`. Check runs of the Release workflow are not counted, including
   those of earlier Release runs on the same commit.
1. Picks the version. It takes the highest tag that matches `vX.Y.Z` and applies
   the bump. If the commit already has a `vX.Y.Z` tag, it reuses that tag and
   ignores the bump.
1. Pushes `vX.Y.Z` and `vX` to the commit in one atomic push. `vX` moves if it
   exists.
1. Creates the GitHub release with generated notes, unless a release for that
   tag exists.

The workflow writes the released version to the job summary.

The workflow does not wait for CI. If a check is still running, the run fails at
once and names it. This includes CodeQL, which finishes after the other jobs.
Run the workflow again when all checks are done. A failed check also fails the
run. Fix it on `main` and release the new commit.

## Resume a failed run

The release is safe to run again. Re-run the failed workflow run from the
**Actions** tab. A re-run uses the same commit. If the earlier run pushed the
tags and failed before it created the release, the re-run finds the tag on the
commit and creates the missing release.

If `main` moved since the failed run, do not start a new run. A new run would
release the newer commit with a new version.

## Publish to the Marketplace

The workflow cannot list the action on the GitHub Marketplace. Do this once by
hand. Open the release on GitHub, choose **Edit**, tick **Publish this Action to
the GitHub Marketplace**, and save.

## Immutable releases

You can enable immutable releases in the repository settings. GitHub then locks
each `vX.Y.Z` tag and its assets after publication. The floating `vX` tag has no
release of its own, so the workflow can still move it.

## Test the release script

The release logic is TypeScript under `scripts/release/`, built on Effect. Each
module has a `.test.ts` file next to it. The tests need Node.js and `git`. They
use no network. The GitHub tests use a fake HTTP client, and the Git tests use a
throwaway bare origin in a temporary directory.

```bash
pnpm install
pnpm test
```

The `JavaScript Tests` job in CI runs the same tests. Node runs the entry point
directly, so the scripts use `.ts` import extensions and no syntax that needs a
compiler. `pnpm run typecheck` enforces both.

Do not run `node scripts/release/main.ts` with a valid `BUMP` on your machine.
It pushes tags to `origin`.
