#!/usr/bin/env bash
# Bump package version, splice merged-PR notes into CHANGELOG, print VERSION/TAG.
# Env: INPUT_VERSION (optional X.Y.Z). DRY_RUN=1 or --dry-run skips writes.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

DRY=0
if [[ "${1:-}" == "--dry-run" || "${DRY_RUN:-}" == "1" ]]; then
  DRY=1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "error: node is required" >&2
  exit 1
fi

# CHANGELOG-only: fail leftover Unreleased prose before tag resolution or npm version.
# Dry-run uses the same check so it fails identically without writes.
node scripts/release-notes.mjs --validate-unreleased

if ! command -v npm >/dev/null 2>&1; then
  echo "error: npm is required" >&2
  exit 1
fi

CURRENT="$(node -p "require('./package.json').version")"
if [[ ! "$CURRENT" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "error: package.json version must be MAJOR.MINOR.PATCH, got: ${CURRENT}" >&2
  exit 1
fi

RAW="${INPUT_VERSION:-}"
RAW="${RAW#v}"
if [[ -n "$RAW" ]]; then
  VERSION="$RAW"
else
  VERSION="$(node scripts/release-notes.mjs --bumped-version | tr -d '[:space:]')"
  VERSION="${VERSION#v}"
fi

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "error: version must be MAJOR.MINOR.PATCH, got: ${VERSION}" >&2
  exit 1
fi

node - "$CURRENT" "$VERSION" <<'JS'
const [cur, neu] = process.argv.slice(2);
function parse(v) {
  const parts = v.split(".");
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) {
    console.error(`error: not strict semver: ${v}`);
    process.exit(1);
  }
  return parts.map(Number);
}
const [a, b, c] = parse(cur);
const [d, e, f] = parse(neu);
const less =
  d < a || (d === a && e < b) || (d === a && e === b && f <= c);
if (less) {
  console.error(`error: computed version ${neu} is not greater than current ${cur}`);
  process.exit(1);
}
JS

TAG="v${VERSION}"
REMOTE="${GITHUB_REPOSITORY:+https://github.com/${GITHUB_REPOSITORY}.git}"
REMOTE="${REMOTE:-origin}"
set +e
git ls-remote --exit-code --tags "$REMOTE" "refs/tags/${TAG}" >/dev/null 2>&1
ls_status=$?
set -e
if [[ "$ls_status" -eq 0 ]]; then
  echo "error: tag ${TAG} already exists on ${REMOTE}" >&2
  exit 1
elif [[ "$ls_status" -ne 2 ]]; then
  echo "error: git ls-remote failed for ${TAG} (exit ${ls_status})" >&2
  exit 1
fi

SECTION="$(mktemp)"
trap 'rm -f "$SECTION"' EXIT
node scripts/release-notes.mjs --section "$VERSION" >"$SECTION"

PREV="$(git describe --tags --abbrev=0 --match 'v*.*.*' 2>/dev/null || true)"
HAS_PR_BULLETS=0
if grep -q '^- ' "$SECTION"; then
  HAS_PR_BULLETS=1
fi
HAS_UNRELEASED=0
if grep -q '^## Unreleased' CHANGELOG.md; then
  # leftover Unreleased with at least one bullet (-, *, or +)
  if awk '/^## Unreleased/{p=1;next} /^## /{p=0} p && /^[-*+] /{found=1} END{exit found?0:1}' CHANGELOG.md; then
    HAS_UNRELEASED=1
  fi
fi

if [[ "$DRY" -eq 1 ]]; then
  printf 'version=%s\ntag=%s\nbranch=chore/release-v%s\n' "$VERSION" "$TAG" "$VERSION"
  if [[ "$HAS_PR_BULLETS" -eq 0 && "$HAS_UNRELEASED" -eq 0 ]]; then
    echo "no unreleased PRs since ${PREV:-last tag}; next would be ${VERSION}" >&2
  elif [[ "$HAS_PR_BULLETS" -eq 0 ]]; then
    echo "no merged PRs since ${PREV:-last tag}; leftover ## Unreleased would be used" >&2
  fi
  echo "--- changelog ---"
  cat "$SECTION"
  exit 0
fi

if [[ "$HAS_PR_BULLETS" -eq 0 && "$HAS_UNRELEASED" -eq 0 ]]; then
  echo "error: no unreleased PRs since ${PREV:-last tag} and no leftover Unreleased bullets" >&2
  exit 1
fi

npm version --no-git-tag-version "$VERSION"

node scripts/release-notes.mjs --apply "$VERSION"

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  {
    printf 'version=%s\n' "$VERSION"
    printf 'tag=%s\n' "$TAG"
    printf 'branch=%s\n' "chore/release-v${VERSION}"
  } >>"$GITHUB_OUTPUT"
fi
printf 'version=%s\ntag=%s\nbranch=chore/release-v%s\n' "$VERSION" "$TAG" "$VERSION"
