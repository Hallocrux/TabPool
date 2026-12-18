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

- Do **not** bump `extension/manifest.json` `version` or push a `vX.Y.Z` tag unless releasing a new version or explicitly asked.
- When releasing: bump `extension/manifest.json` `version` to `X.Y.Z`, commit `Release TabPool X.Y.Z`, push `main`, then create and push tag `vX.Y.Z` (`.github/workflows/release.yml` verifies tag/manifest parity, runs `node test.cjs`, builds `TabPool-vX.Y.Z.zip`, and creates/updates the GitHub Release).

### Safety

- Never force-push `main`, amend already-pushed commits, or commit secrets or temporary files.
