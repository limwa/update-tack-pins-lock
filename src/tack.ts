import * as exec from '@actions/exec'
import * as io from '@actions/io'
import { Effect } from 'effect'
import { TackFailed, TackNotFound } from './errors.js'
import type { Inputs } from './inputs.js'

const NIX_FLAGS = ['--extra-experimental-features', 'nix-command flakes']

const which = (tool: string) =>
  Effect.promise(() => io.which(tool, false)).pipe(
    Effect.map((path) => path || undefined)
  )

const launcher = (tack: string, nixOptions: readonly string[]) =>
  Effect.gen(function* () {
    const direct = yield* which('tack')
    if (direct !== undefined) return { command: direct, prefix: [] }

    const nix = yield* which('nix')
    if (nix !== undefined) {
      return {
        command: nix,
        prefix: [...NIX_FLAGS, ...nixOptions, 'run', tack, '--']
      }
    }

    return yield* new TackNotFound({
      message:
        'Neither tack nor nix is on PATH. Install nix in an earlier step, for example with DeterminateSystems/nix-installer-action.'
    })
  })

export const runTack = (inputs: Inputs) =>
  Effect.gen(function* () {
    const { command, prefix } = yield* launcher(inputs.tack, inputs.nixOptions)
    const args = [
      ...prefix,
      'update',
      ...(inputs.accept ? ['--accept'] : []),
      ...inputs.exclude.map((name) => `--exclude=${name}`),
      ...inputs.pins
    ]

    const exitCode = yield* Effect.promise(() =>
      exec.exec(command, args, {
        env: {
          ...(process.env as Record<string, string>),
          ...(inputs.token === '' ? {} : { GITHUB_TOKEN: inputs.token }),
          TACK_DIR: inputs.tackDir
        },
        ignoreReturnCode: true
      })
    )

    if (exitCode !== 0) {
      return yield* new TackFailed({
        message: `tack update failed with exit code ${exitCode}.`,
        exitCode
      })
    }
  })
