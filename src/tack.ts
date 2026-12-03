import { Array as Arr, Effect } from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'
import { TackFailed, TackNotFound } from './errors.js'
import type { Inputs } from './inputs.js'

const NIX_FLAGS = ['--extra-experimental-features', 'nix-command flakes']

export const runTack = Effect.fn('runTack')(function* (inputs: Inputs) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const update = [
    'update',
    ...(inputs.accept ? ['--accept'] : []),
    ...Arr.map(inputs.exclude, (name) => `--exclude=${name}`),
    ...inputs.pins
  ]
  const run = (command: string, args: readonly string[]) =>
    spawner.exitCode(
      ChildProcess.make(command, args, {
        env: {
          ...(inputs.token === '' ? {} : { GITHUB_TOKEN: inputs.token }),
          TACK_DIR: inputs.tackDir
        },
        extendEnv: true,
        stdout: 'inherit',
        stderr: 'inherit'
      })
    )

  const exitCode = yield* run('tack', update).pipe(
    Effect.catchReason('PlatformError', 'NotFound', () =>
      run('nix', [
        ...NIX_FLAGS,
        ...inputs.nixOptions,
        'run',
        inputs.tack,
        '--',
        ...update
      ])
    ),
    Effect.catchReason(
      'PlatformError',
      'NotFound',
      () =>
        new TackNotFound({
          message:
            'Neither tack nor nix is on PATH. Install nix in an earlier step, for example with DeterminateSystems/nix-installer-action.'
        }),
      Effect.die
    )
  )

  if (exitCode !== 0) {
    return yield* new TackFailed({
      message: `tack update failed with exit code ${exitCode}.`,
      exitCode
    })
  }
})
