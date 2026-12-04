<div align="center">

# Update tack pins lock

**Keep your [tack](https://github.com/manic-systems/tack) pins up to date with a
pull request, on a schedule.**

[![CI](https://github.com/limwa/update-tack-pins-lock/actions/workflows/ci.yml/badge.svg)](https://github.com/limwa/update-tack-pins-lock/actions/workflows/ci.yml)
[![Check dist](https://github.com/limwa/update-tack-pins-lock/actions/workflows/check-dist.yml/badge.svg)](https://github.com/limwa/update-tack-pins-lock/actions/workflows/check-dist.yml)
[![License](https://img.shields.io/github/license/limwa/update-tack-pins-lock)](LICENSE)

</div>

---

This action runs `tack update`, compares `.tack/pins.lock.json` before and
after, and opens a pull request with the changes and a table of every pin that
moved. If nothing changed, it opens no pull request.

Coming from
[`update-flake-lock`](https://github.com/DeterminateSystems/update-flake-lock)?
See [Migrating from `update-flake-lock`](#migrating-from-update-flake-lock).

## Example

Here's a workflow that opens a pull request every Monday, or when you run it by
hand:

```yaml
name: Update tack pins

on:
  workflow_dispatch: # allows manual triggering
  schedule:
    - cron: '0 6 * * 1' # runs weekly on Monday at 06:00

jobs:
  update-tack-pins:
    permissions:
      contents: write
      pull-requests: write
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: DeterminateSystems/nix-installer-action@v23
      - uses: limwa/update-tack-pins-lock@main
        with:
          pr-title: 'Update tack pins' # Title of PR to be created
          pr-labels: | # Labels to be set on the PR
            dependencies
            automated
```

The action runs `nix run nixpkgs#tack`, so the job needs Nix. If `tack` is
already on `PATH`, the action uses that instead.

You also need to enable **Allow GitHub Actions to create and approve pull
requests** under **Settings > Actions > General** in your repository.

The pull request lists each pin that changed:

> | Pin       | Change  | Old       | New       | Compare |
> | --------- | ------- | --------- | --------- | ------- |
> | `nixpkgs` | updated | `1a2b3c4` | `5d6e7f8` | compare |

## Example updating specific pins

By default, the action updates every pin. To update only some of them, list the
pins or groups in `pins`. To skip some, list them in `exclude`. Separate names
with commas or spaces.

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    pins: nixpkgs home-manager
    exclude: some-slow-pin
```

## Example using a different tack directory

The action looks for `pins.toml` in `.tack` by default. The directory must be
inside the checkout.

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    tack-dir: nix/tack
```

## Example relocking drifted pins

A pin has drifted when the content tack fetches no longer matches the hash in
the lock. By default, `tack update` treats this as an error. Set `accept` to
relock drifted pins, so they show up in the pull request instead.

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    accept: true
```

## Example adding options to the nix command

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    nix-options: --option sandbox false
```

To run a different tack, set `tack` to a Nix installable:

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    tack: github:manic-systems/tack
```

## Example that prints the number of the created PR

```yaml
- uses: limwa/update-tack-pins-lock@main
  id: update
- name: Print PR number
  if: steps.update.outputs.changed == 'true'
  run:
    echo Pull request number is ${{ steps.update.outputs.pull-request-number }}.
```

The action also sets `pull-request-url`, `pull-request-operation` (`created`,
`updated`, or `closed`), `summary` (the table of changed pins), and `tack-dir`.

## Example using a different Git user

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    git-author-name: Jane Author
    git-author-email: github-actions[bot]@users.noreply.github.com
    git-committer-name: John Committer
    git-committer-email: github-actions[bot]@users.noreply.github.com
```

## Running GitHub Actions CI

GitHub Actions does not run workflows on pull requests that an action opens with
the default `GITHUB_TOKEN`.

### Without a personal access token

Close and reopen the pull request. This starts the workflows.

### With a personal access token

Create a personal access token or a GitHub App token that can write to the
repository, store it as a secret, and pass it as `token`:

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    token: ${{ secrets.GH_TOKEN_FOR_UPDATES }}
```

## With GPG commit signing

Store your GPG private key and its passphrase as secrets:

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    sign-commits: true
    gpg-private-key: ${{ secrets.GPG_PRIVATE_KEY }}
    gpg-fingerprint: 32FA8F2C3BBCCA9C # optional, selects a subkey
    gpg-passphrase: ${{ secrets.GPG_PASSPHRASE }}
```

The key's identity becomes the commit author and committer, so the `git-*`
inputs are ignored.

## Custom PR body

`{{ summary }}` in `pr-body` becomes the table of changed pins:

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    pr-body: |
      Weekly pin update.

      {{ summary }}
```

## Add assignees or reviewers

Separate usernames with commas or newlines:

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    pr-assignees: some-user
    pr-reviewers: |
      some-user
      some-other-user
```

The commit message, branch, and base branch are set with `commit-msg`, `branch`,
and `base`. To push the branch to a fork, set `push-to-fork` to
`owner/repo-fork`.

## What gets committed

The pull request commits everything under the tack directory and nothing else.
Besides the lock, `tack update` can vendor patches, write `diffs/*.diff`, and
rewrite `pins.toml` and `default.nix`.

If a pin fails to update, tack saves the pins that did update and exits with an
error. The job fails and no pull request is opened. Do not set
`continue-on-error` on the step, because it hides the failure and leaves a
half-updated lock for the steps after it.

## Migrating from `update-flake-lock`

This action takes the same inputs as `update-flake-lock`, so most workflows need
only a few changes. It updates tack pins, not `flake.lock`. If you still have
flake inputs to update, keep `update-flake-lock` as well.

### 1. Replace the action

```diff
 steps:
   - uses: actions/checkout@v6
   - uses: DeterminateSystems/nix-installer-action@v23
-  - uses: DeterminateSystems/update-flake-lock@main
+  - uses: limwa/update-tack-pins-lock@main
```

### 2. Rename `inputs` to `pins`

```diff
 with:
-  inputs: nixpkgs home-manager
+  pins: nixpkgs home-manager
```

### 3. Replace `path-to-flake-dir` with `tack-dir`

`tack-dir` points at the tack directory itself, not at the directory that
contains it.

```diff
 with:
-  path-to-flake-dir: nix/
+  tack-dir: nix/.tack
```

The old names still work, but they are deprecated.

### 4. Update a custom `pr-body`

The action only replaces `{{ summary }}`. Other templates, such as
`{{ env.GIT_COMMIT_MESSAGE }}`, stay as they are.

````diff
 pr-body: |
   Automated changes.

-  ```
-  {{ env.GIT_COMMIT_MESSAGE }}
-  ```
+  {{ summary }}
````

### 5. Update names that mention `flake.lock`

The defaults are now `pins.lock.json: Update` for `commit-msg` and `pr-title`,
and `update_tack_pins_lock_action` for `branch`. If you set any of them, update
the values:

```diff
 with:
-  commit-msg: 'flake.lock: Update'
-  pr-title: 'Update flake.lock'
+  commit-msg: 'pins.lock.json: Update'
+  pr-title: 'Update tack pins'
```

### 6. Close the old pull request

The new action pushes to a different branch. Close any open pull request from
`update_flake_lock_action` after the first run.

## Contributing

Use the `flake.nix` development shell, or install Node.js 24 and corepack.

```bash
pnpm install
pnpm run all
```

`pnpm run all` formats, lints, type checks, tests, and bundles the action into
`dist/index.js`. Commit the bundle, since the `Check Transpiled JavaScript`
workflow fails when `dist/` is out of date.
