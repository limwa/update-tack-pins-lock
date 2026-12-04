import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import * as NodeServices from '@effect/platform-node/NodeServices'
import {
  Config,
  Console,
  Effect,
  FileSystem,
  Layer,
  Option,
  String as Str
} from 'effect'
import { FetchHttpClient } from 'effect/http'
import { Git } from './git.ts'
import { GitHub } from './github.ts'
import { release } from './release.ts'
import { Bump } from './version.ts'

// Entry point of the Release workflow, see RELEASING.md. Reading BUMP first
// makes a bad bump fail before anything touches git or the GitHub API.
const program = Effect.gen(function* () {
  const bump = yield* Config.schema(Bump, 'BUMP')
  const git = yield* Git
  const sha = yield* Config.String('GITHUB_SHA').pipe(
    Config.withDefault('HEAD'),
    Effect.flatMap(git.resolve)
  )
  const runId = yield* Config.option(Config.String('GITHUB_RUN_ID'))

  const released = yield* release({ bump, sha, runId }).pipe(
    Effect.provide(GitHub.layer.pipe(Layer.provide(FetchHttpClient.layer)))
  )

  if (!released.created) {
    yield* Console.log(`Release ${released.version} already exists`)
  }
  const short = Str.slice(0, 7)(sha)
  yield* Console.log(
    `Released ${released.version}, ${released.major} now points at ${short}`
  )

  const summaryFile = yield* Config.option(Config.String('GITHUB_STEP_SUMMARY'))
  if (Option.isSome(summaryFile)) {
    const fs = yield* FileSystem.FileSystem
    yield* fs.writeFileString(
      summaryFile.value,
      `Released \`${released.version}\`. \`${released.major}\` now points at \`${short}\`.\n`,
      { flag: 'a' }
    )
  }
}).pipe(Effect.provide(Git.layer.pipe(Layer.provideMerge(NodeServices.layer))))

NodeRuntime.runMain(program)
