# Tack launcher

The action uses `tack` from PATH if present. Otherwise it runs
`nix --extra-experimental-features 'nix-command flakes' run <tack input> -- update ...`.

## Sub-features

- tack on PATH is used directly.
- tack not on PATH but nix is: `nix run`, with the `tack` input as the
  installable (default `nixpkgs#tack`).
- Neither: TackNotFound error (see failures.md).

## How to get to it (user POV)

Either install tack in an earlier step, or install nix and optionally set
`tack: github:owner/tack`.

## Driving it with run-action.sh

```sh
ws=$(direnv exec . .claude/skills/verify/scripts/new-workspace.sh real)
direnv exec . .claude/skills/verify/scripts/run-action.sh "$ws" tack=nixpkgs#tack
grep -E "fetching|unchanged|^::error" "$ws/stdout.log"; cat "$ws/exit-code"
```

Proof: exit 0. `stdout.log` shows nix's `fetching path input` and tack's own
output, which shows nix ran it, since `bin/` is empty.

## Gotchas

- Needs network and about 10 s per run. A tack on your real PATH shadows nix:
  doctor warns about it.
