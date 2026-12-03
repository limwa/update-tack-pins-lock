import {
  Array as Arr,
  Data,
  Effect,
  Order,
  Record as Rec,
  Schema,
  SchemaTransformation,
  String as Str
} from 'effect'
import { isDeepStrictEqual } from 'node:util'
import { LockParseError } from './errors.js'

const DECLARED_KEY = '$declared'
const SHORT_REV_LENGTH = 7

const Pin = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.String,
    owner: Schema.optional(Schema.String),
    repo: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    rev: Schema.optional(Schema.String),
    narHash: Schema.optional(Schema.String),
    lastModified: Schema.optional(Schema.Finite)
  }),
  [Schema.Record(Schema.String, Schema.Unknown)]
)
export type Pin = typeof Pin.Type

const LockShape = Schema.Struct({
  declared: Schema.Record(Schema.String, Schema.String),
  pins: Schema.ReadonlyMap(Schema.String, Pin)
})

// On disk, `$declared` sits beside the pins as one flat JSON object. The
// split hands LockShape unchecked values, and LockShape then validates them.
const LockFromJson = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
).pipe(
  Schema.decodeTo(
    LockShape,
    SchemaTransformation.transform<
      typeof LockShape.Encoded,
      Readonly<Record<string, unknown>>
    >({
      decode: ({ [DECLARED_KEY]: declared = {}, ...pins }) =>
        ({
          declared,
          pins: new Map(Rec.toEntries(pins))
        }) as typeof LockShape.Encoded,
      encode: ({ declared, pins }) => ({
        [DECLARED_KEY]: declared,
        ...Rec.fromEntries(pins)
      })
    })
  )
)

export type Lock = typeof LockFromJson.Type

export type PinChange = Data.TaggedEnum<{
  Added: { readonly name: string; readonly pin: Pin }
  Removed: { readonly name: string; readonly pin: Pin }
  Updated: { readonly name: string; readonly before: Pin; readonly after: Pin }
}>
const { Added, Removed, Updated, $match } = Data.taggedEnum<PinChange>()

export const parseLock = (text: string): Effect.Effect<Lock, LockParseError> =>
  Schema.decodeEffect(LockFromJson)(text).pipe(
    Effect.mapError(
      (error) =>
        new LockParseError({
          message: `pins.lock.json is malformed: ${error.message}`
        })
    )
  )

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
    Order.mapInput(Order.String, (change: PinChange) => change.name)
  )
}

const revision = (pin: Pin): string => {
  if (pin.rev !== undefined)
    return `\`${Str.slice(pin.rev, 0, SHORT_REV_LENGTH)}\``
  return pin.url === undefined ? 'none' : `\`${pin.url}\``
}

const compareLink = (before: Pin, after: Pin): string => {
  const { owner, repo } = after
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
  return Arr.join(
    [
      `${changes.length} ${noun} changed.`,
      '',
      '| Pin | Change | Old | New | Compare |',
      '| --- | --- | --- | --- | --- |',
      ...Arr.map(changes, row)
    ],
    '\n'
  )
}
