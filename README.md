# Article Forge

**Chris Iacofano** · [minimus.digital](https://minimus.digital/)

Article Forge is a browser-local editor for writing and reviewing help articles. Open a sample guide, make a change, preview it, and export a review bundle you can share. Drafts save in your browser.

## Try the portable demo

1. Download the `article-forge-demo-*.tar.gz` archive from **Releases** on GitHub and extract it.
2. Use Node.js 24 to start the demo from a terminal in the extracted folder.

   ```sh
   node serve.mjs
   ```

3. Open [Article Forge](http://127.0.0.1:4173/) and keep the terminal running.

The portable demo runs offline with Node.js 24. The walkthrough is tested in Chromium. You can also [build the demo from source](#build-from-source).

## Try it with a sample draft

The editor opens **Create and save your first draft**. Change the opening paragraph, wait for **Saved in this browser**, and reload to see it persist. Open **Preview** to read the draft. In **Review**, try **Revision compare** against the earlier sample and download a review file.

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

The browser test uses Chromium and the system `unzip` command.

```sh
corepack pnpm exec playwright install chromium
corepack pnpm verify
corepack pnpm verify:preview
```

The preview check verifies the static package. The full check also follows every guide link, inspects review downloads, and checks that the walkthrough makes zero external requests. Set `DEMO_ROOT` to a path to the extracted demo when running `node --test verify.test.mjs` to check that copy.

From a clean Git commit, run `corepack pnpm package:demo` to create the archive, provenance, and checksums in `.artifacts/demo-package/`. Extract the archive in that directory and run `shasum -a 256 -c SHA256SUMS`.

## Contributing

Bug reports and small fixes are welcome. For a bug, open a GitHub issue with your browser and version, the steps you took, and what happened. For a small fix, open a pull request and include the result of `corepack pnpm verify`. Open an issue before starting a larger feature so we can discuss the scope.

Edit `guides.js` to update the guides, comparison example, picker, routes, and related links together. The toolbar image was captured from this edition in Chromium at a 1440 × 960 viewport. Update its dimensions and byte count if you recapture it. Keep the file list in `build.mjs` and [the package allowlist](demo/package-allowlist.json) in sync.

## License and branding

The Article Forge code is available under the [MIT License](LICENSE). The bundled dependencies and Mulish font keep their respective terms. See [third-party notices](NOTICES.txt) and the [Mulish font license](assets/mulish-OFL.txt). Review the notices when dependencies change.

You may redistribute the Article Forge name, logo, and wordmark as bundled with an unmodified copy of the portable demo. Use your own branding when you distribute a modified version or present a fork as a separate project.
