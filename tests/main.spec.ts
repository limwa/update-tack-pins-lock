import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from '@effect/vitest'
import { Effect } from 'effect'
import { program } from '../src/main.js'

const OLD_REV = '60b6a60f2503f93d131b74c2f7f8600dc6ffbb28'
const NEW_REV = '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

const fixture = readFileSync(
  new URL('./fixtures/pins.lock.json', import.meta.url),
  'utf8'
)

const fakeTack = `#!/bin/sh
printf '%s\\n' "$@" > "$FAKE_TACK_ARGV"
printf '%s' "$TACK_DIR" > "$FAKE_TACK_DIR"
printf '%s' "$GITHUB_TOKEN" > "$FAKE_TACK_TOKEN"
if [ -n "$FAKE_TACK_EXIT" ]; then
  echo "tack: boom" >&2
  exit "$FAKE_TACK_EXIT"
fi
if [ -n "$FAKE_TACK_LOCK" ]; then
  cp "$FAKE_TACK_LOCK" "$TACK_DIR/pins.lock.json"
fi
`

const parseOutputs = (text: string): Record<string, string> =>
  Object.fromEntries(
    [...text.matchAll(/^(.+)<<(ghadelimiter_.+)\n([\s\S]*?)\n\2$/gm)].map(
      ([, name, , value]) => [name, value]
    )
  )

// @actions/core caches the summary path for the whole process, so it must
// outlive each test's temp dir.
const stepSummary = join(
  tmpdir(),
  `update-tack-pins-lock-summary-${process.pid}`
)

afterAll(() => rmSync(stepSummary, { force: true }))

