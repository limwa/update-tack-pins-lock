import { NodeServices } from '@effect/platform-node'
import { assert, describe, it } from '@effect/vitest'
import {
  Array as Arr,
  Effect,
  FileSystem,
  Order,
  Path,
  Record,
  Stream,
  String as Str
} from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'
import { Git, GitError } from './git.ts'

// Keeps the machine's git config, and its missing identity on CI, out of the
// test repositories.
const ISOLATED_GIT = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com'
}

const git = Effect.fn('git')(function* (cwd: string, args: readonly string[]) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const handle = yield* spawner.spawn(
    ChildProcess.make('git', args, {
      cwd,
      env: ISOLATED_GIT,
      extendEnv: true
    })
  )
  const [stdout, stderr, exitCode] = yield* Effect.all(
    [
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
      handle.exitCode
    ],
    { concurrency: 'unbounded' }
  )
  assert.strictEqual(exitCode, 0, `git ${Arr.join(args, ' ')}: ${stderr}`)
  return Str.trim(stdout)
}, Effect.scoped)

// A work tree with two commits and an empty bare origin, plus the Git service
// under test running in the work tree.
const setup = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped()
  const origin = path.join(root, 'origin.git')
  const work = path.join(root, 'work')
  yield* fs.makeDirectory(work)
  yield* git(root, ['init', '--bare', '-b', 'main', origin])
  yield* git(work, ['init', '-b', 'main'])
  yield* git(work, ['remote', 'add', 'origin', origin])
  yield* git(work, ['commit', '--allow-empty', '-m', 'one'])
  const first = yield* git(work, ['rev-parse', 'HEAD'])
  yield* git(work, ['commit', '--allow-empty', '-m', 'two'])
  const second = yield* git(work, ['rev-parse', 'HEAD'])

  const service = yield* Effect.service(Git).pipe(
    Effect.provide(Git.layerIn(work))
  )

  // Tag names on origin, with the commit each one points at.
  const remoteTags = Effect.gen(function* () {
    const output = yield* git(origin, ['show-ref', '--tags'])
    return Record.fromEntries(
      Arr.map(Arr.filter(Str.split(output, '\n'), Str.isNonEmpty), (line) => {
        const [sha = '', ref = ''] = Str.split(line, ' ')
        return [Str.replace('refs/tags/', '')(ref), sha] as const
      })
    )
  })

  const tag = (name: string, sha: string) => git(work, ['tag', name, sha])

  return { work, first, second, service, remoteTags, tag }
}).pipe(Effect.provide(NodeServices.layer))

describe('Git', () => {
  it.effect('lists every tag and the tags at a commit', () =>
    Effect.gen(function* () {
      const repo = yield* setup
      yield* repo.tag('v1.0.0', repo.first)
      yield* repo.tag('v1.1.0', repo.second)
      yield* repo.tag('v1', repo.second)
      yield* repo.tag('latest', repo.second)

      const all = yield* repo.service.versionTags
      assert.deepStrictEqual(Arr.sort(all, Order.String), [
        'latest',
        'v1',
        'v1.0.0',
        'v1.1.0'
      ])
      const atSecond = yield* repo.service.tagsAt(repo.second)
      assert.deepStrictEqual(Arr.sort(atSecond, Order.String), [
        'latest',
        'v1',
        'v1.1.0'
      ])
      assert.deepStrictEqual(yield* repo.service.tagsAt(repo.first), ['v1.0.0'])
    }).pipe(Effect.provide(NodeServices.layer))
  )

  it.effect('resolves refs to full commit shas', () =>
    Effect.gen(function* () {
      const repo = yield* setup
      assert.strictEqual(yield* repo.service.resolve('HEAD'), repo.second)
      assert.strictEqual(yield* repo.service.resolve('HEAD~'), repo.first)
      assert.strictEqual(
        yield* repo.service.resolve(Str.slice(0, 7)(repo.first)),
        repo.first
      )
      const error = yield* Effect.flip(repo.service.resolve('no-such-ref'))
      assert.instanceOf(error, GitError)
    }).pipe(Effect.provide(NodeServices.layer))
  )

  describe('pushTags', () => {
    it.effect('creates the version and major tags', () =>
      Effect.gen(function* () {
        const repo = yield* setup
        yield* repo.service.pushTags(repo.second, 'v1.0.0', 'v1')
        assert.deepStrictEqual(yield* repo.remoteTags, {
          'v1.0.0': repo.second,
          v1: repo.second
        })
      }).pipe(Effect.provide(NodeServices.layer))
    )

    it.effect('moves the major tag to the new release', () =>
      Effect.gen(function* () {
        const repo = yield* setup
        yield* repo.service.pushTags(repo.first, 'v1.0.0', 'v1')
        yield* repo.service.pushTags(repo.second, 'v1.0.1', 'v1')
        assert.deepStrictEqual(yield* repo.remoteTags, {
          'v1.0.0': repo.first,
          'v1.0.1': repo.second,
          v1: repo.second
        })
      }).pipe(Effect.provide(NodeServices.layer))
    )

    it.effect('does nothing when the same tags already exist', () =>
      Effect.gen(function* () {
        const repo = yield* setup
        yield* repo.service.pushTags(repo.second, 'v1.0.0', 'v1')
        yield* repo.service.pushTags(repo.second, 'v1.0.0', 'v1')
        assert.deepStrictEqual(yield* repo.remoteTags, {
          'v1.0.0': repo.second,
          v1: repo.second
        })
      }).pipe(Effect.provide(NodeServices.layer))
    )

    it.effect('refuses a version tag that points at another commit', () =>
      Effect.gen(function* () {
        const repo = yield* setup
        yield* repo.service.pushTags(repo.first, 'v1.0.0', 'v1')

        const error = yield* Effect.flip(
          repo.service.pushTags(repo.second, 'v1.0.0', 'v1')
        )
        assert.instanceOf(error, GitError)
        assert.include(error.message, 'v1.0.0')
        // The push is atomic, so the major tag stays where it was.
        assert.deepStrictEqual(yield* repo.remoteTags, {
          'v1.0.0': repo.first,
          v1: repo.first
        })
      }).pipe(Effect.provide(NodeServices.layer))
    )
  })
})
