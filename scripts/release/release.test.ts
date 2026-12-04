import { assert, describe, it } from '@effect/vitest'
import { Array as Arr, Effect, Layer, Option, Record } from 'effect'
import { type CheckRun } from './checks.ts'
import { Git, GitError } from './git.ts'
import { GitHub } from './github.ts'
import { release, type ReleaseInput } from './release.ts'

const HEAD = 'headsha'
const OLDER = 'oldersha'

const run = (
  name: string,
  status: string,
  conclusion: string | null,
  suite: number
): CheckRun => ({ name, status, conclusion, check_suite: { id: suite } })

const passing = [run('ci', 'completed', 'success', 1)]

interface World {
  // Tag name to commit, like the repository's tags.
  readonly tags?: Record<string, string>
  readonly checks?: readonly CheckRun[]
  readonly releases?: readonly string[]
  // The suites of the release workflow, as GitHub reports them.
  readonly releaseSuites?: readonly number[]
  // Makes every push fail, like a version tag that lives at another commit.
  readonly pushFails?: boolean
}

// In-memory Git and GitHub. The ledger records every write.
const world = (setup: World = {}) => {
  const tags = new Map(Record.toEntries(setup.tags ?? {}))
  const releases = new Set(setup.releases ?? [])
  const ledger = {
    pushes: [] as string[],
    created: [] as string[],
    releaseSuiteLookups: [] as string[]
  }

  const git = Git.of({
    versionTags: Effect.sync(() => [...tags.keys()]),
    tagsAt: (sha) =>
      Effect.sync(() =>
        Arr.map(
          Arr.filter([...tags], ([, at]) => at === sha),
          ([name]) => name
        )
      ),
    resolve: (ref) => Effect.succeed(ref),
    pushTags: (sha, version, major) =>
      Effect.gen(function* () {
        if (setup.pushFails) {
          return yield* new GitError({ message: `${version} already exists` })
        }
        tags.set(version, sha)
        tags.set(major, sha)
        ledger.pushes.push(`${version} ${major} ${sha}`)
      })
  })

  const github = GitHub.of({
    releaseSuites: (runId, sha) =>
      Effect.sync(() => {
        ledger.releaseSuiteLookups.push(`${runId} ${sha}`)
        return new Set(setup.releaseSuites ?? [])
      }),
    checkRuns: () => Effect.succeed(setup.checks ?? passing),
    releaseExists: (tag) => Effect.sync(() => releases.has(tag)),
    createRelease: (tag) =>
      Effect.sync(() => {
        releases.add(tag)
        ledger.created.push(tag)
      })
  })

  const layer = Layer.merge(
    Layer.succeed(Git)(git),
    Layer.succeed(GitHub)(github)
  )
  return { layer, ledger, tags }
}

const input = (
  bump: ReleaseInput['bump'],
  runId = Option.none<string>()
): ReleaseInput => ({ bump, sha: HEAD, runId })

