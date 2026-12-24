#!/usr/bin/env bash
# Builds the public mirror of this repository: a fresh clone of one branch with docs/ and probes/ removed from
# its entire history (git filter-repo), checked, and with --push sent to the remote named `public` as main.
# Sirius runs it by hand; nothing calls it automatically. Runs in Git Bash on Windows and on Linux.
#
#   bash scripts/publish-public.sh [--ref <branch>] [--push]
#
#   --ref <branch>  the source branch to mirror (default: main)
#   --push          push the filtered branch to the `public` remote's URL as main (default: dry run, no push)
#
# git filter-repo rewrites the same input commits into the same output commits, so a later run produces the
# public main of the last run plus the new commits, and the push fast-forwards it.
# It never touches the source repository: it reads it through a --no-local clone into a temp dir and
# rewrites only that clone. The clone is kept and its path printed; delete it when done.
#
# Needs git-filter-repo: python -m pip install --user git-filter-repo
set -euo pipefail

REF=main
PUSH=0
while [ $# -gt 0 ]; do
  case "$1" in
    --ref)
      [ $# -ge 2 ] || { echo "publish-public: --ref needs a branch name" >&2; exit 2; }
      REF="$2"
      shift 2
      ;;
    --push)
      PUSH=1
      shift
      ;;
    -h | --help)
      sed -n '2,16p' "$0"
      exit 0
      ;;
    *)
      echo "publish-public: unknown option: $1 (use --ref <branch> and --push)" >&2
      exit 2
      ;;
  esac
done

SRC="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
git -C "$SRC" rev-parse --verify --quiet "refs/heads/$REF" >/dev/null || {
  echo "publish-public: no local branch '$REF' in $SRC" >&2
  exit 1
}

# With --push, find the target before doing any work.
PUBLIC_URL=""
if [ "$PUSH" -eq 1 ]; then
  PUBLIC_URL="$(git -C "$SRC" remote get-url public 2>/dev/null)" || {
    echo "publish-public: the source repository has no remote named 'public'." >&2
    echo "  Add it first: git -C \"$SRC\" remote add public <URL of the public repository>" >&2
    exit 1
  }
fi

# git-filter-repo from pip: the pip Scripts folder is often not on PATH on Windows, so try the module first.
FILTER_REPO=()
if python -m git_filter_repo --version >/dev/null 2>&1; then
  FILTER_REPO=(python -m git_filter_repo)
elif py -m git_filter_repo --version >/dev/null 2>&1; then
  FILTER_REPO=(py -m git_filter_repo)
elif git filter-repo --version >/dev/null 2>&1; then
  FILTER_REPO=(git filter-repo)
else
  echo "publish-public: git-filter-repo not found (tried python -m, py -m and git filter-repo)." >&2
  echo "  Install it: python -m pip install --user git-filter-repo" >&2
  exit 1
fi

TMP="$(mktemp -d)"
CLONE="$TMP/mirror"
echo "publish-public: cloning $REF from $SRC"
git clone --quiet --no-local --no-tags --single-branch --branch "$REF" "$SRC" "$CLONE"

echo "publish-public: removing docs/ and probes/ from all history (${FILTER_REPO[*]})"
cd "$CLONE"
"${FILTER_REPO[@]}" --path docs --path probes --invert-paths --force

COUNT="$(git -C "$CLONE" rev-list --count "refs/heads/$REF")"
LEFT="$(git -C "$CLONE" log --all --name-only --format= | grep -E '^(docs|probes)/' || true)"
if [ -n "$LEFT" ]; then
  echo "publish-public: FAILED: the filtered history still has paths under docs/ or probes/:" >&2
  echo "$LEFT" | sort -u | head -20 >&2
  echo "  clone kept at: $CLONE" >&2
  exit 1
fi
echo "publish-public: path check passed (no docs/ or probes/ path in any commit)"
echo "publish-public: $COUNT commits on $REF"

if [ "$PUSH" -eq 1 ]; then
  echo "publish-public: pushing $REF to public as main"
  git -C "$CLONE" push "$PUBLIC_URL" "refs/heads/$REF:refs/heads/main"
  echo "publish-public: pushed. Clone kept at: $CLONE"
else
  echo "publish-public: dry run, nothing pushed."
  echo "  clone:   $CLONE"
  echo "  commits: $COUNT"
  echo "  push:    git -C \"$CLONE\" push \"\$(git -C \"$SRC\" remote get-url public)\" refs/heads/$REF:refs/heads/main"
  echo "  (or rerun with --push)"
fi
