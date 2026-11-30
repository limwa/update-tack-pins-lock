# Update tack pins lock

A GitHub Action that runs
[`tack update`](https://github.com/manic-systems/tack), reports which pins in
`.tack/pins.lock.json` changed, and opens a pull request with the changes
through
[`peter-evans/create-pull-request`](https://github.com/peter-evans/create-pull-request).
Its inputs follow
[`DeterminateSystems/update-flake-lock`](https://github.com/DeterminateSystems/update-flake-lock).

## Requirements

The action runs `tack` from `PATH` when it finds one. Otherwise it runs
`nix run nixpkgs#tack`, so the job needs nix. The action does not install nix.
Add a nix installer step before it, such as
[`DeterminateSystems/nix-installer-action`](https://github.com/DeterminateSystems/nix-installer-action).

The action is a composite action. Its tack step runs `dist/index.js` with the
`node` on the runner's `PATH`, which must be Node.js 20 or later. GitHub-hosted
runners have one.

The directory in `tack-dir` must contain a `pins.toml` and sit inside the
checkout, because the pull request step commits it with git.

## Inputs

These inputs control `tack update`:

| Name                | Default               | Description                                                                                                  |
| ------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `tack-dir`          | `.tack`               | Directory that holds `pins.toml` and `pins.lock.json`, relative to the workspace.                            |
| `pins`              | empty                 | Pins or groups to update, separated by commas or whitespace. Empty updates every pin.                        |
| `exclude`           | empty                 | Pins or groups to leave alone, separated by commas or whitespace.                                            |
| `inputs`            | empty                 | Deprecated alias of `pins` from `update-flake-lock`. Read only when `pins` is empty.                         |
| `path-to-flake-dir` | empty                 | Deprecated, from `update-flake-lock`. When `tack-dir` is empty, the action uses `<path-to-flake-dir>/.tack`. |
| `accept`            | `false`               | Pass `--accept` to `tack update`, which relocks drifted pins.                                                |
| `tack`              | `nixpkgs#tack`        | Nix installable to run when `tack` is not on `PATH`.                                                         |
| `nix-options`       | empty                 | Options for the `nix` command that runs tack, separated by whitespace. Unused when `tack` is on `PATH`.      |
| `token`             | `${{ github.token }}` | Token that tack uses for the GitHub API as `GITHUB_TOKEN`, and that pushes and opens the pull request.       |

These inputs control the pull request:

| Name                  | Default                                        | Description                                                                  |
| --------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `commit-msg`          | `pins.lock.json: Update`                       | Commit message.                                                              |
| `base`                | checked-out branch                             | Base branch of the pull request.                                             |
| `branch`              | `update_tack_pins_lock_action`                 | Branch of the pull request.                                                  |
| `push-to-fork`        | empty                                          | Fork, as `owner/repo-fork`, to push the branch to.                           |
| `pr-title`            | `pins.lock.json: Update`                       | Title of the pull request.                                                   |
| `pr-body`             | short note with the summary                    | Body of the pull request. `{{ summary }}` becomes the table of changed pins. |
| `pr-labels`           | empty                                          | Labels, separated by commas or newlines.                                     |
| `pr-assignees`        | empty                                          | Assignees, separated by commas or newlines.                                  |
| `pr-reviewers`        | empty                                          | Reviewers to request, separated by commas or newlines.                       |
| `git-author-name`     | `github-actions[bot]`                          | Commit author name. Ignored when `sign-commits` is `true`.                   |
| `git-author-email`    | `github-actions[bot]@users.noreply.github.com` | Commit author email. Ignored when `sign-commits` is `true`.                  |
| `git-committer-name`  | `github-actions[bot]`                          | Committer name. Ignored when `sign-commits` is `true`.                       |
| `git-committer-email` | `github-actions[bot]@users.noreply.github.com` | Committer email. Ignored when `sign-commits` is `true`.                      |
| `sign-commits`        | `false`                                        | Sign the commit with GPG. The key's identity becomes author and committer.   |
| `gpg-private-key`     | empty                                          | GPG private key that signs the commit.                                       |
| `gpg-fingerprint`     | empty                                          | Fingerprint of the GPG subkey to use.                                        |
| `gpg-passphrase`      | empty                                          | Passphrase of the GPG private key.                                           |

## Outputs

| Name                     | Description                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `changed`                | `true` when `pins.lock.json` differs after the update. Otherwise `false`.                  |
| `summary`                | Markdown table of the changed pins. GitHub pins get a compare link between the two revs.   |
| `tack-dir`               | The tack directory relative to the workspace, which holds every file `tack update` writes. |
| `pull-request-number`    | Number of the pull request.                                                                |
| `pull-request-url`       | URL of the pull request.                                                                   |
| `pull-request-operation` | `created`, `updated`, or `closed`.                                                         |

The action compares the lock file before and after `tack update` runs, and
`changed` is `true` when the file differs at all. It also writes `summary` to
the job summary.

`tack update` writes more than the lock. It also vendors patch files, writes
`diffs/*.diff`, and can rewrite `pins.toml` and `default.nix`. The pull request
commits everything under `tack-dir` and nothing else.

When a pin fails or drifts, tack saves the pins that did work and then exits
non-zero. The step fails before it opens a pull request, and the checkout keeps
the partly updated lock. Do not put `continue-on-error` on the step.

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
        uses: OWNER/update-tack-pins-lock-action@v1
        with:
          pr-labels: dependencies
```

Replace `OWNER` with the account that hosts this action.

## Permissions

The job needs `contents: write` to push the branch and `pull-requests: write` to
open the pull request. Enable **Allow GitHub Actions to create and approve pull
requests** in the repository settings, or the pull request step fails.

Pull requests opened with the default `GITHUB_TOKEN` do not start other
workflows. Pass a personal access token or a GitHub App token as `token` if you
want CI to run on them.

## Development

Use the `flake.nix` development shell, or install Node.js 24 and corepack.

```bash
pnpm install
pnpm run all
```

`pnpm run all` formats, lints, type checks, tests, and bundles the action into
`dist/index.js`. Commit the bundle. The `Check Transpiled JavaScript` workflow
fails when `dist/` is out of date.
