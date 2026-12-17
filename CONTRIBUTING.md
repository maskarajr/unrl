# Contributing

## Setup

```bash
npm ci
npm test
npm run build
```

`npm run test:live` hits public RPCs (flaky). Do not add secrets to git. Lab under `test/` is local-only (gitignored).

## Branches

**Maintainers** push to `main`. That is the production branch. Releases are tagged on `main` after a prepare PR (see **Release** below).

**Everyone else:** work on a **feature branch**, then open a PR **into `main`**. Do not push to `main`.

```bash
git checkout -b feat/your-change
# commit
git push -u origin HEAD
gh pr create --base main
```

## Test a PR without merging

CI already runs on the PR. Locally:

```bash
gh pr checkout 12
npm ci
npm test
npm run lab   # optional
```

Switch back with `git checkout main`.

## PR rules

- Keep the SDK thin: TLD routing, not profiles/avatars/L2 pickers
- Offline tests in `src/**/*.test.ts` for behavior changes
- Add a `CHANGELOG.md` entry under **Unreleased** when the PR changes shipped behavior (optional; Prepare release also groups merged PR titles)
- Do not commit `.env`, `dist/`, or `test/`

## Release

Merging a version bump does **not** publish. Publish runs on an annotated tag.

1. On `main`, run **Actions → Prepare release** (`workflow_dispatch`). Leave `version` empty to bump from Conventional Commit types of PRs merged since the last `v*` tag (`!` / `BREAKING` → major, but `0.x` stays minor; `feat` → minor; else patch), or pass `X.Y.Z`. That job bumps `package.json` / `package-lock.json`, writes a dated `## X.Y.Z — YYYY-MM-DD` CHANGELOG section (Added / Fixed / Changed / Deprecated), opens or updates `chore/release-vX.Y.Z`, and dispatches CI on that branch.
2. Review and merge the release PR into `main`.
3. On the merge commit, push `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`. `publish.yml` runs on `v*.*.*` tags (npm provenance, GitHub Packages, GitHub Release). Re-runs are idempotent if that version already exists.

Release rules:

- `publish.yml` only publishes a `v*.*.*` tag whose commit is already on `main`.
- Prepare release auto-closes superseded same-repo `chore/release-v*` PRs whose version is **strictly less** than the new one (fork PRs are never closed).
- Leftover `## Unreleased` entries must be bullets (`-`, `*`, or `+`) under `###` headings. Indented wraps and nested bullets are kept; non-bullet prose fails before `package.json` is mutated (including `--dry-run`).

Do not push tags from a branch other than `main`. Do not bump the version on a feature PR.
