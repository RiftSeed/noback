#!/usr/bin/env bash
# What a CI job of GitHub Actions runs (NB-524): the workflow of `noback init --github` takes the
# package from npm into a folder outside the checkout and calls this file there, one command a step.
#
#   noback.sh reviews      writes the reviews of the pull request to a file (GH_TOKEN, NB_PR)
#   noback.sh list-tests   lists the tests held by name (NB_BASE, NB_LISTINGS)
#   noback.sh check        runs the check (NB_BASE, NB_TIGHT, NB_NO_BASE, NB_LISTINGS, NB_REPORT)
#
# Only `reviews` is given a token, and it runs nothing but gh and jq. Everything the workflow passes
# comes through the environment, never by interpolation into a command.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tool="$here/../bin/noback.mjs"
event="${GITHUB_EVENT_NAME:-}"
folder="${RUNNER_TEMP:?RUNNER_TEMP is not set: this file is for a job of GitHub Actions}/noback-reviews"
approvals="$folder/approvals.json"

stop() {
  echo "::error title=Noback::$1"
  exit 2
}

# The base: the commit of the pull request, of the merge group, or the one before the push.
base_args=()
read_base() {
  if [ "${NB_NO_BASE:-false}" = "true" ]; then
    echo "::notice title=Noback::Checked without a base, as the workflow asks: the tree is judged by its own lock and rules. This is for a promotion between two long-lived branches."
    base_args=(--no-base)
  elif [ "${NB_NO_BASE:-false}" != "false" ]; then
    stop "NB_NO_BASE must be true or false, not \"$NB_NO_BASE\"."
  elif [ "${NB_BASE:-}" = "0000000000000000000000000000000000000000" ]; then
    # The first push of a branch: no commit before it exists to judge from.
    echo "::notice title=Noback::This push created the branch, so no earlier commit can judge it: it is judged by its own tree. A pull request is judged by its base."
    base_args=(--no-base)
  elif [ -n "${NB_BASE:-}" ]; then
    base_args=(--base "$NB_BASE")
  fi
}

# Mode review: the reviews of the pull request, read with the token of the job and left in a file for
# the check, which reads no network. On a push the pull request is the one this commit merged; with
# none, no file is written, and a decision of the push waits for an approval it cannot get.
reviews() {
  rm -rf "$folder"
  mkdir -p "$folder"
  case "$event" in
    pull_request|pull_request_review|push) ;;
    *) return 0 ;;
  esac
  local pr="${NB_PR:-}"
  if [ -z "$pr" ] && [ "$event" = "push" ]; then
    if ! pr=$(gh api "repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA/pulls" --jq '[.[] | select(.merge_commit_sha == env.GITHUB_SHA)][0].number // empty'); then
      stop "The pull requests of this commit could not be read: the job needs the permission pull-requests: read, and the runner needs gh."
    fi
  fi
  if [ -z "$pr" ]; then return 0; fi
  if ! { gh api "repos/$GITHUB_REPOSITORY/pulls/$pr" > "$folder/pull.json" \
    && gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/pulls/$pr/reviews" > "$folder/reviews.json" \
    && gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/pulls/$pr/commits" > "$folder/commits.json" \
    && jq -n --arg repository "$GITHUB_REPOSITORY" --slurpfile pull "$folder/pull.json" \
      --slurpfile reviews "$folder/reviews.json" --slurpfile commits "$folder/commits.json" '
      $pull[0] as $p | {
        schema: "noback.approvals/1",
        repository: $repository,
        pull_request: $p.number,
        head_sha: $p.head.sha,
        merge_commit_sha: (if $p.merged then $p.merge_commit_sha else null end),
        author: $p.user.login,
        commit_logins: ([$commits[0][][] | .author.login, .committer.login] | unique),
        unlinked_commits: [$commits[0][][] | select(.author == null or .committer == null) | .sha],
        reviews: [$reviews[0][][] | {login: (.user.login // "ghost"), type: (.user.type // "User"), state, commit_id, submitted_at}]
      }' > "$folder/written.json" \
    && mv "$folder/written.json" "$approvals"; }; then
    rm -f "$approvals"
    stop "The reviews of pull request $pr could not be read: the job needs the permission pull-requests: read, and the runner needs gh and jq."
  fi
}

list_tests() {
  if [ -z "${NB_LISTINGS:-}" ]; then stop "NB_LISTINGS names the file to write the listings to."; fi
  read_base
  # Without a base only the listings of the change are written.
  if [ "${base_args[0]:-}" = "--no-base" ]; then base_args=(); fi
  node "$tool" list-tests ${base_args[@]+"${base_args[@]}"} --out "$NB_LISTINGS"
}

check() {
  read_base
  local args=(${base_args[@]+"${base_args[@]}"})
  if [ -n "${NB_LISTINGS:-}" ]; then args+=(--listings "$NB_LISTINGS"); fi
  if [ -n "${NB_REPORT:-}" ]; then args+=(--report "$NB_REPORT"); fi
  case "${NB_TIGHT:-false}" in
    true) args+=(--tight) ;;
    false) ;;
    *) stop "NB_TIGHT must be true or false, not \"$NB_TIGHT\"." ;;
  esac
  if [ -f "$approvals" ]; then args+=(--approvals "$approvals"); fi
  if [ -n "$event" ]; then args+=(--event "$event"); fi
  node "$tool" check ${args[@]+"${args[@]}"}
}

case "${1:-}" in
  reviews) reviews ;;
  list-tests) list_tests ;;
  check) check ;;
  *) stop "noback.sh takes reviews, list-tests or check." ;;
esac
