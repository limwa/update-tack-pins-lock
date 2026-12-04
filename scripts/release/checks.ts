import { Array as Arr, Effect, Schema } from 'effect'

export const CheckRun = Schema.Struct({
  name: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  check_suite: Schema.Struct({ id: Schema.Int })
})
export type CheckRun = typeof CheckRun.Type

export class NoChecks extends Schema.TaggedError<
  NoChecks,
  { readonly brand: unique symbol }
>()('NoChecks', { message: Schema.String }) {}

export class ChecksPending extends Schema.TaggedError<
  ChecksPending,
  { readonly brand: unique symbol }
>()('ChecksPending', { message: Schema.String }) {}

export class ChecksFailed extends Schema.TaggedError<
  ChecksFailed,
  { readonly brand: unique symbol }
>()('ChecksFailed', { message: Schema.String }) {}

const PASSING = ['success', 'skipped', 'neutral']

const names = (runs: ReadonlyArray<CheckRun>) =>
  Arr.join(
    Arr.map(runs, (run) => run.name),
    ', '
  )

// Checks the runs on `sha` once, without polling. Runs in `skipSuites` belong
// to the release workflow itself and do not count.
export const gate = Effect.fn('gate')(function* (
  sha: string,
  runs: ReadonlyArray<CheckRun>,
  skipSuites: ReadonlySet<number>
) {
  const counted = Arr.filter(runs, (run) => !skipSuites.has(run.check_suite.id))
  if (!Arr.isReadonlyArrayNonEmpty(counted)) {
    return yield* new NoChecks({
      message: `no checks on ${sha} yet, wait for CI`
    })
  }
  const pending = Arr.filter(counted, (run) => run.status !== 'completed')
  if (Arr.isReadonlyArrayNonEmpty(pending)) {
    return yield* new ChecksPending({
      message: `CI still running on ${sha}: ${names(pending)}`
    })
  }
  const failed = Arr.filter(
    counted,
    (run) => !PASSING.includes(run.conclusion ?? '')
  )
  if (Arr.isReadonlyArrayNonEmpty(failed)) {
    return yield* new ChecksFailed({
      message: `CI failed on ${sha}: ${names(failed)}`
    })
  }
})
