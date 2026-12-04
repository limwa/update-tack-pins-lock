import { assert, describe, it } from '@effect/vitest'
import { Option, Schema } from 'effect'
import {
  Bump,
  bumpVersion,
  latestVersion,
  majorTag,
  versionTag,
  VersionTag
} from './version.ts'

const v = (major: number, minor: number, patch: number) => ({
  major,
  minor,
  patch
})

describe('VersionTag', () => {
  it('parses a strict vX.Y.Z tag', () => {
    assert.deepStrictEqual(
      Schema.decodeOption(VersionTag)('v1.22.3'),
      Option.some(v(1, 22, 3))
    )
  })

  it.each(['v9', 'v1.2', 'v11.0.0-rc.1', '1.2.3', 'V1.2.3', 'v1.2.3.4', ''])(
    'rejects %j',
    (tag) => {
      assert.isTrue(Option.isNone(Schema.decodeOption(VersionTag)(tag)))
    }
  )

  it('round-trips through versionTag', () => {
    assert.strictEqual(versionTag(v(2, 0, 10)), 'v2.0.10')
  })
})

describe('latestVersion', () => {
  it('orders numerically, not lexically', () => {
    assert.deepStrictEqual(
      latestVersion(['v1.9.0', 'v1.10.0', 'v1.2.3']),
      Option.some(v(1, 10, 0))
    )
    assert.deepStrictEqual(
      latestVersion(['v2.0.0', 'v10.0.0', 'v9.9.9']),
      Option.some(v(10, 0, 0))
    )
  })

  it('ignores tags that are not strict versions', () => {
    assert.deepStrictEqual(
      latestVersion(['v9', 'v11.0.0-rc.1', 'latest', '12.0.0', 'v1.0.0']),
      Option.some(v(1, 0, 0))
    )
  })

  it('is none without a strict tag', () => {
    assert.isTrue(Option.isNone(latestVersion([])))
    assert.isTrue(Option.isNone(latestVersion(['v9', 'v1.0.0-rc.1'])))
  })
})

describe('bumpVersion', () => {
  const latest = Option.some(v(1, 2, 3))

  it('bumps major and resets the rest', () => {
    assert.deepStrictEqual(bumpVersion(latest, 'major'), v(2, 0, 0))
  })

  it('bumps minor and resets patch', () => {
    assert.deepStrictEqual(bumpVersion(latest, 'minor'), v(1, 3, 0))
  })

  it('bumps patch', () => {
    assert.deepStrictEqual(bumpVersion(latest, 'patch'), v(1, 2, 4))
  })

  it('starts from 0.0.0 on the first release', () => {
    assert.deepStrictEqual(bumpVersion(Option.none(), 'major'), v(1, 0, 0))
    assert.deepStrictEqual(bumpVersion(Option.none(), 'minor'), v(0, 1, 0))
    assert.deepStrictEqual(bumpVersion(Option.none(), 'patch'), v(0, 0, 1))
  })
})

describe('tags', () => {
  it('names the floating major tag', () => {
    assert.strictEqual(majorTag(v(12, 3, 4)), 'v12')
  })
})

describe('Bump', () => {
  it('accepts only major, minor and patch', () => {
    const decode = Schema.decodeUnknownOption(Bump)
    assert.isTrue(Option.isSome(decode('minor')))
    assert.isTrue(Option.isNone(decode('huge')))
    assert.isTrue(Option.isNone(decode('')))
  })
})
