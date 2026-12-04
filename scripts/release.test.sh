#!/usr/bin/env bash
# Runs scripts/release.sh against a throwaway origin and a fake `gh`.
# Needs bash, git and jq.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com
unset GITHUB_SHA

mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >>"$FAKE_DIR/gh.log"
case "$*" in
"api repos/"*"/actions/runs/"*) echo '{"check_suite_id": 99, "workflow_id": 7}' ;;
"api --paginate repos/"*"/actions/workflows/7/runs?head_sha="*) cat "$FAKE_DIR/runs.json" ;;
"api --paginate repos/"*"/commits/"*"/check-runs"*) cat "$FAKE_DIR/checks.json" ;;
"release view "*) [[ -e "$FAKE_DIR/release-$3" ]] ;;
"release create "*) touch "$FAKE_DIR/release-$3" ;;
*) echo "fake gh: unexpected: $*" >&2 && exit 1 ;;
esac
FAKE
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH"

# checks name:status:conclusion:suite...
checks() {
  jq -n '{check_runs: [$ARGS.positional[] | split(":") | {
    name: .[0],
    status: .[1],
    conclusion: (if .[2] == "" then null else .[2] end),
    check_suite: {id: (.[3] | tonumber)}
  }]}' --args "$@" >"$FAKE_DIR/checks.json"
}

# setup TAG@head|older...: origin has commits 1 and 2 on main, plus the given tags
setup() {
  case_dir=$(mktemp -d -p "$tmp")
  export FAKE_DIR=$case_dir/fake
  mkdir "$FAKE_DIR"
  origin=$case_dir/origin.git
  git init -q --bare -b main "$origin"
  git init -q -b main "$case_dir/seed"
  git -C "$case_dir/seed" commit -q --allow-empty -m one
  git -C "$case_dir/seed" commit -q --allow-empty -m two
  local spec
  for spec in "$@"; do
    git -C "$case_dir/seed" tag "${spec%@*}" "$([[ ${spec#*@} == head ]] && echo main || echo main~)"
  done
  git -C "$case_dir/seed" push -q --tags "$origin" main
  git clone -q "$origin" "$case_dir/work"
  head=$(git -C "$case_dir/work" rev-parse HEAD)
  older=$(git -C "$case_dir/work" rev-parse HEAD~)
  checks ci:completed:success:1
  echo '{"workflow_runs": [{"check_suite_id": 99}]}' >"$FAKE_DIR/runs.json"
}

# release BUMP [env...]: runs the script in the clone, output in $out
release() {
  out=$case_dir/out
  (cd "$case_dir/work" &&
    env BUMP="$1" GITHUB_REPOSITORY=o/r GITHUB_RUN_ID=1 "${@:2}" \
      "$root/scripts/release.sh") >"$out" 2>&1
}

tag_sha() { git ls-remote --tags "$origin" "refs/tags/$1" | cut -f1; }
tag_names() { git ls-remote --tags "$origin" | sed 's|.*refs/tags/||' | LC_ALL=C sort | paste -sd' ' -; }
creates() { grep -c '^release create' "$FAKE_DIR/gh.log" || true; }

errors=()
expect() {
  [[ $2 == "$3" ]] || errors+=("$1: got '$2', want '$3'")
}
expect_fail() {
  if release "$@"; then errors+=("script succeeded, want failure"); fi
}

