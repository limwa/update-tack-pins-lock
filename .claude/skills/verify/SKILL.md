---
name: verify
description:
  Drive the update-tack-pins-lock-action GitHub Action (bundled dist/index.js)
  the way the Actions runner does, with a fake or real tack, and capture
  outputs, step summary, exit code and the rewritten pins.lock.json as proof.
  Use to confirm a change to src/ works in the shipped bundle, not just in
  vitest.
---

# Verify update-tack-pins-lock-action

The surface is a composite action whose tack step runs `dist/index.js`. The
runner passes inputs as `INPUT_<NAME>` env vars and reads results from the files
named by `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY`. There is no server. Each run
is a short process in its own throwaway workspace, so any number of runs can go
side by side.

All commands run from the repo root through the dev shell: `direnv exec . <cmd>`
(node and pnpm come from `flake.nix`; outside it `node` is missing).

## Launch

Build the bundle once per source change. The skill drives `dist/`, not `src/`:

```sh
direnv exec . pnpm install --frozen-lockfile   # first time only
direnv exec . pnpm package                     # rebuilds dist/index.js
```

Ready means `scripts/doctor.sh` prints `DOCTOR OK`.

Then make a workspace per scenario. It prints the path:

```sh
ws=$(direnv exec . .claude/skills/verify/scripts/new-workspace.sh fake [lock-after.json])
ws=$(direnv exec . .claude/skills/verify/scripts/new-workspace.sh real)
ws=$(direnv exec . .claude/skills/verify/scripts/new-workspace.sh empty)
```

- `fake`: `project/.tack/` holds `tests/fixtures/pins.lock.json` and a stub
  `pins.toml`. `bin/tack` is `scripts/fake-tack.sh`, which is first on PATH. If
  you pass a `lock-after.json` (or write `$ws/lock-after.json` later), fake tack
  copies it over the lock, which simulates what `tack update` writes. It records
  argv in `$ws/tack-argv` and the `TACK_DIR` it saw in `$ws/tack-dir-seen`. Set
  `FAKE_TACK_EXIT=N` on the run to make it fail.
- `real`: `tack init` into `project/.tack` with `nix run nixpkgs#tack`. This
  needs nix and network, and takes about 10 s per tack call. `bin/` stays empty,
  so the action itself falls back to `nix run nixpkgs#tack`, which is the
  production path on a runner without tack.
- `empty`: no `.tack` at all, for the missing-pins.toml path.

## Doctor

```sh
direnv exec . .claude/skills/verify/scripts/doctor.sh
```

This is read-only. It checks that node is on PATH, that `dist/index.js` exists
and is newer than `src/`, `package.json` and `pnpm-lock.yaml`, and whether nix
(real mode) is available. A `STALE` line means you would be verifying old code:
run `pnpm package`. It warns if a real `tack` is on your PATH, because real mode
would then use it instead of nixpkgs#tack.

## Drive

```sh
direnv exec . .claude/skills/verify/scripts/run-action.sh "$ws" [input=value ...] [ENV=value ...]
```

Inputs are `tack-dir`, `pins`, `exclude`, `accept`, `tack`, `token`,
`nix-options` and `pr-body`, the names from `action.yml`. They become `INPUT_*`
vars. Anything else passes through as env, for example `FAKE_TACK_EXIT=3`. Only
`INPUT_*` you pass are set. Unset inputs read as `''`, as on a runner where
`action.yml` defaults are missing, so pass `tack-dir=.tack` when you want to
test the default literally. The code also falls back to `.tack` and
`nixpkgs#tack` on empty input.

Per-feature recipes are in `features/`.

## Evidence

Each run leaves these files in `$ws`:

| File                                            | Proves                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| `exit-code`                                     | `0` on success, `1` when `core.setFailed` ran                          |
| `stdout.log`                                    | runner log, including `::error::<message>` lines and tack's own output |
| `outputs.txt`                                   | parsed `changed`, `summary` and `tack-dir` outputs                     |
| `github-output`                                 | raw GITHUB_OUTPUT file                                                 |
| `step-summary`                                  | markdown written to the job summary                                    |
| `project/.tack/pins.lock.json`                  | the side effect: the lock tack rewrote                                 |
| `tack-argv`, `tack-dir-seen`, `tack-token-seen` | (fake) exactly what the action passed to tack                          |

The pull request steps of `action.yml` (GPG import, identity,
create-pull-request) run only on a real runner. This skill does not drive them.

Proof standards:

- Run `dist/index.js`, which is what the runner loads. Vitest covers `src/`.
  This skill covers the bundle.
- Check the action and the state it produced. Assert the `outputs.txt` values
  and the `tack-argv` or lock contents, not only the exit code.
- For anything about real tack behavior (argument parsing, lock format, nix
  fallback), use `real` mode. Fake tack mirrors only the interface the action
  depends on.
- `changed` comes from comparing lock bytes, and `summary` comes from a parsed
  diff. When they disagree, that is a real result to report, not noise.

## Cleanup

Workspaces live under `.verify-runs/` (gitignored), or under `$VERIFY_RUNS` if
you set it. They are the evidence, so keep them until you have reported. Nothing
keeps running after `run-action.sh` returns. A `real` run that you interrupted
leaves only its own `nix run` child. Kill that by PID, never by name. To discard
old runs:

```sh
rm -rf .verify-runs/<run-dir>     # one run
rm -rf .verify-runs               # all runs, after reporting
```

## Helpers

All of them live in `scripts/` and are executable:

- `new-workspace.sh fake|real|empty [lock-after.json]` prints the workspace
  path.
- `run-action.sh <ws> [k=v ...]` runs `dist/index.js` and prints
  `exit=N evidence: <ws>`.
- `doctor.sh` runs the preflight above.
- `fake-tack.sh` is copied into fake workspaces as `bin/tack`. Don't call it
  directly.