describe('run', () => {
  let root: string
  let project: string
  let errors: string[]

  const lockPath = () => join(project, '.tack', 'pins.lock.json')
  const outputs = () =>
    parseOutputs(readFileSync(join(root, 'github-output'), 'utf8'))
  const tackArgs = () =>
    readFileSync(join(root, 'tack-argv'), 'utf8').trimEnd().split('\n')

  const tackRewritesLockTo = (text: string) => {
    writeFileSync(join(root, 'lock-after.json'), text)
    vi.stubEnv('FAKE_TACK_LOCK', join(root, 'lock-after.json'))
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'update-tack-pins-lock-'))
    project = join(root, 'project')
    mkdirSync(join(project, '.tack'), { recursive: true })
    writeFileSync(join(project, '.tack', 'pins.toml'), '[inputs]\n')
    writeFileSync(lockPath(), fixture)

    mkdirSync(join(root, 'bin'))
    writeFileSync(join(root, 'bin', 'tack'), fakeTack)
    chmodSync(join(root, 'bin', 'tack'), 0o755)
    writeFileSync(join(root, 'github-output'), '')
    writeFileSync(stepSummary, '')

    vi.stubEnv('PATH', `${join(root, 'bin')}:${process.env['PATH']}`)
    vi.stubEnv('GITHUB_WORKSPACE', project)
    vi.stubEnv('GITHUB_OUTPUT', join(root, 'github-output'))
    vi.stubEnv('GITHUB_STEP_SUMMARY', stepSummary)
    vi.stubEnv('FAKE_TACK_ARGV', join(root, 'tack-argv'))
    vi.stubEnv('FAKE_TACK_DIR', join(root, 'tack-dir'))
    vi.stubEnv('FAKE_TACK_TOKEN', join(root, 'tack-token'))
    vi.stubEnv('GITHUB_TOKEN', '')

    errors = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      const line = String(chunk)
      if (line.startsWith('::error::')) errors.push(line.trimEnd())
      return true
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    process.exitCode = undefined
    rmSync(root, { recursive: true, force: true })
  })

  it.effect('reports the pins tack updated', () =>
    Effect.gen(function* () {
      tackRewritesLockTo(fixture.replace(OLD_REV, NEW_REV))

      yield* program

      const result = outputs()
      expect(result['changed']).toBe('true')
      expect(result['tack-dir']).toBe('.tack')
      expect(result['summary']).toContain(
        `| \`agenix\` | updated | \`60b6a60\` | \`1111111\` | [compare](https://github.com/ryantm/agenix/compare/${OLD_REV}...${NEW_REV}) |`
      )
      expect(readFileSync(stepSummary, 'utf8')).toContain(result['summary'])
      expect(readFileSync(join(root, 'tack-dir'), 'utf8')).toBe(
        join(project, '.tack')
      )
      expect(tackArgs()).toEqual(['update'])
      expect(process.exitCode).toBeUndefined()
    })
  )

  it.effect('reports no change when tack leaves the lock alone', () =>
    Effect.gen(function* () {
      yield* program

      const result = outputs()
      expect(result['changed']).toBe('false')
      expect(result['summary']).toBe('No pins changed.')
      expect(result['tack-dir']).toBe('.tack')
    })
  )

  it.effect('reports a lock change that only touches declared inputs', () =>
    Effect.gen(function* () {
      tackRewritesLockTo(
        fixture.replace('"github:ryantm/agenix"', '"github:ryantm/agenix/main"')
      )

      yield* program

      const result = outputs()
      expect(result['changed']).toBe('true')
      expect(result['summary']).toBe(
        'No pins changed. Only the declared inputs in pins.lock.json changed.'
      )
    })
  )

  it.effect('passes the inputs to tack', () =>
    Effect.gen(function* () {
      vi.stubEnv('INPUT_PINS', 'agenix, disko')
      vi.stubEnv('INPUT_EXCLUDE', 'utils\nnixpkgs')
      vi.stubEnv('INPUT_ACCEPT', 'true')

      yield* program

      expect(tackArgs()).toEqual([
        'update',
        '--accept',
        '--exclude=utils',
        '--exclude=nixpkgs',
        'agenix',
        'disko'
      ])
    })
  )

  it.effect('passes the token input to tack as GITHUB_TOKEN', () =>
    Effect.gen(function* () {
      vi.stubEnv('INPUT_TOKEN', 'ghs_example')

      yield* program

      expect(readFileSync(join(root, 'tack-token'), 'utf8')).toBe('ghs_example')
    })
  )

  it.effect('puts nix-options before run when it falls back to nix', () =>
    Effect.gen(function* () {
      rmSync(join(root, 'bin', 'tack'))
      writeFileSync(join(root, 'bin', 'nix'), fakeTack)
      chmodSync(join(root, 'bin', 'nix'), 0o755)
      vi.stubEnv('PATH', join(root, 'bin'))
      vi.stubEnv('INPUT_TACK', 'github:example/tack')
      vi.stubEnv('INPUT_NIX-OPTIONS', '--option sandbox false\n--impure')

      yield* program

      expect(tackArgs()).toEqual([
        '--extra-experimental-features',
        'nix-command flakes',
        '--option',
        'sandbox',
        'false',
        '--impure',
        'run',
        'github:example/tack',
        '--',
        'update'
      ])
    })
  )

  it.effect('fills the summary into pr-body', () =>
    Effect.gen(function* () {
      tackRewritesLockTo(fixture.replace(OLD_REV, NEW_REV))
      vi.stubEnv('INPUT_PR-BODY', 'Pins moved.\n\n{{ summary }}\n')

      yield* program

      const result = outputs()
      expect(result['pr-body']).toBe(`Pins moved.\n\n${result['summary']}`)
    })
  )

  it.effect('falls back to the update-flake-lock input names', () =>
    Effect.gen(function* () {
      const other = join(project, 'nix', '.tack')
      mkdirSync(other, { recursive: true })
      writeFileSync(join(other, 'pins.toml'), '[inputs]\n')
      vi.stubEnv('INPUT_INPUTS', 'agenix disko')
      vi.stubEnv('INPUT_PATH-TO-FLAKE-DIR', 'nix')

      yield* program

      expect(tackArgs()).toEqual(['update', 'agenix', 'disko'])
      expect(outputs()['tack-dir']).toBe('nix/.tack')
    })
  )

  it.effect('prefers pins and tack-dir over the deprecated names', () =>
    Effect.gen(function* () {
      vi.stubEnv('INPUT_PINS', 'agenix')
      vi.stubEnv('INPUT_INPUTS', 'disko')
      vi.stubEnv('INPUT_TACK-DIR', '.tack')
      vi.stubEnv('INPUT_PATH-TO-FLAKE-DIR', 'missing')

      yield* program

      expect(tackArgs()).toEqual(['update', 'agenix'])
      expect(outputs()['tack-dir']).toBe('.tack')
    })
  )

  it.effect('reads the project from tack-dir', () =>
    Effect.gen(function* () {
      const other = join(project, 'nested', 'pins')
      mkdirSync(other, { recursive: true })
      writeFileSync(join(other, 'pins.toml'), '[inputs]\n')
      vi.stubEnv('INPUT_TACK-DIR', 'nested/pins')

      yield* program

      expect(readFileSync(join(root, 'tack-dir'), 'utf8')).toBe(other)
      expect(outputs()['tack-dir']).toBe('nested/pins')
    })
  )

  it.effect('fails with the exit code when tack fails', () =>
    Effect.gen(function* () {
      vi.stubEnv('FAKE_TACK_EXIT', '3')

      yield* program

      expect(errors).toEqual([
        expect.stringContaining('tack update failed with exit code 3')
      ])
      expect(process.exitCode).toBe(1)
      expect(outputs()).toEqual({})
    })
  )

  it.effect('fails without running tack when tack-dir has no pins.toml', () =>
    Effect.gen(function* () {
      rmSync(join(project, '.tack', 'pins.toml'))

      yield* program

      expect(errors).toEqual([expect.stringContaining('pins.toml')])
      expect(process.exitCode).toBe(1)
      expect(existsSync(join(root, 'tack-argv'))).toBe(false)
    })
  )

  it.effect('fails when neither tack nor nix is on PATH', () =>
    Effect.gen(function* () {
      mkdirSync(join(root, 'empty'))
      vi.stubEnv('PATH', join(root, 'empty'))

      yield* program

      expect(errors).toEqual([
        expect.stringMatching(
          /^::error::Neither tack nor nix is on PATH\. [^%]*$/
        )
      ])
      expect(process.exitCode).toBe(1)
    })
  )

  it.effect('treats every pin as added when the lock did not exist yet', () =>
    Effect.gen(function* () {
      rmSync(lockPath())
      tackRewritesLockTo(fixture)

      yield* program

      const result = outputs()
      expect(result['changed']).toBe('true')
      expect(result['summary']).toContain('4 pins changed.')
      expect(result['summary']).toContain(
        '| `agenix` | added | none | `60b6a60` |  |'
      )
    })
  )

  it.effect('fails without running tack when accept is not a boolean', () =>
    Effect.gen(function* () {
      vi.stubEnv('INPUT_ACCEPT', 'maybe')

      yield* program

      expect(errors).toEqual([expect.stringContaining('accept')])
      expect(process.exitCode).toBe(1)
      expect(existsSync(join(root, 'tack-argv'))).toBe(false)
    })
  )

  it.effect('fails when the lock written by tack is not valid', () =>
    Effect.gen(function* () {
      tackRewritesLockTo('not json')

      yield* program

      expect(errors).toEqual([expect.stringContaining('pins.lock.json')])
      expect(process.exitCode).toBe(1)
      expect(outputs()).toEqual({})
    })
  )

  it.effect(
    'runs the tack installable through nix when tack is not on PATH',
    () =>
      Effect.gen(function* () {
        const nixOnly = join(root, 'nix-only')
        mkdirSync(nixOnly)
        writeFileSync(join(nixOnly, 'nix'), fakeTack)
        chmodSync(join(nixOnly, 'nix'), 0o755)
        vi.stubEnv('PATH', nixOnly)
        vi.stubEnv('INPUT_TACK', 'github:example/tack#tack')
        vi.stubEnv('INPUT_PINS', 'agenix')

        yield* program

        expect(tackArgs()).toEqual([
          '--extra-experimental-features',
          'nix-command flakes',
          'run',
          'github:example/tack#tack',
          '--',
          'update',
          'agenix'
        ])
        expect(outputs()['changed']).toBe('false')
      })
  )
})