failures=0
run_case() {
  errors=()
  setup "${@:2}" || true
  "$1" || true
  if ((${#errors[@]} == 0)); then
    echo "PASS $1"
  else
    echo "FAIL $1"
    printf '  %s\n' "${errors[@]}"
    sed 's/^/  | /' "${out:-/dev/null}"
    failures=$((failures + 1))
  fi
}

first_release_is_v1_0_0() {
  release major
  expect "v1.0.0" "$(tag_sha v1.0.0)" "$head"
  expect "v1" "$(tag_sha v1)" "$head"
  expect "creates" "$(creates)" 1
  expect "gh args" "$(grep '^release create' "$FAKE_DIR/gh.log")" \
    "release create v1.0.0 --verify-tag --generate-notes --title v1.0.0"
}

patch_moves_floating_tag() {
  release patch
  expect "v1.2.4" "$(tag_sha v1.2.4)" "$head"
  expect "v1" "$(tag_sha v1)" "$head"
  expect "v1.2.3 stays" "$(tag_sha v1.2.3)" "$older"
  expect "creates" "$(creates)" 1
}

minor_bump() {
  release minor
  expect "tags" "$(tag_names)" "v1 v1.2.3 v1.3.0"
}

major_bump() {
  release major
  expect "tags" "$(tag_names)" "v1 v1.2.3 v2 v2.0.0"
}

picks_highest_strict_tag() {
  release patch
  expect "tags" "$(tag_names)" "v1 v1.10.0 v1.10.1 v1.9.0 v11.0.0-rc.1 v9"
}

tagged_head_resumes() {
  release minor
  expect "tags" "$(tag_names)" "v1 v1.2.4"
  expect "v1" "$(tag_sha v1)" "$head"
  expect "creates" "$(creates)" 1
}

existing_release_is_a_noop() {
  touch "$FAKE_DIR/release-v1.2.4"
  release patch
  expect "tags" "$(tag_names)" "v1 v1.2.4"
  expect "creates" "$(creates)" 0
}

failed_check_blocks() {
  checks ci:completed:success:1 codeql:completed:failure:2
  expect_fail major
  expect "tags" "$(tag_names)" ""
  grep -q 'codeql' "$out" || errors+=("output does not name codeql")
}

failure_on_second_page_blocks() {
  checks codeql:completed:cancelled:2
  cp "$FAKE_DIR/checks.json" "$FAKE_DIR/page2.json"
  checks ci:completed:success:1
  cat "$FAKE_DIR/page2.json" >>"$FAKE_DIR/checks.json"
  expect_fail major
  expect "tags" "$(tag_names)" ""
}

running_check_blocks() {
  checks ci:completed:success:1 codeql:in_progress::2
  expect_fail major
  expect "tags" "$(tag_names)" ""
  grep -q 'CI still running' "$out" || errors+=("output does not say CI is running")
}

own_suite_is_ignored() {
  checks release:in_progress::99 ci:completed:success:1 lint:completed:skipped:2 docs:completed:neutral:3
  release major
  expect "v1.0.0" "$(tag_sha v1.0.0)" "$head"
}

earlier_release_runs_are_ignored() {
  echo '{"workflow_runs": [{"check_suite_id": 98}, {"check_suite_id": 99}]}' >"$FAKE_DIR/runs.json"
  checks release:completed:failure:98 release:in_progress::99 ci:completed:success:1
  release major
  expect "v1.0.0" "$(tag_sha v1.0.0)" "$head"
}

only_own_suite_blocks() {
  checks release:in_progress::99
  expect_fail major
  expect "tags" "$(tag_names)" ""
}

no_checks_block() {
  checks
  expect_fail major
  expect "tags" "$(tag_names)" ""
  grep -q 'no checks' "$out" || errors+=("output does not say there are no checks")
}

invalid_bump_fails() {
  expect_fail huge
  expect_fail ""
  expect "tags" "$(tag_names)" ""
}

run_case first_release_is_v1_0_0
run_case patch_moves_floating_tag v1.2.3@older v1@older
run_case minor_bump v1.2.3@older v1@older
run_case major_bump v1.2.3@older v1@older
run_case picks_highest_strict_tag v1.9.0@older v1.10.0@older v9@head v11.0.0-rc.1@head
run_case tagged_head_resumes v1.2.4@head v1@head
run_case existing_release_is_a_noop v1.2.4@head v1@head
run_case failed_check_blocks
run_case failure_on_second_page_blocks
run_case running_check_blocks
run_case own_suite_is_ignored
run_case earlier_release_runs_are_ignored
run_case only_own_suite_blocks
run_case no_checks_block
run_case invalid_bump_fails

((failures == 0)) || {
  echo "$failures case(s) failed"
  exit 1
}
echo "all cases passed"
