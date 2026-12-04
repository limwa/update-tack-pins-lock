<div align="center">

# 🔄 Update tack pins lock

**Keep your [tack](https://github.com/manic-systems/tack) pins up to date with
a pull request, on a schedule.**

[![CI](https://github.com/limwa/update-tack-pins-lock/actions/workflows/ci.yml/badge.svg)](https://github.com/limwa/update-tack-pins-lock/actions/workflows/ci.yml)
[![Check dist](https://github.com/limwa/update-tack-pins-lock/actions/workflows/check-dist.yml/badge.svg)](https://github.com/limwa/update-tack-pins-lock/actions/workflows/check-dist.yml)
[![License](https://img.shields.io/github/license/limwa/update-tack-pins-lock)](LICENSE)

</div>

---

## ✨ What it does

1. 📥 Runs `tack update` on your repository.
2. 🔍 Compares `pins.lock.json` before and after, and lists every pin that moved.
3. 📬 Opens (or updates) a pull request with the changes and a table of what
   changed, with compare links for GitHub pins.

If nothing changed, no pull request is opened.

> [!TIP]
> Coming from
> [`update-flake-lock`](https://github.com/DeterminateSystems/update-flake-lock)?
> The inputs work the same way, so most workflows move over with few edits.

## 🚀 Quick start

### 1. Allow Actions to open pull requests

In your repository, go to **Settings → Actions → General** and enable **Allow
GitHub Actions to create and approve pull requests**.

### 2. Add the workflow

Create `.github/workflows/update-tack-pins.yml`:

```yaml
name: Update tack pins

on:
  schedule:
    - cron: '0 6 * * 1' # every Monday at 06:00 UTC
  workflow_dispatch: # lets you run it by hand

permissions:
  contents: write
  pull-requests: write

jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: DeterminateSystems/nix-installer-action@v23
      - uses: limwa/update-tack-pins-lock@main
        with:
          pr-labels: dependencies
```

### 3. Done 🎉

Every Monday you get a pull request like this one when a pin moved:

> **pins.lock.json: Update**
>
> Automated changes by the update-tack-pins-lock action.
>
> | Pin       | Change  | Old       | New       | Compare |
> | --------- | ------- | --------- | --------- | ------- |
> | `nixpkgs` | updated | `1a2b3c4` | `5d6e7f8` | compare |

To try it now, open the **Actions** tab, pick **Update tack pins**, and click
**Run workflow**.

## 📋 Requirements

| What        | Why                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A `.tack/` folder with `pins.toml` | The action updates the pins in it. Use `tack-dir` if yours lives elsewhere. It must be inside the checkout.            |
| Nix         | The action runs `nix run nixpkgs#tack` unless `tack` is already on `PATH`. It does not install Nix for you.                           |
| Node.js 20+ | The action runs on the runner's `node`. GitHub-hosted runners already have it.                                                        |

## 🧩 Common recipes

<details>
<summary><b>Update only some pins</b></summary>

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    pins: nixpkgs home-manager
    exclude: some-slow-pin
```

Pins and groups are separated by commas or spaces.

</details>

<details>
<summary><b>Run CI on the pull request</b></summary>

GitHub does not start other workflows on pull requests opened with the default
`GITHUB_TOKEN`. Pass a personal access token or a GitHub App token instead:

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    token: ${{ secrets.PINS_UPDATE_TOKEN }}
```

Without one, close and reopen the pull request to start CI.

</details>

<details>
<summary><b>Use a tack folder other than <code>.tack</code></b></summary>

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    tack-dir: nix/tack
```

</details>

<details>
<summary><b>Relock pins that drifted</b></summary>

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    accept: true
```

This passes `--accept` to `tack update`.

</details>

<details>
<summary><b>Sign the commit with GPG</b></summary>

```yaml
- uses: limwa/update-tack-pins-lock@main
  with:
    sign-commits: true
    gpg-private-key: ${{ secrets.GPG_PRIVATE_KEY }}
    gpg-passphrase: ${{ secrets.GPG_PASSPHRASE }}
```

The key's identity becomes the commit author and committer.

</details>

<details>
<summary><b>Use the outputs in a later step</b></summary>

```yaml
- uses: limwa/update-tack-pins-lock@main
  id: pins
- if: steps.pins.outputs.changed == 'true'
  run: echo "Opened ${{ steps.pins.outputs.pull-request-url }}"
```

</details>

## ⚙️ Inputs

Every input is optional.

### Updating pins

| Name          | Default               | Description                                                                                 |
| ------------- | --------------------- | ------------------------------------------------------------------------------------------- |
| `tack-dir`    | `.tack`               | Folder with `pins.toml` and `pins.lock.json`, relative to the workspace.                    |
| `pins`        | _all pins_            | Pins or groups to update, separated by commas or spaces.                                    |
| `exclude`     | _none_                | Pins or groups to leave alone, separated by commas or spaces.                               |
| `accept`      | `false`               | Pass `--accept` to `tack update`, which relocks drifted pins.                               |
| `tack`        | `nixpkgs#tack`        | Nix installable to run when `tack` is not on `PATH`.                                        |
| `nix-options` | _none_                | Extra options for the `nix` command that runs tack.                                         |
| `token`       | `${{ github.token }}` | Token tack uses for the GitHub API, and that pushes the branch and opens the pull request. |

### Pull request

| Name           | Default                        | Description                                                         |
| -------------- | ------------------------------ | ------------------------------------------------------------------- |
| `pr-title`     | `pins.lock.json: Update`       | Title of the pull request.                                          |
| `pr-body`      | _short note with the summary_  | Body of the pull request. `{{ summary }}` becomes the changes table. |
| `pr-labels`    | _none_                         | Labels, separated by commas or newlines.                            |
| `pr-assignees` | _none_                         | Assignees, separated by commas or newlines.                         |
| `pr-reviewers` | _none_                         | Reviewers, separated by commas or newlines.                         |
| `commit-msg`   | `pins.lock.json: Update`       | Commit message.                                                     |
| `base`         | _checked-out branch_           | Branch to merge into.                                               |
| `branch`       | `update_tack_pins_lock_action` | Branch that holds the changes.                                      |
| `push-to-fork` | _none_                         | Fork, as `owner/repo-fork`, to push the branch to.                  |

<details>
<summary><b>Commit identity and signing</b></summary>

| Name                  | Default                                        | Description                                                    |
| --------------------- | ---------------------------------------------- | -------------------------------------------------------------- |
| `git-author-name`     | `github-actions[bot]`                          | Commit author name. Ignored when `sign-commits` is `true`.     |
| `git-author-email`    | `github-actions[bot]@users.noreply.github.com` | Commit author email. Ignored when `sign-commits` is `true`.    |
| `git-committer-name`  | `github-actions[bot]`                          | Committer name. Ignored when `sign-commits` is `true`.         |
| `git-committer-email` | `github-actions[bot]@users.noreply.github.com` | Committer email. Ignored when `sign-commits` is `true`.        |
| `sign-commits`        | `false`                                        | Sign the commit with GPG.                                      |
| `gpg-private-key`     | _none_                                         | GPG private key that signs the commit.                         |
| `gpg-fingerprint`     | _none_                                         | Fingerprint of the GPG subkey to use.                          |
| `gpg-passphrase`      | _none_                                         | Passphrase of the GPG private key.                             |

</details>

<details>
<summary><b>Deprecated inputs from <code>update-flake-lock</code></b></summary>

| Name                | Use instead | Behavior                                                       |
| ------------------- | ----------- | -------------------------------------------------------------- |
| `inputs`            | `pins`      | Read only when `pins` is empty.                                |
| `path-to-flake-dir` | `tack-dir`  | When `tack-dir` is empty, the action uses `<this>/.tack`.      |

</details>

## 📤 Outputs

| Name                     | Description                                                          |
| ------------------------ | -------------------------------------------------------------------- |
| `changed`                | `true` when `pins.lock.json` changed, otherwise `false`.             |
| `summary`                | Markdown table of changed pins. Also written to the job summary.     |
| `tack-dir`               | The tack folder, relative to the workspace.                          |
| `pull-request-number`    | Number of the pull request.                                          |
| `pull-request-url`       | URL of the pull request.                                             |
| `pull-request-operation` | `created`, `updated`, or `closed`.                                   |

## ❓ Good to know

- **What gets committed?** Everything under `tack-dir` and nothing else. Besides
  the lock, `tack update` can vendor patches, write `diffs/*.diff`, and rewrite
  `pins.toml` and `default.nix`.
- **What if a pin fails?** Tack saves the pins that worked and exits with an
  error. The step fails and no pull request is opened. Do not set
  `continue-on-error` on it.
- **The pull request step fails with a permissions error.** Check the
  `permissions` block in your workflow and the repository setting from
  [step 1](#1-allow-actions-to-open-pull-requests).

## 🛠️ Contributing

Use the `flake.nix` development shell, or install Node.js 24 and corepack.

```bash
pnpm install
pnpm run all
```

`pnpm run all` formats, lints, type checks, tests, and bundles the action into
`dist/index.js`. Commit the bundle, since the `Check Transpiled JavaScript`
workflow fails when `dist/` is out of date.
