import { Array as Arr, Data, Effect, Order, Schema } from 'effect'
import type { ParseOptions } from 'effect/SchemaAST'
import { isDeepStrictEqual } from 'node:util'
import { LockParseError } from './errors.js'

const DECLARED_KEY = '$declared'
const SHORT_REV_LENGTH = 7

const Pin = Schema.Struct(
  {
    type: Schema.String,
    rev: Schema.optional(Schema.String),
    narHash: Schema.optional(Schema.String),
    lastModified: Schema.optional(Schema.Number)
  },
  Schema.Record({ key: Schema.String, value: Schema.Unknown })
)
export type Pin = typeof Pin.Type

const Declared = Schema.Record({ key: Schema.String, value: Schema.String })

const RawLock = Schema.parseJson(
  Schema.Record({ key: Schema.String, value: Schema.Unknown })
)

export interface Lock {
  readonly declared: Readonly<Record<string, string>>
  readonly pins: ReadonlyMap<string, Pin>
}

export type PinChange = Data.TaggedEnum<{
  Added: { readonly name: string; readonly pin: Pin }
  Removed: { readonly name: string; readonly pin: Pin }
  Updated: { readonly name: string; readonly before: Pin; readonly after: Pin }
}>
const { Added, Removed, Updated, $match } = Data.taggedEnum<PinChange>()

const decode =
  <A, I>(schema: Schema.Schema<A, I>, what: string, options?: ParseOptions) =>
  (value: unknown) =>
    Schema.decodeUnknown(
      schema,
      options
    )(value).pipe(
      Effect.mapError(
        (error) => new LockParseError({ message: `${what}: ${error.message}` })
      )
    )

export const parseLock = (text: string): Effect.Effect<Lock, LockParseError> =>
  Effect.gen(function* () {
    const { [DECLARED_KEY]: rawDeclared = {}, ...rawPins } = yield* decode(
      RawLock,
      'pins.lock.json is not valid JSON'
    )(text)
    const declared = yield* decode(
      Declared,
      `${DECLARED_KEY} in pins.lock.json is malformed`
    )(rawDeclared)

    const pins = new Map<string, Pin>()
    for (const [name, value] of Object.entries(rawPins)) {
      pins.set(
        name,
        yield* decode(Pin, `pin "${name}" in pins.lock.json is malformed`, {
          onExcessProperty: 'preserve'
        })(value)
      )
    }

    return { declared, pins }
  })

export const diffLocks = (before: Lock, after: Lock): PinChange[] => {
  const changes: PinChange[] = []
  for (const [name, pin] of after.pins) {
    const old = before.pins.get(name)
    if (old === undefined) changes.push(Added({ name, pin }))
    else if (!isDeepStrictEqual(old, pin)) {
      changes.push(Updated({ name, before: old, after: pin }))
    }
  }
  for (const [name, pin] of before.pins) {
    if (!after.pins.has(name)) changes.push(Removed({ name, pin }))
  }
  return Arr.sort(
    changes,
    Order.mapInput(Order.string, (change: PinChange) => change.name)
  )
}

const stringField = (pin: Pin, key: string): string | undefined => {
  const value = pin[key]
  return typeof value === 'string' ? value : undefined
}

const revision = (pin: Pin): string => {
  if (pin.rev !== undefined) return `\`${pin.rev.slice(0, SHORT_REV_LENGTH)}\``
  const url = stringField(pin, 'url')
  return url === undefined ? 'none' : `\`${url}\``
}

const compareLink = (before: Pin, after: Pin): string => {
  const owner = stringField(after, 'owner')
  const repo = stringField(after, 'repo')
  if (
    after.type !== 'github' ||
    owner === undefined ||
    repo === undefined ||
    before.rev === undefined ||
    after.rev === undefined ||
    before.rev === after.rev
  ) {
    return ''
  }
  return `[compare](https://github.com/${owner}/${repo}/compare/${before.rev}...${after.rev})`
}

const row = (change: PinChange): string => {
  const [name, label, old, current, link] = $match(change, {
    Added: ({ name, pin }) => [name, 'added', 'none', revision(pin), ''],
    Removed: ({ name, pin }) => [name, 'removed', revision(pin), 'none', ''],
    Updated: ({ name, before, after }) => [
      name,
      revision(before) === revision(after) ? 'content changed' : 'updated',
      revision(before),
      revision(after),
      compareLink(before, after)
    ]
  })
  return `| \`${name}\` | ${label} | ${old} | ${current} | ${link} |`
}

export const renderSummary = (changes: readonly PinChange[]): string => {
  if (changes.length === 0) return 'No pins changed.'
  const noun = changes.length === 1 ? 'pin' : 'pins'
  return [
    `${changes.length} ${noun} changed.`,
    '',
    '| Pin | Change | Old | New | Compare |',
    '| --- | --- | --- | --- | --- |',
    ...changes.map(row)
  ].join('\n')
}
