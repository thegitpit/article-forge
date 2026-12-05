# Changelog

All notable changes to Article Forge are documented in this file.

## [0.34.3] - 2026-12-05

### Security
- Updated `@tiptap/*` to `3.35.1` and `prosemirror-view` to `1.44.1` to resolve paste-handling XSS, Markdown attribute ReDoS, and `mergeAttributes` advisories.
- Updated `esbuild` to `0.28.2` and synchronized `NOTICES.txt`.

### Changed
- Added subpath-aware routing and links for the live GitHub Pages demo (`https://thegitpit.github.io/article-forge/`).
- Moved the browser-local notice into a slim, dismissible top bar so it no longer overlaps article text.
- Polished UI labels (`Browser-local`, `Local section`), Preview’s **Edit this section** button styling, and Review comment status text.
- Added automated tag-triggered GitHub Release packaging (`.github/workflows/release.yml`).

## [0.34.2] - 2026-12-05

Initial public open-source release of Article Forge.

### Added
- Browser-local article editor built on Tiptap/ProseMirror with three linked sample guides, a blank draft, and a how-to template.
- Live **Preview** (Desktop and Narrow) and **Review** workflows including **Article Health**, **Asset Health**, and **Revision Compare** with local checkpoints.
- Offline review exports: self-contained HTML review report, review JSON and checks JSON, and ZIP review bundle with images.
- Warm Paper Studio visual theme and locally bundled Atkinson Hyperlegible Next variable font (normal and italic).
- Reproducible portable demo packaging (`corepack pnpm package:demo`) with `SHA256SUMS`, `PROVENANCE.json`, and allowlist validation.
- End-to-end Playwright verification suite (`corepack pnpm verify`) and GitHub Actions CI.

## [0.34.1]

- Added local image alt-text proposals with image details and a prompt for writing article-specific descriptions.
- Included the MIT license with the portable demo.

## [0.34.0]

- Added three linked guides covering local saving, reusable sections, Preview, revision comparison, and review downloads.
