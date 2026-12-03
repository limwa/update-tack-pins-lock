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
} from 'vitest'
import { run } from '../src/main.js'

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

  it('reports the pins tack updated', async () => {
    tackRewritesLockTo(fixture.replace(OLD_REV, NEW_REV))

    await run()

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

  it('reports no change when tack leaves the lock alone', async () => {
    await run()

    const result = outputs()
    expect(result['changed']).toBe('false')
    expect(result['summary']).toBe('No pins changed.')
    expect(result['tack-dir']).toBe('.tack')
  })

  it('reports a lock change that only touches declared inputs', async () => {
    tackRewritesLockTo(
      fixture.replace('"github:ryantm/agenix"', '"github:ryantm/agenix/main"')
    )

    await run()

    const result = outputs()
    expect(result['changed']).toBe('true')
    expect(result['summary']).toBe(
      'No pins changed. Only the declared inputs in pins.lock.json changed.'
    )
  })

  it('passes the inputs to tack', async () => {
    vi.stubEnv('INPUT_PINS', 'agenix, disko')
    vi.stubEnv('INPUT_EXCLUDE', 'utils\nnixpkgs')
    vi.stubEnv('INPUT_ACCEPT', 'true')

    await run()

    expect(tackArgs()).toEqual([
      'update',
      '--accept',
      '--exclude=utils',
      '--exclude=nixpkgs',
      'agenix',
      'disko'
    ])
  })

  it('passes the token input to tack as GITHUB_TOKEN', async () => {
    vi.stubEnv('INPUT_TOKEN', 'ghs_example')

    await run()

    expect(readFileSync(join(root, 'tack-token'), 'utf8')).toBe('ghs_example')
  })

  it('puts nix-options before run when it falls back to nix', async () => {
    rmSync(join(root, 'bin', 'tack'))
    writeFileSync(join(root, 'bin', 'nix'), fakeTack)
    chmodSync(join(root, 'bin', 'nix'), 0o755)
    vi.stubEnv('PATH', join(root, 'bin'))
    vi.stubEnv('INPUT_TACK', 'github:example/tack')
    vi.stubEnv('INPUT_NIX-OPTIONS', '--option sandbox false\n--impure')

    await run()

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

  it('fills the summary into pr-body', async () => {
    tackRewritesLockTo(fixture.replace(OLD_REV, NEW_REV))
    vi.stubEnv('INPUT_PR-BODY', 'Pins moved.\n\n{{ summary }}\n')

    await run()

    const result = outputs()
    expect(result['pr-body']).toBe(`Pins moved.\n\n${result['summary']}`)
  })

  it('falls back to the update-flake-lock input names', async () => {
    const other = join(project, 'nix', '.tack')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'pins.toml'), '[inputs]\n')
    vi.stubEnv('INPUT_INPUTS', 'agenix disko')
    vi.stubEnv('INPUT_PATH-TO-FLAKE-DIR', 'nix')

    await run()

    expect(tackArgs()).toEqual(['update', 'agenix', 'disko'])
    expect(outputs()['tack-dir']).toBe('nix/.tack')
  })

  it('prefers pins and tack-dir over the deprecated names', async () => {
    vi.stubEnv('INPUT_PINS', 'agenix')
    vi.stubEnv('INPUT_INPUTS', 'disko')
    vi.stubEnv('INPUT_TACK-DIR', '.tack')
    vi.stubEnv('INPUT_PATH-TO-FLAKE-DIR', 'missing')

    await run()

    expect(tackArgs()).toEqual(['update', 'agenix'])
    expect(outputs()['tack-dir']).toBe('.tack')
  })

  it('reads the project from tack-dir', async () => {
    const other = join(project, 'nested', 'pins')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'pins.toml'), '[inputs]\n')
    vi.stubEnv('INPUT_TACK-DIR', 'nested/pins')

    await run()

    expect(readFileSync(join(root, 'tack-dir'), 'utf8')).toBe(other)
    expect(outputs()['tack-dir']).toBe('nested/pins')
  })

  it('fails with the exit code when tack fails', async () => {
    vi.stubEnv('FAKE_TACK_EXIT', '3')

    await run()

    expect(errors).toEqual([
      expect.stringContaining('tack update failed with exit code 3')
    ])
    expect(process.exitCode).toBe(1)
    expect(outputs()).toEqual({})
  })

  it('fails without running tack when tack-dir has no pins.toml', async () => {
    rmSync(join(project, '.tack', 'pins.toml'))

    await run()

    expect(errors).toEqual([expect.stringContaining('pins.toml')])
    expect(process.exitCode).toBe(1)
    expect(existsSync(join(root, 'tack-argv'))).toBe(false)
  })

  it('fails when neither tack nor nix is on PATH', async () => {
    mkdirSync(join(root, 'empty'))
    vi.stubEnv('PATH', join(root, 'empty'))

    await run()

    expect(errors).toEqual([expect.stringMatching(/Neither tack nor nix/)])
    expect(process.exitCode).toBe(1)
  })

  it('treats every pin as added when the lock did not exist yet', async () => {
    rmSync(lockPath())
    tackRewritesLockTo(fixture)

    await run()

    const result = outputs()
    expect(result['changed']).toBe('true')
    expect(result['summary']).toContain('4 pins changed.')
    expect(result['summary']).toContain(
      '| `agenix` | added | none | `60b6a60` |  |'
    )
  })

  it('fails without running tack when accept is not a boolean', async () => {
    vi.stubEnv('INPUT_ACCEPT', 'maybe')

    await run()

    expect(errors).toEqual([expect.stringContaining('accept')])
    expect(process.exitCode).toBe(1)
    expect(existsSync(join(root, 'tack-argv'))).toBe(false)
  })

  it('fails when the lock written by tack is not valid', async () => {
    tackRewritesLockTo('not json')

    await run()

    expect(errors).toEqual([expect.stringContaining('pins.lock.json')])
    expect(process.exitCode).toBe(1)
    expect(outputs()).toEqual({})
  })

  it('runs the tack installable through nix when tack is not on PATH', async () => {
    const nixOnly = join(root, 'nix-only')
    mkdirSync(nixOnly)
    writeFileSync(join(nixOnly, 'nix'), fakeTack)
    chmodSync(join(nixOnly, 'nix'), 0o755)
    vi.stubEnv('PATH', nixOnly)
    vi.stubEnv('INPUT_TACK', 'github:example/tack#tack')
    vi.stubEnv('INPUT_PINS', 'agenix')

    await run()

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
})
