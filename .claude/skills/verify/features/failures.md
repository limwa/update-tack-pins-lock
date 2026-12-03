# Failure reporting

Every failure becomes one `::error::<message>` line and exit code 1. Defects
(unexpected throws) print `Cause.pretty`.

## Sub-features

- No pins.toml: `No pins.toml found in <dir>. Set the tack-dir input ...`
- tack exits non-zero: `tack update failed with exit code N.`
- Neither tack nor nix: `Neither tack nor nix is on PATH. ...`
- Malformed lock: `pins.lock.json is not valid JSON: ...` or
  `pin "<name>" in pins.lock.json is malformed: ...`
- Bad `accept` value: the `@actions/core` boolean message.

## How to get to it (user POV)

The step goes red, and the error shows as an annotation.

## Driving it with run-action.sh

```sh
S=.claude/skills/verify/scripts
ws=$(direnv exec . $S/new-workspace.sh empty);  direnv exec . $S/run-action.sh "$ws"
ws=$(direnv exec . $S/new-workspace.sh fake);   direnv exec . $S/run-action.sh "$ws" FAKE_TACK_EXIT=3
ws=$(direnv exec . $S/new-workspace.sh fake);   echo '{"a": 1}' > "$ws/project/.tack/pins.lock.json"; direnv exec . $S/run-action.sh "$ws"
ws=$(direnv exec . $S/new-workspace.sh fake);   direnv exec . $S/run-action.sh "$ws" accept=yes
grep '^::error' "$ws/stdout.log"; cat "$ws/exit-code"
```

Proof: `exit-code` is `1`, `stdout.log` has exactly the expected `::error::`
line, and `outputs.txt` is empty.

For no tack and no nix: `rm "$ws/bin/tack"`, then pass a PATH that has node but
not nix (see Gotchas).

## Gotchas

- `run-action.sh` runs `env PATH=... node`, so node is resolved from the _new_
  PATH. For the no-nix case, add node's dir to the PATH you pass:
  `PATH=$ws/bin:$(dirname "$(direnv exec . which node)"):/usr/bin:/bin`.
