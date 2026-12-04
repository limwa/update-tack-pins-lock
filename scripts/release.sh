#!/usr/bin/env bash
# Tags and releases a commit. See RELEASING.md.
#
# Env: BUMP (major|minor|patch), GITHUB_REPOSITORY, SHA (default HEAD),
# GITHUB_RUN_ID (optional, excludes this workflow's runs from the CI gate).
set -euo pipefail

die() {
  echo "::error::$*" >&2
  exit 1
}

case "${BUMP:-}" in
major | minor | patch) ;;
*) die "BUMP must be major, minor or patch, got '${BUMP:-}'" ;;
esac
repo=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}
SHA=$(git rev-parse --verify "${SHA:-${GITHUB_SHA:-HEAD}}^{commit}")

version_tags() {
  git tag --list --sort=-v:refname "$@" | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' || true
}

# Earlier release runs on this commit leave failed check runs behind, so the
# gate skips every run of this workflow, not only the current one.
release_suites='[]'
if [[ -n "${GITHUB_RUN_ID:-}" ]]; then
  run=$(gh api "repos/$repo/actions/runs/$GITHUB_RUN_ID")
  release_suites=$(gh api --paginate \
    "repos/$repo/actions/workflows/$(jq .workflow_id <<<"$run")/runs?head_sha=$SHA&per_page=100" |
    jq -s --argjson own "$(jq .check_suite_id <<<"$run")" '[$own, .[].workflow_runs[].check_suite_id]')
fi

checks=$(gh api --paginate "repos/$repo/commits/$SHA/check-runs?per_page=100" |
  jq -s --argjson skip "$release_suites" '[.[].check_runs[] | select(.check_suite.id | IN($skip[]) | not)]')
names() { jq -r "[.[] | select($1) | .name] | join(\", \")" <<<"$checks"; }

[[ $(jq length <<<"$checks") -gt 0 ]] || die "no checks on $SHA yet, wait for CI"
pending=$(names '.status != "completed"')
[[ -z $pending ]] || die "CI still running on $SHA: $pending"
failed=$(names '.conclusion | IN("success", "skipped", "neutral") | not')
[[ -z $failed ]] || die "CI failed on $SHA: $failed"

VERSION=$(version_tags --points-at "$SHA" | head -n 1)
if [[ -z $VERSION ]]; then
  latest=$(version_tags | head -n 1)
  IFS=. read -r major minor patch <<<"${latest:-v0.0.0}"
  major=${major#v}
  case $BUMP in
  major) VERSION="v$((major + 1)).0.0" ;;
  minor) VERSION="v$major.$((minor + 1)).0" ;;
  patch) VERSION="v$major.$minor.$((patch + 1))" ;;
  esac
fi
MAJOR=${VERSION%%.*}

git push --atomic origin "$SHA:refs/tags/$VERSION" "+$SHA:refs/tags/$MAJOR"

if gh release view "$VERSION" >/dev/null 2>&1; then
  echo "Release $VERSION already exists"
else
  gh release create "$VERSION" --verify-tag --generate-notes --title "$VERSION"
fi

echo "Released $VERSION, $MAJOR now points at ${SHA:0:7}"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  echo "Released \`$VERSION\`. \`$MAJOR\` now points at \`${SHA:0:7}\`." >>"$GITHUB_STEP_SUMMARY"
fi
