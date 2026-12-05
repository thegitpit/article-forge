# Contributing to Article Forge

Thank you for your interest in contributing to Article Forge! Bug reports, documentation improvements, and focused fixes are very welcome.

Please note that this project follows our [Code of Conduct](CODE_OF_CONDUCT.md). For security issues, see [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Ways to contribute

- **Report a bug**: Open a [Bug report](https://github.com/thegitpit/article-forge/issues/new?template=bug_report.md) with your browser/OS version, reproduction steps, and what happened.
- **Suggest a feature or ask a question**: Start a thread in [GitHub Discussions](https://github.com/thegitpit/article-forge/discussions) or open a [Feature request](https://github.com/thegitpit/article-forge/issues/new?template=feature_request.md) before starting large work so we can align on scope.
- **Submit a pull request**: Fork the repository, create a focused branch, run the verification suite, and open a PR against `main`.

## Local development

Article Forge requires **Node.js 24+** and **Corepack** (pnpm 11).

```sh
corepack enable
corepack pnpm install --frozen-lockfile
corepack pnpm build:demo
node dist-demo/serve.mjs
```

Open http://127.0.0.1:4173/ (or pass `--port <number>`).

## Verification

Before opening a pull request, run the verification suite (requires Chromium and a POSIX `unzip` binary):

```sh
corepack pnpm exec playwright install chromium
corepack pnpm verify
```

For quick static-only checks while iterating:

```sh
corepack pnpm verify:preview
```

`corepack pnpm verify` checks:
- Exact file allowlist match against `demo/package-allowlist.json`
- MIT license, `NOTICES.txt`, and Atkinson Hyperlegible Next OFL license synchronization
- Zero banned network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`) and strict host allowlist in the built `app.js`
- End-to-end Chromium walkthrough with zero console/page errors and zero external network requests
- Exported HTML review file, review JSON, checks JSON, and ZIP contents

## Key conventions

- **Offline-first boundary**: Never introduce external network requests, CDNs, remote fonts, or telemetry. The demo must continue passing the strict `connect-src 'none'` CSP and Playwright zero-external-requests check.
- **Keep bundled files in sync**: If you add, rename, or remove shipped files in `build.mjs`, update `demo/package-allowlist.json` to match.
- **Third-party notices**: Whenever runtime dependencies or bundled fonts change, run `corepack pnpm build:demo`, review the generated `dist-demo/NOTICES.txt` (or font OFL license), and update the checked-in file.
- **Sample guides & toolbar asset**: Edit `guides.js` to keep the bundled guides, comparison baseline, picker, routes, and related links aligned. `assets/toolbar.png` was captured from Chromium at a 1440 × 960 viewport; if you recapture it, update its dimensions and byte count in `guides.js` (note that `toolbar.png` is also referenced in `build.mjs`, `app.js`, and `review-bundle.js`).
- **Line endings**: This repository uses LF line endings (enforced via `.gitattributes`) so generated notice byte comparisons stay identical across macOS, Linux, and Windows.

## Releases (maintainers)

Releases are automated by `.github/workflows/release.yml`:
1. Update `version` in `package.json`, add a matching section in `CHANGELOG.md`, and add the entry to `changelogUpdates` in `app.js`.
2. Verify with `corepack pnpm verify`, commit, and merge to `main`.
3. Create and push an annotated tag matching `package.json` (for example, `git tag -a v0.35.0 -m "Article Forge v0.35.0" && git push origin v0.35.0`).
4. GitHub Actions verifies the build, packages `article-forge-demo-*.tar.gz`, verifies `SHA256SUMS` and `git_dirty: false`, and publishes the GitHub Release automatically.
