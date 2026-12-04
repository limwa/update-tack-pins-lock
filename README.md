<div align="center">

# Update tack pins lock

**Keep your [tack](https://github.com/manic-systems/tack) pins up to date with a
pull request, on a schedule.**

[![CI](https://github.com/limwa/update-tack-pins-lock/actions/workflows/ci.yml/badge.svg)](https://github.com/limwa/update-tack-pins-lock/actions/workflows/ci.yml)
[![Check dist](https://github.com/limwa/update-tack-pins-lock/actions/workflows/check-dist.yml/badge.svg)](https://github.com/limwa/update-tack-pins-lock/actions/workflows/check-dist.yml)
[![License](https://img.shields.io/github/license/limwa/update-tack-pins-lock)](LICENSE)

</div>

---

This action runs `tack update` and opens a pull request with the result. The
pull request lists every pin that changed. If no pin changed, the action does
not open a pull request.

Coming from
[`update-flake-lock`](https://github.com/DeterminateSystems/update-flake-lock)?
See [Migrating from `update-flake-lock`](#migrating-from-update-flake-lock).

## Contents

- [Quick start](#quick-start)
- [What the pull request contains](#what-the-pull-request-contains)
- [Configuration](#configuration)
- [Running CI on the pull request](#running-ci-on-the-pull-request)
- [When `tack update` fails](#when-tack-update-fails)
- [Inputs](#inputs)
- [Outputs](#outputs)
- [Migrating from `update-flake-lock`](#migrating-from-update-flake-lock)
- [Contributing](#contributing)

## Quick start

1. In your repository, go to **Settings > Actions > General** and enable **Allow
   GitHub Actions to create and approve pull requests**.
1. Add this workflow as `.github/workflows/update-tack-pins.yml`:

   ```yaml
   name: Update tack pins

   on:
     workflow_dispatch: # lets you run it by hand
     schedule:
       - cron: '0 6 * * 1' # every Monday at 06:00 UTC

   jobs:
     update-tack-pins:
       permissions:
         contents: write
         pull-requests: write
       runs-on: ubuntu-latest
       steps:
         - uses: actions/checkout@v6
         - uses: DeterminateSystems/nix-installer-action@v23
         - uses: limwa/update-tack-pins-lock@v1
           with:
             pr-title: 'Update tack pins'
             pr-labels: |
               dependencies
               automated
   ```

The action runs `tack` from `PATH` if it is there. If not, it runs
`nix run nixpkgs#tack`, so the job needs Nix. That is why the workflow installs
Nix before the action.

## What the pull request contains

The pull request body has a table of the pins that changed:

> | Pin       | Change  | Old       | New       | Compare |
> | --------- | ------- | --------- | --------- | ------- |
> | `nixpkgs` | updated | `1a2b3c4` | `5d6e7f8` | compare |

The commit includes every file in the tack directory and no files outside it.
Besides `pins.lock.json`, `tack update` can vendor patches, write
`diffs/*.diff`, and rewrite `pins.toml` and `default.nix`.

If a later run finds new changes, the action updates the same pull request. If
the pins are back in sync with the base branch, it closes the pull request.

## Configuration

Each example below shows only the action step. Add the inputs to the step in
your workflow.

### Update only some pins

By default, the action updates every pin. Set `pins` to update only the listed
pins or groups. Set `exclude` to skip pins or groups. Separate names with commas
or spaces.

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    pins: nixpkgs home-manager
    exclude: some-slow-pin
```

### Use a different tack directory

By default, the action looks for `pins.toml` in `.tack`. Set `tack-dir` to a
different directory, relative to the repository root. The directory must be
inside the checkout.

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    tack-dir: nix/tack
```

### Relock drifted pins

A pin has drifted when the content that tack fetches no longer matches the hash
in the lock. By default, `tack update` stops with an error. Set `accept` to
relock drifted pins, so that they show up in the pull request instead.

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    accept: true
```

### Change how tack runs

These inputs apply only when `tack` is not on `PATH` and the action runs it with
Nix. Set `tack` to run a different Nix installable, and `nix-options` to pass
options to the `nix` command:

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    tack: github:manic-systems/tack
    nix-options: --option sandbox false
```

### Customize the pull request

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    pr-title: 'Update tack pins'
    pr-body: |
      Weekly pin update.

      {{ summary }}
    pr-labels: dependencies
    pr-assignees: some-user
    pr-reviewers: |
      some-user
      some-other-user
    commit-msg: 'pins.lock.json: Update'
    branch: update-tack-pins
    base: main
```

- In `pr-body`, the action replaces `{{ summary }}` with the table of changed
  pins.
- Separate labels, assignees, and reviewers with commas or newlines.
- To push the branch to a fork, set `push-to-fork` to `owner/repo-fork`.

### Set the commit author

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    git-author-name: Jane Author
    git-author-email: jane@example.com
    git-committer-name: John Committer
    git-committer-email: john@example.com
```

### Sign commits with GPG

Store your GPG private key and its passphrase as repository secrets, then pass
them to the action:

```yaml
- uses: limwa/update-tack-pins-lock@v1
  with:
    sign-commits: true
    gpg-private-key: ${{ secrets.GPG_PRIVATE_KEY }}
    gpg-fingerprint: 32FA8F2C3BBCCA9C # optional, selects a subkey
    gpg-passphrase: ${{ secrets.GPG_PASSPHRASE }}
```

When `sign-commits` is `true`, the identity of the key becomes the commit author
and committer. The action ignores the `git-*` inputs.

### Use the outputs in later steps

Give the step an `id` to read its [outputs](#outputs):

```yaml
- uses: limwa/update-tack-pins-lock@v1
  id: update
- name: Print PR number
  if: steps.update.outputs.changed == 'true'
  run:
    echo Pull request number is ${{ steps.update.outputs.pull-request-number }}.
```

## Running CI on the pull request

GitHub Actions does not run workflows on pull requests that an action opens with
the default `GITHUB_TOKEN`. You have two options:

- **Close and reopen the pull request.** This starts the workflows. You must do
  this for each pull request.
- **Use a different token.** Create a personal access token or a GitHub App
  token that can write to the repository. Store it as a secret and pass it as
  `token`:

  ```yaml
  - uses: limwa/update-tack-pins-lock@v1
    with:
      token: ${{ secrets.GH_TOKEN_FOR_UPDATES }}
  ```

## When `tack update` fails

If a pin fails to update, tack saves the pins that did update and exits with an
error. The job then fails, and the action does not open a pull request.

Do not set `continue-on-error` on the step. It hides the failure and leaves a
partly updated lock for the steps that follow.

## Inputs

All inputs are optional.

| Input                 | Default                                        | Description                                                                                          |
| --------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pins`                | all pins                                       | Pins or groups to update, separated by commas or spaces.                                             |
| `exclude`             |                                                | Pins or groups to skip, separated by commas or spaces.                                               |
| `tack-dir`            | `.tack`                                        | Directory that holds `pins.toml`, relative to the repository root.                                   |
| `accept`              | `false`                                        | Pass `--accept` to `tack update`, which relocks drifted pins.                                        |
| `tack`                | `nixpkgs#tack`                                 | Nix installable to run when `tack` is not on `PATH`.                                                 |
| `nix-options`         |                                                | Options for the `nix` command that runs tack, separated by spaces.                                   |
| `token`               | `${{ github.token }}`                          | Token that tack uses for the GitHub API, and that the action uses to push and open the pull request. |
| `commit-msg`          | `pins.lock.json: Update`                       | Commit message.                                                                                      |
| `branch`              | `update_tack_pins_lock_action`                 | Branch of the pull request.                                                                          |
| `base`                | checked-out branch                             | Base branch of the pull request.                                                                     |
| `push-to-fork`        |                                                | Fork to push the branch to, as `owner/repo-fork`.                                                    |
| `pr-title`            | `pins.lock.json: Update`                       | Title of the pull request.                                                                           |
| `pr-body`             | see [`action.yml`](action.yml)                 | Body of the pull request. `{{ summary }}` becomes the table of changed pins.                         |
| `pr-labels`           |                                                | Labels, separated by commas or newlines.                                                             |
| `pr-assignees`        |                                                | Usernames to assign, separated by commas or newlines.                                                |
| `pr-reviewers`        |                                                | Usernames to request a review from, separated by commas or newlines.                                 |
| `git-author-name`     | `github-actions[bot]`                          | Commit author name. Ignored when `sign-commits` is `true`.                                           |
| `git-author-email`    | `github-actions[bot]@users.noreply.github.com` | Commit author email. Ignored when `sign-commits` is `true`.                                          |
| `git-committer-name`  | `github-actions[bot]`                          | Committer name. Ignored when `sign-commits` is `true`.                                               |
| `git-committer-email` | `github-actions[bot]@users.noreply.github.com` | Committer email. Ignored when `sign-commits` is `true`.                                              |
| `sign-commits`        | `false`                                        | Sign the commit with GPG.                                                                            |
| `gpg-private-key`     |                                                | GPG private key that signs the commit.                                                               |
| `gpg-fingerprint`     |                                                | Fingerprint of the GPG subkey to use.                                                                |
| `gpg-passphrase`      |                                                | Passphrase of the GPG private key.                                                                   |

`inputs` and `path-to-flake-dir` still work, but they are deprecated. See
[Migrating from `update-flake-lock`](#migrating-from-update-flake-lock).

## Outputs

| Output                   | Description                                                                 |
| ------------------------ | --------------------------------------------------------------------------- |
| `changed`                | `true` if `pins.lock.json` changed, otherwise `false`.                      |
| `summary`                | Markdown table of the changed pins.                                         |
| `tack-dir`               | Tack directory, relative to the repository root.                            |
| `pull-request-number`    | Number of the pull request.                                                 |
| `pull-request-url`       | URL of the pull request.                                                    |
| `pull-request-operation` | What the action did to the pull request: `created`, `updated`, or `closed`. |

## Migrating from `update-flake-lock`

This action accepts the same inputs as `update-flake-lock`, so most workflows
need only a few changes. It updates tack pins, not `flake.lock`. If you still
have flake inputs to update, keep `update-flake-lock` as well.

### 1. Replace the action

```diff
 steps:
   - uses: actions/checkout@v6
   - uses: DeterminateSystems/nix-installer-action@v23
-  - uses: DeterminateSystems/update-flake-lock@main
+  - uses: limwa/update-tack-pins-lock@v1
```

### 2. Rename `inputs` to `pins`

```diff
 with:
-  inputs: nixpkgs home-manager
+  pins: nixpkgs home-manager
```

### 3. Replace `path-to-flake-dir` with `tack-dir`

`tack-dir` is the tack directory itself, not the directory that contains it.

```diff
 with:
-  path-to-flake-dir: nix/
+  tack-dir: nix/.tack
```

The old input names still work, but they are deprecated.

### 4. Update a custom `pr-body`

The action replaces only `{{ summary }}`. It leaves other templates, such as
`{{ env.GIT_COMMIT_MESSAGE }}`, unchanged.

````diff
 pr-body: |
   Automated changes.

-  ```
-  {{ env.GIT_COMMIT_MESSAGE }}
-  ```
+  {{ summary }}
````

### 5. Update values that mention `flake.lock`

The defaults are now `pins.lock.json: Update` for `commit-msg` and `pr-title`,
and `update_tack_pins_lock_action` for `branch`. If you set any of these inputs,
update their values:

```diff
 with:
-  commit-msg: 'flake.lock: Update'
-  pr-title: 'Update flake.lock'
+  commit-msg: 'pins.lock.json: Update'
+  pr-title: 'Update tack pins'
```

### 6. Close the old pull request

This action pushes to a different branch. After the first run, close any open
pull request from the `update_flake_lock_action` branch.

## Contributing

Use the development shell from `flake.nix`, or install Node.js 24 and corepack.
Then run:

```bash
pnpm install
pnpm run all
```

`pnpm run all` formats, lints, type checks, tests, and bundles the action into
`dist/index.js`. Commit the bundle with your change. The
`Check Transpiled JavaScript` workflow fails when `dist/` is out of date.

Maintainers cut releases as described in [RELEASING.md](RELEASING.md).
