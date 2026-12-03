import * as core from '@actions/core'
import * as NodeServices from '@effect/platform-node/NodeServices'
import {
  Array as Arr,
  Cause,
  Effect,
  FileSystem,
  Option,
  Path,
  String as Str
} from 'effect'
import { readInputs } from './inputs.js'
import { diffLocks, parseLock, renderSummary } from './lock.js'
import { runTack } from './tack.js'

const DECLARED_ONLY_SUMMARY =
  'No pins changed. Only the declared inputs in pins.lock.json changed.'

const readLockText = Effect.fnUntraced(
  function* (path: string) {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.readFileString(path)
  },
  Effect.catchReason(
    'PlatformError',
    'NotFound',
    () => Effect.succeed('{}'),
    Effect.die
  )
)

export const program = Effect.gen(function* () {
  const path = yield* Path.Path
  const inputs = yield* readInputs
  const lockPath = path.join(inputs.tackDir, 'pins.lock.json')

  const beforeText = yield* readLockText(lockPath)
  const before = yield* parseLock(beforeText)
  yield* runTack(inputs)
  const afterText = yield* readLockText(lockPath)
  const after = yield* parseLock(afterText)

  const changes = diffLocks(before, after)
  const changed = beforeText !== afterText
  const summary =
    changed && changes.length === 0
      ? DECLARED_ONLY_SUMMARY
      : renderSummary(changes)

  yield* Effect.promise(() => core.summary.addRaw(summary, true).write())
  core.setOutput('changed', String(changed))
  core.setOutput('summary', summary)
  core.setOutput('tack-dir', path.relative(inputs.workspace, inputs.tackDir))
  core.setOutput(
    'pr-body',
    Arr.join(Str.split(inputs.prBody, '{{ summary }}'), summary)
  )
}).pipe(
  Effect.provide(NodeServices.layer),
  Effect.catchCause((cause) =>
    Effect.sync(() =>
      core.setFailed(
        Option.match(Cause.findErrorOption(cause), {
          onSome: (error) => error.message,
          onNone: () => Cause.pretty(cause)
        })
      )
    )
  )
)
