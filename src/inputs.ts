import * as core from '@actions/core'
import { Effect } from 'effect'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { InvalidInput } from './errors.js'

export interface Inputs {
  readonly workspace: string
  readonly tackDir: string
  readonly pins: readonly string[]
  readonly exclude: readonly string[]
  readonly accept: boolean
  readonly tack: string
  readonly token: string
  readonly nixOptions: readonly string[]
  readonly prBody: string
}

const list = (name: string): string[] =>
  core
    .getInput(name)
    .split(/[\s,]+/)
    .filter(Boolean)

export const readInputs: Effect.Effect<Inputs, InvalidInput> = Effect.gen(
  function* () {
    const workspace = process.env['GITHUB_WORKSPACE'] ?? process.cwd()
    const tackDir = resolve(
      workspace,
      core.getInput('tack-dir') ||
        join(core.getInput('path-to-flake-dir'), '.tack')
    )
    const accept = yield* Effect.try({
      try: () =>
        core.getInput('accept') === '' ? false : core.getBooleanInput('accept'),
      catch: (error) =>
        new InvalidInput({
          message: error instanceof Error ? error.message : String(error)
        })
    })

    if (!existsSync(join(tackDir, 'pins.toml'))) {
      return yield* new InvalidInput({
        message: `No pins.toml found in ${tackDir}. Set the tack-dir input to the directory that holds your tack project.`
      })
    }

    return {
      workspace,
      tackDir,
      pins: list('pins').length > 0 ? list('pins') : list('inputs'),
      exclude: list('exclude'),
      accept,
      tack: core.getInput('tack') || 'nixpkgs#tack',
      token: core.getInput('token'),
      nixOptions: core.getInput('nix-options').split(/\s+/).filter(Boolean),
      prBody: core.getInput('pr-body')
    }
  }
)
