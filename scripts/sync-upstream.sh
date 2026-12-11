#!/usr/bin/env bash
# Merge releases with their ancestry intact so future updates keep a shared base.
set -euo pipefail

: "${GITHUB_REPOSITORY:?Set GITHUB_REPOSITORY to the fork owner/repository}"
base=main
branch=automation/upstream-sync
upstream=xingkongliang/skills-manager

if [ -n "$(git status --porcelain)" ]; then
  echo 'The working tree must be clean before syncing.' >&2
  exit 1
fi

tag=$(gh api "repos/$upstream/releases/latest" --jq '.tag_name')
if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Unexpected stable release tag: $tag" >&2
  exit 1
fi

git fetch --no-tags origin "$base"
git fetch --no-tags "https://github.com/$upstream.git" \
  "refs/tags/$tag:refs/upstream-release/$tag"
release="refs/upstream-release/$tag"

if git merge-base --is-ancestor "$release" "origin/$base"; then
  echo "$tag is already included in $base."
  exit 0
fi

if git ls-remote --exit-code --heads origin "$branch" > /dev/null; then
  git fetch --no-tags origin "$branch"
  git switch --create "$branch" --track "origin/$branch"
else
  git switch --create "$branch" "origin/$base"
fi

merge() {
  if ! git merge --no-ff --no-edit "$1"; then
    conflicts=$(git diff --name-only --diff-filter=U)
    git merge --abort
    echo "Merge stopped. Resolve these files manually before retrying:" >&2
    echo "$conflicts" >&2
    if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
      {
        printf '## Upstream sync needs conflict resolution\n\n'
        printf 'Release: `%s`. No branch was pushed and main was not changed.\n\n' "$tag"
        printf '```text\n%s\n```\n' "$conflicts"
      } >> "$GITHUB_STEP_SUMMARY"
    fi
    exit 1
  fi
}

merge "origin/$base"
merge "$release"
pr=$(gh pr list --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" \
  --state open --json number --jq '.[0].number // empty')
if [ -n "$pr" ] && [ "$(gh pr view "$pr" --repo "$GITHUB_REPOSITORY" --json isDraft --jq '.isDraft')" = false ]; then
  gh pr ready "$pr" --repo "$GITHUB_REPOSITORY" --undo
fi
git push origin "HEAD:refs/heads/$branch"

if [ -z "$pr" ]; then
  body=$(mktemp)
  trap 'rm -f "$body"' EXIT
  cat > "$body" <<EOF
Merge upstream release $tag from https://github.com/$upstream, preserving the fork's Russian locale and Git history.

The Upstream Sync workflow checks lint, translations, frontend tests, the production build, and Rust tests on macOS, Windows, and Linux. It marks this draft ready only after all checks pass. Check the workflow run before merging.

Use a merge commit for this PR. Squashing or rebasing drops upstream ancestry and makes later merges harder.
EOF
  gh pr create --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" \
    --draft --title "chore: merge upstream release $tag" --body-file "$body"
  pr=$(gh pr list --repo "$GITHUB_REPOSITORY" --base "$base" --head "$branch" \
    --state open --json number --jq '.[0].number // empty')
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'branch=%s\nsha=%s\npr=%s\n' "$branch" "$(git rev-parse HEAD)" "$pr" >> "$GITHUB_OUTPUT"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf 'Prepared release `%s`: https://github.com/%s/pull/%s\n' \
    "$tag" "$GITHUB_REPOSITORY" "$pr" >> "$GITHUB_STEP_SUMMARY"
fi
