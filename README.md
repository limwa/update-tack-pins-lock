# Update tack pins lock

A GitHub Action that runs [`tack update`](https://github.com/manic-systems/tack)
and reports which pins in `.tack/pins.lock.json` changed. It sets a `changed`
output and a Markdown `summary` with the old and new revision of each pin.

The action does not create pull requests. Chain
[`peter-evans/create-pull-request`](https://github.com/peter-evans/create-pull-request)
after it, as the example below does.

## Requirements

The action runs `tack` from `PATH` when it finds one. Otherwise it runs
`nix run nixpkgs#tack`, so the job needs nix. The action does not install nix.
Add a nix installer step before it, such as
[`DeterminateSystems/nix-installer-action`](https://github.com/DeterminateSystems/nix-installer-action).

The directory in `tack-dir` must contain a `pins.toml`. The action does not call
git, but `create-pull-request` does, so the job still needs a checkout.

Tack calls the GitHub API. Pass `GITHUB_TOKEN` to the step through `env`, as the
example does. Without it, tack runs into the rate limit for anonymous requests
and `tack update` fails.

## Inputs

| Name       | Default        | Description                                                                           |
| ---------- | -------------- | ------------------------------------------------------------------------------------- |
| `tack-dir` | `.tack`        | Directory that holds `pins.toml` and `pins.lock.json`, relative to the workspace.     |
| `pins`     | empty          | Pins or groups to update, separated by commas or whitespace. Empty updates every pin. |
| `exclude`  | empty          | Pins or groups to leave alone, separated by commas or whitespace.                     |
| `accept`   | `false`        | Pass `--accept` to `tack update`, which relocks drifted pins.                         |
| `tack`     | `nixpkgs#tack` | Nix installable to run when `tack` is not on `PATH`.                                  |

## Outputs

| Name       | Description                                                                                |
| ---------- | ------------------------------------------------------------------------------------------ |
| `changed`  | `true` when `pins.lock.json` differs after the update. Otherwise `false`.                  |
| `summary`  | Markdown table of the changed pins. GitHub pins get a compare link between the two revs.   |
| `tack-dir` | The tack directory relative to the workspace, which holds every file `tack update` writes. |

The action compares the lock file before and after `tack update` runs, and
`changed` is `true` when the file differs at all. It also writes `summary` to
the job summary.

`tack update` writes more than the lock. It also vendors patch files, writes
`diffs/*.diff`, and can rewrite `pins.toml` and `default.nix`. Pass `tack-dir`
to `add-paths`, as the example does, so the pull request carries all of them.

When a pin fails or drifts, tack saves the pins that did work and then exits
non-zero. The step fails and the checkout keeps the partly updated lock. Do not
put `continue-on-error` on the update step.

## Example

This workflow opens a pull request every Monday, or on demand, when a pin moved.

```yaml
name: Update tack pins

on:
  schedule:
    - cron: '0 6 * * 1'
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v6

      - name: Install Nix
        uses: DeterminateSystems/nix-installer-action@v23

      - name: Update pins
        id: update
        uses: OWNER/update-tack-pins-lock-action@v1
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}

      - name: Open pull request
        if: steps.update.outputs.changed == 'true'
        uses: peter-evans/create-pull-request@v8
        with:
          branch: update-tack-pins
          commit-message: Update tack pins
          title: Update tack pins
          body: ${{ steps.update.outputs.summary }}
          add-paths: ${{ steps.update.outputs.tack-dir }}
```

Replace `OWNER` with the account that hosts this action.

## Permissions

The job needs `contents: write` to push the branch and `pull-requests: write` to
open the pull request. Enable **Allow GitHub Actions to create and approve pull
requests** in the repository settings, or `create-pull-request` fails.

Pull requests opened with the default `GITHUB_TOKEN` do not start other
workflows. Pass a personal access token or a GitHub App token to
`create-pull-request` if you want CI to run on them.

## Why the action leaves pull requests to another action

`create-pull-request` already handles branches, commits, labels, and reviewers.
Keeping that out of this action lets you choose all of them, and keeps this
action to one job. It runs tack and reports the difference.

## Development

Use the `flake.nix` development shell, or install Node.js 24 and corepack.

```bash
pnpm install
pnpm run all
```

`pnpm run all` formats, lints, type checks, tests, and bundles the action into
`dist/index.js`. Commit the bundle. The `Check Transpiled JavaScript` workflow
fails when `dist/` is out of date.
