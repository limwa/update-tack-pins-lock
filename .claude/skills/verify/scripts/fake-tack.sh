#!/bin/sh
# Stand-in for tack. Records argv and TACK_DIR in the workspace, then copies
# $WS/lock-after.json over the lock if it exists. FAKE_TACK_EXIT=N fails instead.
ws=$(dirname "$(dirname "$0")")
printf '%s\n' "$@" > "$ws/tack-argv"
printf '%s' "$TACK_DIR" > "$ws/tack-dir-seen"
printf "%s" "$GITHUB_TOKEN" > "$ws/tack-token-seen"
if [ -n "$FAKE_TACK_EXIT" ]; then echo "tack: boom" >&2; exit "$FAKE_TACK_EXIT"; fi
if [ -f "$ws/lock-after.json" ]; then cp "$ws/lock-after.json" "$TACK_DIR/pins.lock.json"; fi
