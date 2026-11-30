#!/usr/bin/env bash
# Run the bundled action (dist/index.js) the way the GitHub runner does.
# Usage: run-action.sh <workspace> [NAME=value ...]
#   NAME is an action input (tack-dir, pins, exclude, accept, tack, token, nix-options, pr-body) or any env var.
# Writes into <workspace>: stdout.log, exit-code, outputs.txt (parsed outputs), step-summary.
set -uo pipefail
ws=${1:?workspace}; shift
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
env_args=(
  "PATH=$ws/bin:$PATH"
  "GITHUB_WORKSPACE=$ws/project"
  "GITHUB_OUTPUT=$ws/github-output"
  "GITHUB_STEP_SUMMARY=$ws/step-summary"
)
for kv in "$@"; do
  name=${kv%%=*}; value=${kv#*=}
  case $name in
    tack-dir|pins|exclude|accept|tack|token|nix-options|pr-body) env_args+=("INPUT_$(echo "$name" | tr a-z A-Z)=$value") ;;
    *) env_args+=("$kv") ;;
  esac
done
cd "$ws/project"
env "${env_args[@]}" node "$repo/dist/index.js" > "$ws/stdout.log" 2>&1
echo $? > "$ws/exit-code"
# GITHUB_OUTPUT uses name<<delimiter blocks; flatten to "name: value" for reading.
awk '/<<ghadelimiter_/{split($0,a,"<<"); n=a[1]; d=a[2]; v=""; next}
     d!="" && $0==d {print "== " n " ==\n" v; d=""; next}
     d!="" {v = v (v==""?"":"\n") $0}' "$ws/github-output" > "$ws/outputs.txt"
echo "exit=$(cat "$ws/exit-code")  evidence: $ws"