describe('release', () => {
  it.effect('the first major release is v1.0.0', () => {
    const { layer, ledger } = world()
    return Effect.gen(function* () {
      const released = yield* release(input('major'))
      assert.deepStrictEqual(released, {
        version: 'v1.0.0',
        major: 'v1',
        created: true
      })
      assert.deepStrictEqual(ledger.pushes, [`v1.0.0 v1 ${HEAD}`])
      assert.deepStrictEqual(ledger.created, ['v1.0.0'])
    }).pipe(Effect.provide(layer))
  })

  it.effect('a patch moves the floating tag to the new commit', () => {
    const { layer, ledger, tags } = world({
      tags: { 'v1.2.3': OLDER, v1: OLDER }
    })
    return Effect.gen(function* () {
      const released = yield* release(input('patch'))
      assert.strictEqual(released.version, 'v1.2.4')
      assert.deepStrictEqual(ledger.pushes, [`v1.2.4 v1 ${HEAD}`])
      assert.deepStrictEqual(Record.fromEntries(tags), {
        'v1.2.3': OLDER,
        'v1.2.4': HEAD,
        v1: HEAD
      })
    }).pipe(Effect.provide(layer))
  })

  it.effect('a minor release resets the patch', () => {
    const { layer } = world({ tags: { 'v1.2.3': OLDER, v1: OLDER } })
    return Effect.gen(function* () {
      assert.strictEqual((yield* release(input('minor'))).version, 'v1.3.0')
    }).pipe(Effect.provide(layer))
  })

  it.effect('a major release starts a new floating tag', () => {
    const { layer } = world({ tags: { 'v1.2.3': OLDER, v1: OLDER } })
    return Effect.gen(function* () {
      const released = yield* release(input('major'))
      assert.deepStrictEqual(
        [released.version, released.major],
        ['v2.0.0', 'v2']
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect('bumps the highest strict version tag', () => {
    const { layer } = world({
      tags: {
        'v1.9.0': OLDER,
        'v1.10.0': OLDER,
        v9: HEAD,
        'v11.0.0-rc.1': HEAD
      }
    })
    return Effect.gen(function* () {
      assert.strictEqual((yield* release(input('patch'))).version, 'v1.10.1')
    }).pipe(Effect.provide(layer))
  })

  it.effect(
    'a tagged commit keeps its version and only adds the release',
    () => {
      const { layer, ledger } = world({ tags: { 'v1.2.4': HEAD, v1: HEAD } })
      return Effect.gen(function* () {
        const released = yield* release(input('minor'))
        assert.deepStrictEqual(released, {
          version: 'v1.2.4',
          major: 'v1',
          created: true
        })
        assert.deepStrictEqual(ledger.created, ['v1.2.4'])
      }).pipe(Effect.provide(layer))
    }
  )

  it.effect('an existing release is left alone', () => {
    const { layer, ledger } = world({
      tags: { 'v1.2.4': HEAD, v1: HEAD },
      releases: ['v1.2.4']
    })
    return Effect.gen(function* () {
      const released = yield* release(input('patch'))
      assert.isFalse(released.created)
      assert.deepStrictEqual(ledger.created, [])
    }).pipe(Effect.provide(layer))
  })

  it.effect('does not create a release when the push fails', () => {
    const { layer, ledger } = world({ pushFails: true })
    return Effect.gen(function* () {
      const error = yield* Effect.flip(release(input('major')))
      assert.strictEqual(error._tag, 'GitError')
      assert.deepStrictEqual(ledger.created, [])
    }).pipe(Effect.provide(layer))
  })

  describe('the CI gate', () => {
    const blocked = (checks: readonly CheckRun[], tag: string) => {
      const { layer, ledger } = world({
        tags: { 'v1.0.0': OLDER, v1: OLDER },
        checks
      })
      return Effect.gen(function* () {
        const error = yield* Effect.flip(release(input('patch')))
        assert.strictEqual(error._tag, tag)
        assert.deepStrictEqual(ledger.pushes, [])
        assert.deepStrictEqual(ledger.created, [])
      }).pipe(Effect.provide(layer))
    }

    it.effect('stops without checks', () => blocked([], 'NoChecks'))

    it.effect('stops while a check is running', () =>
      blocked(
        [...passing, run('codeql', 'in_progress', null, 2)],
        'ChecksPending'
      )
    )

    it.effect('stops after a failed check', () =>
      blocked(
        [...passing, run('codeql', 'completed', 'failure', 2)],
        'ChecksFailed'
      )
    )

    it.effect('ignores every run of the release workflow', () => {
      const { layer, ledger } = world({
        checks: [
          ...passing,
          run('release', 'completed', 'failure', 98),
          run('release', 'in_progress', null, 99)
        ],
        releaseSuites: [98, 99]
      })
      return Effect.gen(function* () {
        const released = yield* release(input('major', Option.some('1')))
        assert.strictEqual(released.version, 'v1.0.0')
        assert.deepStrictEqual(ledger.releaseSuiteLookups, [`1 ${HEAD}`])
      }).pipe(Effect.provide(layer))
    })

    it.effect('counts every run when there is no run id', () => {
      const { layer, ledger } = world({
        checks: [...passing, run('release', 'in_progress', null, 99)],
        releaseSuites: [99]
      })
      return Effect.gen(function* () {
        const error = yield* Effect.flip(release(input('major')))
        assert.strictEqual(error._tag, 'ChecksPending')
        assert.deepStrictEqual(ledger.releaseSuiteLookups, [])
        assert.deepStrictEqual(ledger.pushes, [])
      }).pipe(Effect.provide(layer))
    })
  })
})
