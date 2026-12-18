# AGENTS.md

## Repository Overview

TabPool is a zero-dependency Chrome Manifest V3 extension:

- `extension/` — unpacked extension source (`manifest.json`, `common.js`, `worker.js`, `options.html`, `options.js`, `icons/`).
- `test.cjs` — Node 20+ mocked Chrome API unit test suite (`node test.cjs`).
- `README.md`, `PRIVACY.md`, `STORE.md` — user documentation, privacy policy, and Chrome Web Store listing notes.
- `.github/workflows/release.yml` — CI testing, extension ZIP validation, and tag-triggered GitHub Release packaging.

## Development & Verification Rules

- Keep line 1 of `extension/worker.js` strictly as `importScripts('common.js');` (`test.cjs` strips the first semicolon-delimited statement when evaluating the worker).
- Keep the extension zero-dependency with no build step.
- Before committing, run:
  - `node test.cjs` (must print `PASS`)
  - `node --check` on modified JS files (`extension/common.js`, `extension/options.js`, `extension/worker.js`)
  - `node -e 'JSON.parse(require("fs").readFileSync("extension/manifest.json","utf8"))'`
- Keep `README.md`, `PRIVACY.md`, and `STORE.md` aligned whenever user-facing behavior, permissions, or stored settings change.

## Proactive Git Workflow

After completing and verifying any requested code or documentation change, proactively complete the Git workflow without waiting for the user to ask:

1. Run verification checks and inspect `git status` / `git diff` so only intended changes are staged.
2. Create clean, logical commits with descriptive English commit messages (concise imperative title plus optional bullet body matching repository history).
3. Push directly to `origin main` (unless the user explicitly requests a feature branch or PR).
4. Report the commit hash(es), push result, and CI workflow status.

### Releases

- Whenever a change modifies files under `extension/` (code, UI, icons, or manifest), proactively cut and publish a new release without waiting to be asked:
  - Bump `extension/manifest.json` `version` using SemVer: `minor` bump (`X.(Y+1).0`) for new features or user-facing behavior changes; `patch` bump (`X.Y.(Z+1)`) for bug fixes or small tweaks.
  - Commit the feature/fix changes (either including the version bump or followed by a `Release TabPool X.Y.Z` commit), push `origin main`, then create and push tag `vX.Y.Z`.
  - Monitor `.github/workflows/release.yml` on tag `vX.Y.Z` (which verifies tag/manifest parity, runs `node test.cjs`, builds `TabPool-vX.Y.Z.zip`, and publishes the GitHub Release) and confirm the Release and `TabPool-vX.Y.Z.zip` asset are published.
- For non-extension changes (e.g., docs-only, tests-only, CI-only, or `AGENTS.md` updates that do not touch `extension/`), commit and push to `origin main` without bumping `version` or pushing a new tag.

### Safety

- Never force-push `main`, amend already-pushed commits, or commit secrets or temporary files.
