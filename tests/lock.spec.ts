import { Effect, Result } from 'effect'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LockParseError } from '../src/errors.js'
import { diffLocks, parseLock, renderSummary } from '../src/lock.js'

const fixture = readFileSync(
  new URL('./fixtures/pins.lock.json', import.meta.url),
  'utf8'
)

const parse = (text: string) => Effect.runSync(parseLock(text))

const edit = (change: (lock: Record<string, any>) => void): string => {
  const lock = JSON.parse(fixture)
  change(lock)
  return JSON.stringify(lock)
}

const OLD_AGENIX = '60b6a60f2503f93d131b74c2f7f8600dc6ffbb28'
const NEW_AGENIX = '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

describe('parseLock', () => {
  it('keeps $declared out of the pins', () => {
    const lock = parse(fixture)

    expect([...lock.pins.keys()]).toEqual([
      'agenix',
      'disko',
      'nixpkgs',
      'utils'
    ])
    expect(lock.declared).toEqual({
      agenix: 'github:ryantm/agenix',
      disko: 'github:nix-community/disko',
      nixpkgs: 'github:NixOS/nixpkgs/nixos-unstable',
      utils: 'github:limwa/nix-flake-utils'
    })
  })

  it('types the common fields and passes the rest through', () => {
    const agenix = parse(fixture).pins.get('agenix')

    expect(agenix).toEqual({
      type: 'github',
      owner: 'ryantm',
      repo: 'agenix',
      rev: OLD_AGENIX,
      narHash: 'sha256-yPlK2RCDORlzdflKxIudPZ1fspEGTvHxrdUl54R1mOk=',
      lastModified: 1795823210,
      public: true
    })
  })

  it('reads a lock without $declared', () => {
    const lock = parse(
      '{"a": {"type": "fixed", "url": "https://x.test/a.tgz"}}'
    )

    expect(lock.declared).toEqual({})
    expect(lock.pins.get('a')).toEqual({
      type: 'fixed',
      url: 'https://x.test/a.tgz'
    })
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['a pin without a type', '{"a": {"rev": "abc"}}'],
    ['a pin that is not an object', '{"a": "github:x/y"}'],
    ['a $declared entry that is not a string', '{"$declared": {"a": 1}}']
  ])('fails with LockParseError on %s', (_, text) => {
    const result = Effect.runSync(Effect.result(parseLock(text)))

    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(
      LockParseError
    )
  })
})

describe('diffLocks', () => {
  const before = parse(fixture)

  it('reports nothing for identical locks', () => {
    expect(diffLocks(before, parse(fixture))).toEqual([])
  })

  it('reports an added pin', () => {
    const after = parse(
      edit((lock) => {
        lock['new'] = { type: 'github', owner: 'o', repo: 'r', rev: 'abc' }
      })
    )

    expect(diffLocks(before, after)).toMatchObject([
      { _tag: 'Added', name: 'new', pin: { rev: 'abc' } }
    ])
  })

  it('reports a removed pin', () => {
    const after = parse(
      edit((lock) => {
        delete lock['disko']
      })
    )

    expect(diffLocks(before, after)).toMatchObject([
      { _tag: 'Removed', name: 'disko', pin: { owner: 'nix-community' } }
    ])
  })

  it('reports an updated rev', () => {
    const after = parse(
      edit((lock) => {
        lock['agenix'].rev = NEW_AGENIX
      })
    )

    expect(diffLocks(before, after)).toMatchObject([
      {
        _tag: 'Updated',
        name: 'agenix',
        before: { rev: OLD_AGENIX },
        after: { rev: NEW_AGENIX }
      }
    ])
  })

  it('reports a pin whose narHash changed and rev did not', () => {
    const after = parse(
      edit((lock) => {
        lock['utils'].narHash =
          'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
      })
    )

    expect(
      diffLocks(before, after).map(({ _tag, name }) => [_tag, name])
    ).toEqual([['Updated', 'utils']])
  })

  it('reports a change in a field the schema does not name', () => {
    const after = parse(
      edit((lock) => {
        lock['agenix'].public = false
      })
    )

    expect(diffLocks(before, after).map(({ name }) => name)).toEqual(['agenix'])
  })

  it('orders changes by pin name', () => {
    const after = parse(
      edit((lock) => {
        lock['utils'].rev = NEW_AGENIX
        lock['agenix'].rev = NEW_AGENIX
      })
    )

    expect(diffLocks(before, after).map(({ name }) => name)).toEqual([
      'agenix',
      'utils'
    ])
  })
})

describe('renderSummary', () => {
  const before = parse(fixture)

  it('says so when nothing changed', () => {
    expect(renderSummary([])).toBe('No pins changed.')
  })

  it('links the compare view for an updated github pin', () => {
    const after = parse(
      edit((lock) => {
        lock['agenix'].rev = NEW_AGENIX
      })
    )

    expect(renderSummary(diffLocks(before, after))).toBe(
      [
        '1 pin changed.',
        '',
        '| Pin | Change | Old | New | Compare |',
        '| --- | --- | --- | --- | --- |',
        `| \`agenix\` | updated | \`60b6a60\` | \`1111111\` | [compare](https://github.com/ryantm/agenix/compare/${OLD_AGENIX}...${NEW_AGENIX}) |`
      ].join('\n')
    )
  })

  it('does not link a compare view when only the narHash changed', () => {
    const after = parse(
      edit((lock) => {
        lock['utils'].narHash =
          'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
      })
    )

    const summary = renderSummary(diffLocks(before, after))

    expect(summary).toContain(
      '| `utils` | content changed | `ae7ab02` | `ae7ab02` |  |'
    )
    expect(summary).not.toContain('compare/')
  })

  it('shows added and removed pins without a compare link', () => {
    const after = parse(
      edit((lock) => {
        delete lock['disko']
        lock['zeta'] = {
          type: 'github',
          owner: 'o',
          repo: 'r',
          rev: 'abcdef0123'
        }
      })
    )

    const lines = renderSummary(diffLocks(before, after)).split('\n')

    expect(lines[0]).toBe('2 pins changed.')
    expect(lines.slice(4)).toEqual([
      '| `disko` | removed | `44761d4` | none |  |',
      '| `zeta` | added | none | `abcdef0` |  |'
    ])
  })

  it('shows the url of a pin that has no rev', () => {
    const lock = (url: string) =>
      parse(JSON.stringify({ tool: { type: 'fixed', url } }))

    const summary = renderSummary(
      diffLocks(
        lock('https://x.test/tool-1.0.tgz'),
        lock('https://x.test/tool-1.1.tgz')
      )
    )

    expect(summary).toContain(
      '| `tool` | updated | `https://x.test/tool-1.0.tgz` | `https://x.test/tool-1.1.tgz` |  |'
    )
  })

  it('does not link a compare view for a pin that is not on github', () => {
    const lock = (rev: string) =>
      parse(
        JSON.stringify({
          mirror: { type: 'gitlab', owner: 'o', repo: 'r', rev }
        })
      )

    const summary = renderSummary(
      diffLocks(lock('a'.repeat(40)), lock('b'.repeat(40)))
    )

    expect(summary).toContain(
      '| `mirror` | updated | `aaaaaaa` | `bbbbbbb` |  |'
    )
  })
})
