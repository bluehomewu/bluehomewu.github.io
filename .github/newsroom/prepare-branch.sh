#!/usr/bin/env bash
# Start with the trusted site checkout, never with code from the PR.
set -euo pipefail
branch=${1:?missing press branch}
[[ "$branch" =~ ^press/[0-9a-f]{8,32}$ ]]
bot='41898282+github-actions[bot]@users.noreply.github.com'
git config user.name 'github-actions[bot]'
git config user.email "$bot"
git switch -q -c "$branch"

remote=$(git ls-remote --heads origin "refs/heads/$branch")
[[ -n "$remote" ]] || exit 0

# Only a reprocess needs history. Keep prior bot commits as a second parent,
# but regenerate the post and images from the current site and the new email.
depth=()
if [[ $(git rev-parse --is-shallow-repository) == true ]]; then
  depth+=(--unshallow)
fi
git fetch -q --no-tags --filter=blob:none "${depth[@]}" origin "refs/heads/$branch"
authors=$(git log --format='%ae%n%ce' HEAD..FETCH_HEAD | sort -u)
if [[ "$authors" != "$bot" ]]; then
  echo 'Existing press branch contains manual changes or has already been merged. Review it before reprocessing.' >&2
  exit 1
fi
git merge -q --no-ff --no-commit -s ours FETCH_HEAD
