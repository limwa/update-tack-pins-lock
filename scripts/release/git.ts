import {
  Array as Arr,
  Context,
  Effect,
  Layer,
  Schema,
  Stream,
  String as Str
} from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'

export class GitError extends Schema.TaggedError<
  GitError,
  { readonly brand: unique symbol }
>()('GitError', { message: Schema.String }) {}

export class Git extends Context.Service<
  Git,
  {
    // Every tag in the repository, as git prints them.
    readonly versionTags: Effect.Effect<readonly string[], GitError>
    tagsAt(sha: string): Effect.Effect<readonly string[], GitError>
    // The full commit sha that `ref` names.
    resolve(ref: string): Effect.Effect<string, GitError>
    // Points `version` and `major` at `sha` in one atomic push. `major` moves
    // if it exists. `version` must not exist at another commit.
    pushTags(
      sha: string,
      version: string,
      major: string
    ): Effect.Effect<void, GitError>
  }
>()('release/Git') {
  // Runs git in `cwd`, or in the process directory when `cwd` is unset.
  static readonly layerIn = (cwd?: string) =>
    Layer.effect(
      Git,
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

        const run = Effect.fn('Git.run')(
          function* (args: readonly string[]) {
            const handle = yield* spawner.spawn(
              ChildProcess.make('git', args, { cwd, extendEnv: true })
            )
            const [stdout, stderr, exitCode] = yield* Effect.all(
              [
                Stream.mkString(Stream.decodeText(handle.stdout)),
                Stream.mkString(Stream.decodeText(handle.stderr)),
                handle.exitCode
              ],
              { concurrency: 'unbounded' }
            )
            if (exitCode !== 0) {
              return yield* new GitError({
                message: `git ${Arr.join(args, ' ')} failed with exit code ${exitCode}: ${Str.trim(stderr)}`
              })
            }
            return stdout
          },
          Effect.scoped,
          Effect.catchTag('PlatformError', (error) =>
            Effect.fail(
              new GitError({ message: `git could not run: ${error.message}` })
            )
          )
        )

        const lines = (output: string) =>
          Arr.filter(Str.split(output, '\n'), Str.isNonEmpty)

        return Git.of({
          versionTags: Effect.map(run(['tag', '--list']), lines),
          tagsAt: (sha) =>
            Effect.map(run(['tag', '--list', '--points-at', sha]), lines),
          resolve: (ref) =>
            Effect.map(
              run(['rev-parse', '--verify', `${ref}^{commit}`]),
              Str.trim
            ),
          pushTags: (sha, version, major) =>
            Effect.asVoid(
              run([
                'push',
                '--atomic',
                'origin',
                `${sha}:refs/tags/${version}`,
                `+${sha}:refs/tags/${major}`
              ])
            )
        })
      })
    )

  static readonly layer = this.layerIn()
}
