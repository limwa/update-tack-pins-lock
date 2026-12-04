import { assert, describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import { type CheckRun, gate } from './checks.ts'

const SHA = 'abc1234'

const run = (
  name: string,
  status: string,
  conclusion: string | null,
  suite: number
): CheckRun => ({
  name,
  status,
  conclusion,
  check_suite: { id: suite }
})

const ok = (name: string, suite = 1) => run(name, 'completed', 'success', suite)

const gateError = (runs: ReadonlyArray<CheckRun>, skip: number[] = []) =>
  Effect.flip(gate(SHA, runs, new Set(skip)))

describe('gate', () => {
  it.effect('passes when every check succeeded', () =>
    gate(SHA, [ok('ci'), ok('lint', 2)], new Set())
  )

  it.effect('passes skipped and neutral checks', () =>
    gate(
      SHA,
      [
        ok('ci'),
        run('lint', 'completed', 'skipped', 2),
        run('docs', 'completed', 'neutral', 3)
      ],
      new Set()
    )
  )

  it.effect('fails when there are no checks', () =>
    Effect.gen(function* () {
      const error = yield* gateError([])
      assert.strictEqual(error._tag, 'NoChecks')
      assert.include(error.message, SHA)
    })
  )

  it.effect('names the checks that are still running', () =>
    Effect.gen(function* () {
      const error = yield* gateError([
        ok('ci'),
        run('codeql', 'in_progress', null, 2),
        run('lint', 'queued', null, 3)
      ])
      assert.strictEqual(error._tag, 'ChecksPending')
      assert.strictEqual(
        error.message,
        `CI still running on ${SHA}: codeql, lint`
      )
    })
  )

  it.effect('names the checks that did not succeed', () =>
    Effect.gen(function* () {
      const error = yield* gateError([
        ok('ci'),
        run('codeql', 'completed', 'failure', 2),
        run('lint', 'completed', 'cancelled', 3),
        run('odd', 'completed', null, 4)
      ])
      assert.strictEqual(error._tag, 'ChecksFailed')
      assert.strictEqual(
        error.message,
        `CI failed on ${SHA}: codeql, lint, odd`
      )
    })
  )

  it.effect('reports a running check before a failed one', () =>
    Effect.gen(function* () {
      const error = yield* gateError([
        run('codeql', 'completed', 'failure', 2),
        run('lint', 'in_progress', null, 3)
      ])
      assert.strictEqual(error._tag, 'ChecksPending')
    })
  )

  it.effect('ignores checks in the skipped suites', () =>
    gate(
      SHA,
      [
        run('release', 'in_progress', null, 99),
        ok('ci'),
        run('lint', 'completed', 'skipped', 2)
      ],
      new Set([99])
    )
  )

  it.effect('ignores a failed run from an earlier release', () =>
    gate(
      SHA,
      [
        run('release', 'completed', 'failure', 98),
        run('release', 'in_progress', null, 99),
        ok('ci')
      ],
      new Set([98, 99])
    )
  )

  it.effect('fails when only the release suites have checks', () =>
    Effect.gen(function* () {
      const error = yield* gateError(
        [run('release', 'in_progress', null, 99)],
        [99]
      )
      assert.strictEqual(error._tag, 'NoChecks')
    })
  )
})
