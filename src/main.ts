import * as core from '@actions/core'
import { Cause, Effect, Option } from 'effect'
import { readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { readInputs } from './inputs.js'
import { diffLocks, parseLock, renderSummary } from './lock.js'
import { runTack } from './tack.js'

const DECLARED_ONLY_SUMMARY =
  'No pins changed. Only the declared inputs in pins.lock.json changed.'

const readLockText = (path: string) =>
  Effect.tryPromise({
    try: () => readFile(path, 'utf8'),
    catch: (error) => error as NodeJS.ErrnoException
  }).pipe(
    Effect.catchIf(
      (error) => error.code === 'ENOENT',
      () => Effect.succeed('{}')
    ),
    Effect.orDie
  )

const program = Effect.gen(function* () {
  const inputs = yield* readInputs
  const lockPath = join(inputs.tackDir, 'pins.lock.json')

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
  core.setOutput('tack-dir', relative(inputs.workspace, inputs.tackDir))
  core.setOutput(
    'pr-body',
    inputs.prBody.replaceAll('{{ summary }}', () => summary)
  )
}).pipe(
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

export async function run() {
  await Effect.runPromise(program)
}
