import {
  Array as Arr,
  Option,
  Order,
  Schema,
  SchemaTransformation
} from 'effect'

export const Bump = Schema.Literals(['major', 'minor', 'patch'])
export type Bump = typeof Bump.Type

const Component = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

export const Version = Schema.Struct({
  major: Component,
  minor: Component,
  patch: Component
})
export type Version = typeof Version.Type

const STRICT_TAG = /^v(\d+)\.(\d+)\.(\d+)$/

export const versionTag = ({ major, minor, patch }: Version): string =>
  `v${major}.${minor}.${patch}`

// Only `vX.Y.Z` counts. `v9`, `v11.0.0-rc.1` and tags without the `v` do not.
export const VersionTag = Schema.String.check(
  Schema.isPattern(STRICT_TAG)
).pipe(
  Schema.decodeTo(
    Version,
    SchemaTransformation.transform<
      { major: number; minor: number; patch: number },
      string
    >({
      decode: (tag) => {
        const [, major = '', minor = '', patch = ''] =
          STRICT_TAG.exec(tag) ?? []
        return {
          major: Number(major),
          minor: Number(minor),
          patch: Number(patch)
        }
      },
      encode: (version) => versionTag(version)
    })
  )
)

const byVersion = Order.Struct({
  major: Order.Number,
  minor: Order.Number,
  patch: Order.Number
})

const parseTag = Schema.decodeOption(VersionTag)

export const latestVersion = (
  tags: ReadonlyArray<string>
): Option.Option<Version> =>
  Arr.match(Arr.getSomes(Arr.map(tags, (tag) => parseTag(tag))), {
    onEmpty: Option.none<Version>,
    onNonEmpty: (versions) => Option.some(Arr.max(versions, byVersion))
  })

export const bumpVersion = (
  latest: Option.Option<Version>,
  bump: Bump
): Version => {
  const { major, minor, patch } = Option.getOrElse(latest, () => ({
    major: 0,
    minor: 0,
    patch: 0
  }))
  switch (bump) {
    case 'major':
      return { major: major + 1, minor: 0, patch: 0 }
    case 'minor':
      return { major, minor: minor + 1, patch: 0 }
    case 'patch':
      return { major, minor, patch: patch + 1 }
  }
}

export const majorTag = ({ major }: Version): string => `v${major}`
