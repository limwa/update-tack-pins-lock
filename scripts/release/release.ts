import { Effect, Option } from 'effect'
import { gate } from './checks.ts'
import { Git } from './git.ts'
import { GitHub } from './github.ts'
import {
  type Bump,
  bumpVersion,
  latestVersion,
  majorTag,
  versionTag
} from './version.ts'

export interface ReleaseInput {
  readonly bump: Bump
  readonly sha: string
  // The current workflow run. Without it the gate counts every check run.
  readonly runId: Option.Option<string>
}

export interface Released {
  readonly version: string
  readonly major: string
  // False when the GitHub release already existed.
  readonly created: boolean
}

// Every step converges, so a failed run can run again. A commit that already
// carries a version tag keeps that version and only the missing steps run.
export const release = Effect.fn('release')(function* (input: ReleaseInput) {
  const git = yield* Git
  const github = yield* GitHub
  const { bump, sha, runId } = input

  const releaseSuites = yield* Option.match(runId, {
    onNone: () => Effect.succeed(new Set<number>()),
    onSome: (id) => github.releaseSuites(id, sha)
  })
  yield* gate(sha, yield* github.checkRuns(sha), releaseSuites)

  const next = yield* Option.match(latestVersion(yield* git.tagsAt(sha)), {
    onSome: Effect.succeed,
    onNone: () =>
      Effect.map(git.versionTags, (tags) =>
        bumpVersion(latestVersion(tags), bump)
      )
  })
  const version = versionTag(next)
  const major = majorTag(next)

  yield* git.pushTags(sha, version, major)

  const exists = yield* github.releaseExists(version)
  if (!exists) {
    yield* github.createRelease(version)
  }
  return { version, major, created: !exists } satisfies Released
})
