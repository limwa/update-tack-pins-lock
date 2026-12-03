# Inputs to tack

The action turns its inputs into the `tack update` command line and the
`TACK_DIR` env.

## Sub-features

- `pins`: comma or whitespace list, passed through as positional args.
- `exclude`: each name becomes `--exclude=<name>`.
- `accept: true` adds `--accept`. Empty means false. A non-boolean is an input
  error.
- `tack-dir`: resolved against `GITHUB_WORKSPACE` and exported as `TACK_DIR`.
- `token=ghs_x` reaches tack as `GITHUB_TOKEN`: `tack-token-seen` is `ghs_x`.
- `pr-body` with `{{ summary }}` comes back as the `pr-body` output with the
  summary filled in.

## How to get to it (user POV)

Set `with:` keys on the step.

## Driving it with run-action.sh

```sh
ws=$(direnv exec . .claude/skills/verify/scripts/new-workspace.sh fake)
direnv exec . .claude/skills/verify/scripts/run-action.sh "$ws" tack-dir=.tack "pins=agenix, nixpkgs" "exclude=home-manager" accept=true
cat "$ws/tack-argv"; cat "$ws/tack-dir-seen"
```

Proof: `tack-argv` lines are `update`, `--accept`, `--exclude=home-manager`,
`agenix`, `nixpkgs`. `tack-dir-seen` is `$ws/project/.tack`.

Custom dir: `mv "$ws/project/.tack" "$ws/project/pins"`, then run with
`tack-dir=pins`. Expect the `tack-dir` output to be `pins`.

## Gotchas

- `accept=yes` fails with the `@actions/core` boolean error and exit 1 before
  tack runs. See failures.md.
