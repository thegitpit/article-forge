![Article Forge — Write and review help articles in your browser](docs/social-preview.png)

[![CI](https://github.com/thegitpit/article-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/thegitpit/article-forge/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-live%20on%20GitHub%20Pages-b84315)](https://thegitpit.github.io/article-forge/)
[![Release](https://img.shields.io/github/v/release/thegitpit/article-forge?color=2b6a4b)](https://github.com/thegitpit/article-forge/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-1c1917)](LICENSE)

# Article Forge

**Chris Iacofano** · [minimus.digital](https://minimus.digital/)

Article Forge is a browser-local editor for writing and reviewing help articles. Open a sample guide, make a change, preview it, and export a review bundle you can share. Drafts save in your browser.

**[Try the live demo →](https://thegitpit.github.io/article-forge/)** *(runs entirely in your browser; nothing is uploaded)*

- **Browser-local & offline-first**: Zero backend, zero accounts, zero external network requests (`connect-src 'none'`).
- **Built-in Article Health**: Catches missing alt text, broken internal/anchor links, heading structure issues, and stale previews before you share.
- **Revision Compare & checkpoints**: Inspect text, structure, and image changes against an earlier baseline or save your own local checkpoint.
- **Self-contained review exports**: Share an offline HTML review report, JSON checks, or a ZIP bundle with images.

## Try the portable demo

1. Download the `article-forge-demo-*.tar.gz` archive from **Releases** on GitHub and extract it.
2. Use Node.js 24 to start the demo from a terminal in the extracted folder.

   ```sh
   node serve.mjs
   ```

3. Open [Article Forge](http://127.0.0.1:4173/) and keep the terminal running. Pass `--port <number>` (for example, `node serve.mjs --port 8080`) if port `4173` is already in use.

The portable demo runs offline with Node.js 24. The walkthrough is tested in Chromium. You can also [build the demo from source](#build-from-source).

## Try it with a sample draft

The editor opens **Create and save your first draft**. Change the opening paragraph, wait for **Saved in this browser**, and reload to see it persist. Open **Preview** to read the draft. In **Review**, try **Revision compare** against the earlier sample and download a review file.

![Article Forge Writer workspace with Revision compare open](docs/revision-compare.png)

**Choose an article** opens a blank draft, a how-to template, and two more guides.

- **Use reusable sections and Preview** walks through adding a warning and checking the layout.
- **Check Article Health and export a review bundle** explains findings, checkpoints, and downloads.

Follow guide links in Preview. In Write, clicking a link edits it. Drafts are saved per browser profile, address, and port. **Reset current draft** discards the selected draft's edits and checkpoint, so copy any text you want to keep before resetting or clearing browser data.

The HTML review report summarizes changes. The ZIP also includes draft data as JSON and available images.

## Build from source

Use Node.js 24 and Corepack. Run these commands from the source folder.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm build:demo
node dist-demo/serve.mjs
```

Open [Article Forge](http://127.0.0.1:4173/). Installing dependencies can require internet access.

### Checks and packaging

The full browser test uses Chromium and a POSIX `unzip` command (available by default on macOS and most Linux distributions).

```sh
corepack pnpm exec playwright install chromium
corepack pnpm verify
corepack pnpm verify:preview
```

The preview check verifies the static package. The full check also follows every guide link, inspects review downloads, and checks that the walkthrough makes zero external requests. Set `DEMO_ROOT` to a path to the extracted demo when running `node --test verify.test.mjs` to check that copy.

From a clean Git commit, run `corepack pnpm package:demo` to create the archive, provenance, and checksums in `.artifacts/demo-package/`. Extract the archive in that directory and verify the checksums (`shasum -a 256 -c SHA256SUMS` on macOS, or `sha256sum -c SHA256SUMS` on Linux).

## Project structure

- `index.html`, `styles.css`, `brand-tokens.css`, `app.js` — Editor shell, Warm Paper Studio styles, and application state/UI wiring.
- `writer-engine.js` — Tiptap/ProseMirror rich-text editor setup and document conversion.
- `guides.js` — Bundled sample guides, related-link catalog, asset metadata, and baseline revision example.
- `article-health.js`, `asset-health.js`, `article-health-link-authority.js` — Local quality checks for headings, links, images, and preview freshness.
- `revision-compare.js`, `article-package.js`, `review-bundle.js`, `image-handoff.js` — Diffing, JSON packaging, self-contained HTML review reports, and ZIP exports.
- `section-editor/` — Reusable section pattern definitions and validation.
- `build.mjs`, `demo/`, `scripts/package-demo.mjs`, `verify.test.mjs` — Offline bundling, local demo server, allowlist checks, archive packaging, and end-to-end Playwright verification.

## Contributing

Bug reports and small fixes are welcome. For a bug, open a GitHub issue with your browser and version, the steps you took, and what happened. For a small fix, open a pull request and include the result of `corepack pnpm verify`. Open an issue before starting a larger feature so we can discuss the scope. See [CHANGELOG.md](CHANGELOG.md) for release notes and [SECURITY.md](SECURITY.md) for reporting security issues.

Edit `guides.js` to update the guides, comparison example, picker, routes, and related links together. The toolbar image was captured from this edition in Chromium at a 1440 × 960 viewport. Update its dimensions and byte count if you recapture it. Keep the file list in `build.mjs` and [the package allowlist](demo/package-allowlist.json) in sync.

## License and branding

The Article Forge code is available under the [MIT License](LICENSE). The bundled dependencies and Atkinson Hyperlegible Next font keep their respective terms. See [third-party notices](NOTICES.txt) and the [Atkinson Hyperlegible Next font license](assets/atkinson-hyperlegible-next-OFL.txt). Review the notices when dependencies change.

You may redistribute the Article Forge name, logo, and wordmark as bundled with an unmodified copy of the portable demo. Use your own branding when you distribute a modified version or present a fork as a separate project.
