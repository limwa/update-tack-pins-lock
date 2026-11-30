#!/usr/bin/env bash
# Make a fresh workspace for one action run and print its path.
# Usage: new-workspace.sh fake [lock-after.json]   fixture lock, fake tack on PATH
#        new-workspace.sh real                     empty `tack init` project, real tack via nix
#        new-workspace.sh empty                    no .tack at all
set -euo pipefail
mode=${1:?mode: fake|real|empty}
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
runs=${VERIFY_RUNS:-$repo/.verify-runs}
ws=$runs/$(date +%Y%m%d-%H%M%S)-$mode-$$
mkdir -p "$ws/project" "$ws/bin"
: > "$ws/github-output"; : > "$ws/step-summary"
case $mode in
  fake)
    mkdir -p "$ws/project/.tack"
    printf '[inputs]\n' > "$ws/project/.tack/pins.toml"
    cp "$repo/tests/fixtures/pins.lock.json" "$ws/project/.tack/pins.lock.json"
    cp "$(dirname "$0")/fake-tack.sh" "$ws/bin/tack"
    if [ -n "${2:-}" ]; then cp "$2" "$ws/lock-after.json"; fi
    ;;
  real)
    TACK_DIR="$ws/project/.tack" nix --extra-experimental-features 'nix-command flakes' \
      run nixpkgs#tack -- init >/dev/null 2>&1
    ;;
  empty) ;;
  *) echo "unknown mode $mode" >&2; exit 2 ;;
esac
echo "$ws"
