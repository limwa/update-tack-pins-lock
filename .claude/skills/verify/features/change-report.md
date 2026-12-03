# Change report

After `tack update`, the action compares pins.lock.json before and after. It
sets `changed`, `summary` (a markdown table) and `tack-dir`, and writes the
summary to the job summary.

## Sub-features

- Updated pin: row `| \`name\` | updated | \`old7\` | \`new7\` | [compare](...)
  |`, with a compare link for github pins.
- Added, removed, and `content changed` (same rev, other fields differ) rows.
  Rows sort by name.
- Declared-only change: `changed=true` and summary
  `No pins changed. Only the declared inputs in pins.lock.json changed.`
- No change: `changed=false` and summary `No pins changed.`
- `tack-dir` output is relative to the workspace.

## How to get to it (user POV)

Add the action to a workflow step and read `steps.<id>.outputs.*` or the job
summary page.

## Driving it with run-action.sh

Updated pin (fake):

```sh
f=tests/fixtures/pins.lock.json
sed 's/60b6a60f2503f93d131b74c2f7f8600dc6ffbb28/1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/' $f > /tmp/after.json   # use your scratch dir
ws=$(direnv exec . .claude/skills/verify/scripts/new-workspace.sh fake /tmp/after.json)
direnv exec . .claude/skills/verify/scripts/run-action.sh "$ws" tack-dir=.tack
cat "$ws/outputs.txt"; cat "$ws/step-summary"
```

Proof: `changed` is `true`. The summary has the agenix `updated` row with
`60b6a60` → `1111111` and the compare URL. `step-summary` contains the same
table.

No change: `new-workspace.sh fake` with no lock-after file. Expect
`changed=false`.

Declared-only change (real tack, network): `new-workspace.sh real`, then
`TACK_DIR=$ws/project/.tack nix --extra-experimental-features 'nix-command flakes' run nixpkgs#tack -- add agenix "github:ryantm/agenix?rev=<current sha>"`,
then edit `$ws/project/.tack/pins.toml` so `url = "github:ryantm/agenix"`, then
`run-action.sh "$ws"`. Expect the declared-only summary and `changed=true`.
`stdout.log` shows `agenix: unchanged`.

## Gotchas

- The fixture's agenix rev is `60b6a60…`, which is also upstream HEAD as of
  2026-11-27. In real mode, a pin added at the newest rev and then unpinned
  reports declared-only, not `updated`. To get a real `updated` row, add the pin
  at an older sha.
- `changed` compares raw bytes. Reformatting the lock without a semantic change
  still reports `changed=true` with the declared-only summary.
