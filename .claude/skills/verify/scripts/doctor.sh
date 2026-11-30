#!/usr/bin/env bash
# Read-only: is the bundle worth driving? Checks node, dist freshness, and tack/nix reachability.
set -uo pipefail
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel); ok=1
node --version >/dev/null 2>&1 && echo "node: $(node --version)" || { echo "FAIL node not on PATH (run inside 'direnv exec $repo')"; ok=0; }
[ -f "$repo/dist/index.js" ] || { echo "FAIL dist/index.js missing: run pnpm package"; ok=0; }
newer=$(find "$repo/src" "$repo/package.json" "$repo/pnpm-lock.yaml" -newer "$repo/dist/index.js" 2>/dev/null | head -5)
[ -z "$newer" ] && echo "dist: newer than src" || { echo "STALE dist older than: $newer (run pnpm package)"; ok=0; }
command -v nix >/dev/null && echo "nix: $(command -v nix) (real mode available)" || echo "nix: absent (fake mode only)"
command -v tack >/dev/null && echo "WARN tack on PATH ($(command -v tack)); real mode will use it instead of nixpkgs#tack"
[ $ok = 1 ] && echo DOCTOR OK || { echo DOCTOR FAIL; exit 1; }
