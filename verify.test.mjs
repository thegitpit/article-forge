import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { chromium, expect } from "@playwright/test";
import { guides, related, catalog } from "./guides.js";
import { compileRelatedLinkFinder } from "./related-link-finder.js";
import { compileArticlePackage } from "./article-package.js";
import { compileArticleHealth, ARTICLE_FORGE_ARTICLE_HEALTH_VERSION, EDITORIAL_HEALTH_CHECK_IDS } from "./article-health.js";
import {
  ARTICLE_FORGE_REVIEW_BUNDLE_VERSION,
  compileLocalReviewData,
  compileReviewBundle,
  renderReviewBundle,
  sectionKindsFromContent,
} from "./review-bundle.js";
import { ARTICLE_FORGE_REVISION_COMPARE_VERSION } from "./revision-compare.js";
import { createDraftSummary, DRAFT_SUMMARY_VERSION, isDraftSummary } from "./draft-summary.js";
import {
  articleMarkdownFilename,
  compileArticleMarkdown,
  parseImportedDraftJSON,
} from "./draft-portability.js";
import { validateDemoAllowlist } from "./scripts/package-demo.mjs";

const root = resolve(process.env.DEMO_ROOT || "dist-demo");
const { createDemoServer, safePackagePath } = await import(
  pathToFileURL(root + "/serve.mjs")
);
const output = resolve(".artifacts/walkthrough");
test("Static package, routes, notices and exact allowlist", async () => {
  const list = JSON.parse(await readFile("demo/package-allowlist.json"));
  await validateDemoAllowlist(root, list);
  await assert.rejects(
    validateDemoAllowlist(root, { ...list, files: list.files.slice(1) }),
  );
  assert.equal(safePackagePath("/%2e%2e/private"), null);
  const projectLicense = await readFile("LICENSE", "utf8");
  assert.match(projectLicense, /^MIT License\n/);
  assert.equal(await readFile(root + "/LICENSE", "utf8"), projectLicense);
  assert.match(await readFile(root + "/NOTICES.txt", "utf8"), /Tiptap GmbH/);
  assert.match(
    await readFile(root + "/assets/atkinson-hyperlegible-next-OFL.txt", "utf8"),
    /OPEN FONT LICENSE/i,
  );
  const code = await readFile(root + "/app.js", "utf8");
  assert.doesNotMatch(code, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/);
  const hosts = [
    ...new Set(
      [...code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]),
    ),
  ].sort();
  assert.deepEqual(hosts, [
    "developer.mozilla.org",
    "prosemirror.net",
    "w3c.github.io",
    "writer.invalid",
  ]);
  const report = compileRelatedLinkFinder({
    bridge: related,
    currentArticle: related.articles[0],
    document: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Preview sections review bundle" }],
        },
      ],
    },
    now: new Date().toISOString(),
  });
  assert.deepEqual(
    report.suggestions.map((s) => s.href).sort(),
    guides
      .slice(1)
      .map((g) => g.path)
      .sort(),
  );
  const png = await readFile(root + "/" + catalog.assets[0].src);
  assert.deepEqual(
    [png.length, png.readUInt32BE(16), png.readUInt32BE(20)],
    [
      catalog.assets[0].bytes,
      catalog.assets[0].width,
      catalog.assets[0].height,
    ],
  );
});

test("Local review data keeps protected source payloads in the browser", () => {
  const managed = {
    type: "managedBlock",
    attrs: {
      managedId: "demo",
      title: "Protected demo",
      description: "Example block",
      rawSource: "internal-source-bytes",
      originalRawSource: "original-internal-source-bytes",
      sourceComponent: "internal-component",
    },
  };
  const articlePackage = compileArticlePackage({
    title: "Review",
    editorJSON: { type: "doc", content: [managed] },
  });
  const review = compileLocalReviewData(articlePackage);
  assert.deepEqual(review.document.value.content[0].attrs, {
    managedId: "demo",
    title: "Protected demo",
    description: "Example block",
  });
  assert.doesNotMatch(JSON.stringify(review), /internal-source-bytes|internal-component|rawSource/i);
  assert.deepEqual(articlePackage.document.value.content[0], managed);
  assert.ok(review.checks.source_blocks_preserved.length);
});

test("Markdown export and JSON draft import are safe and round-trip cleanly", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Read " },
          { type: "text", text: "safe", marks: [{ type: "bold" }, { type: "link", attrs: { href: "/review" } }] },
          { type: "text", text: " and " },
          { type: "text", text: "unsafe", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
        ],
      },
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Steps" }] },
      {
        type: "orderedList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "First step" }] }] },
        ],
      },
      {
        type: "patternBlock",
        attrs: { patternType: "warning", message: "Copy your text first." },
      },
      {
        type: "assetBlock",
        attrs: { assetId: "toolbar", alt: "Toolbar screenshot", src: "blob:http://127.0.0.1/temp" },
      },
      {
        type: "managedBlock",
        attrs: { managedId: "m1", title: "Protected block", rawSource: "secret-raw-bytes" },
      },
      {
        type: "paragraph",
        attrs: { templateGuidance: true },
        content: [{ type: "text", text: "Unreplaced guidance" }],
      },
    ],
  };
  const markdown = compileArticleMarkdown({
    title: "Portability Guide",
    document: doc,
    assets: catalog.assets,
  });
  assert.match(markdown, /^# Portability Guide\n\n/);
  assert.match(markdown, /\[(\*\*safe\*\*)\]\(\/review\)/);
  assert.doesNotMatch(markdown, /javascript:/i);
  assert.match(markdown, /## Steps\n\n1\. First step/);
  assert.match(markdown, /> \*\*Warning:\*\* Copy your text first\./);
  assert.match(markdown, /!\[Toolbar screenshot\]\(toolbar\.png\)/);
  assert.match(markdown, /<!-- Protected block: Protected block -->/);
  assert.doesNotMatch(markdown, /secret-raw-bytes|Unreplaced guidance/);
  assert.equal(articleMarkdownFilename("Portability Guide"), "article-forge-portability-guide.md");

  const exported = compileLocalReviewData(compileArticlePackage({
    documentId: "existing",
    title: "Portability Guide",
    editorJSON: doc,
  }));
  const imported = parseImportedDraftJSON(JSON.stringify(exported));
  assert.equal(imported.ok, true);
  assert.equal(imported.title, "Portability Guide");
  assert.equal(imported.documentId, "existing");
  assert.doesNotMatch(JSON.stringify(imported.document), /blob:/);

  const polluted = parseImportedDraftJSON('{"type":"doc","__proto__":{"polluted":true},"content":[{"type":"paragraph","content":[{"type":"text","text":"ok"}]}]}');
  assert.equal(polluted.ok, true);
  assert.equal(Object.hasOwn(polluted.document, "__proto__"), false);
  assert.equal(parseImportedDraftJSON("{bad").ok, false);
  assert.equal(parseImportedDraftJSON('{"hello":"world"}').ok, false);
});

test("Fresh browser walkthrough and exported files", async (t) => {
  await mkdir(output, { recursive: true });
  const server = createDemoServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 960 },
  });
  const errors = [],
    external = [],
    requests = [];
  ctx.on("page", (page) => {
    page.on("pageerror", (e) => errors.push(e.stack));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("websocket", (s) => external.push(s.url()));
  });
  ctx.on("request", (req) => requests.push(req.url()));
  ctx.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === origin ||
      ["data:", "blob:", "file:"].includes(url.protocol)
    )
      return route.continue();
    external.push(url.href);
    return route.abort();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  const click = (s) => p.locator(s).click(),
    action = (a) => click('[data-action="' + a + '"]:visible');
  const surface = (a) => click('[data-surface="' + a + '"]');
  const editor = p.locator("[data-writer-editor] .ProseMirror"),
    drawer = p.locator("[data-drawer]");
  const save = () =>
    expect(p.locator("[data-save-state]").first()).toHaveText(
      "Saved in this browser",
    );
  const download = async (selector, name) => {
    const [d] = await Promise.all([
      p.waitForEvent("download"),
      click(selector),
    ]);
    const path = output + "/" + name;
    await d.saveAs(path);
    return path;
  };
  const res = await p.goto(origin + "/?mode=production");
  assert.match(res.headers()["content-security-policy"], /connect-src 'none'/);
  await expect(p.locator("[data-writer-title]")).toHaveText(guides[0].title);
  await surface("review");
  await action("revision-compare");
  await expect(drawer).toContainText("1 change since the earlier guide");
  await action("close-drawer");
  const marker = "Local walkthrough edit";
  await editor.locator(":scope > p").first().click();
  await p.keyboard.press("Home");
  await p.keyboard.insertText(marker + " ");
  await save();
  await p.reload();
  await expect(editor).toContainText(marker);
  await surface("preview");
  await expect(p.locator("[data-article-canvas]")).toContainText(marker);
  await surface("review");
  await action("issues");
  await p.getByRole("button", { name: "Check again" }).click();
  await expect(drawer).toContainText("0 blockers");
  await action("back-to-review");
  await action("revision-compare");
  await expect(drawer).toContainText("Start typing in Writer");
  await expect(drawer).toContainText(marker);
  await action("back-to-review");
  const html = await download("[data-review-bundle-download]", "review.html");
  const mdPath = await download("[data-markdown-download]", "draft.md");
  const mdText = await readFile(mdPath, "utf8");
  assert.ok(mdText.startsWith(`# ${guides[0].title}\n\n`));
  assert.ok(mdText.includes(marker));
  assert.doesNotMatch(mdText, /storyblok|governed approval|write eligibility/i);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await click("[data-markdown-copy]");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toBe(mdText);
  const review = await ctx.newPage();
  await review.goto(pathToFileURL(html).href);
  for (const term of [
    marker,
    "What changed",
    "Article Health",
    "Start typing in Writer",
  ])
    await expect(review.locator("body")).toContainText(new RegExp(term, "i"));
  assert.equal(await review.locator("script").count(), 0);
  const formerWorkflow = /storyblok|governed approval|write eligibility/i;
  assert.doesNotMatch(await review.locator("body").innerText(), formerWorkflow);
  const zip = async (name) => {
    await click(".review-dialog__technical summary");
    await action("export-package");
    await expect(drawer).toContainText("Export review files");
    await click("[data-package-evidence] > summary");
    await p.getByText("Inspect review JSON", { exact: true }).click();
    await p.getByText("Inspect checks JSON", { exact: true }).click();
    const inspectedJSON = await drawer.locator("[data-package-json]").textContent();
    const inspectedChecks = await drawer.locator("[data-receipt-json]").textContent();
    assert.doesNotMatch(await drawer.innerText(), formerWorkflow);
    if (name === "starter") {
      const reviewData = await download("[data-package-download]", "review-data.json");
      const checks = await download("[data-local-receipt-download]", "review-checks.json");
      assert.equal(await readFile(reviewData, "utf8"), inspectedJSON);
      assert.equal(await readFile(checks, "utf8"), inspectedChecks);
    }
    const path = await download("[data-image-handoff-download]", name + ".zip");
    const unzip = (...args) => execFileSync("unzip", args);
    unzip("-t", path);
    const entries = unzip("-Z1", path).toString().trim().split("\n");
    const get = (f) => unzip("-p", path, f);
    const manifest = JSON.parse(get("manifest.json"));
    assert.ok(manifest.source.bridge_sha256.match(/^[a-f0-9]{64}$/));
    const reviewData = get(entries.find((file) => file.endsWith("-review-data-v1.json"))).toString();
    assert.equal(reviewData, inspectedJSON);
    assert.doesNotMatch(reviewData, formerWorkflow);
    const article = JSON.parse(reviewData);
    assert.equal(article.schema_version, "article-forge-local-review.v1");
    assert.deepEqual(article.checks, JSON.parse(inspectedChecks));
    assert.equal(article.document.format, "tiptap-json");
    assert.ok(article.content_fingerprint.value);
    const readable = get(entries.find((f) => f.endsWith(".html"))).toString();
    assert.doesNotMatch(readable, formerWorkflow);
    if (name === "starter") {
      assert.ok(readable.includes(marker));
      assert.ok(JSON.stringify(article.document.value).includes(marker));
    } else {
      assert.ok(JSON.stringify(article.document.value).includes("Keep a review copy."));
      const png = await readFile(root + "/assets/toolbar.png");
      assert.deepEqual(get("images/toolbar.png"), png);
      assert.ok(readable.includes(png.toString("base64")));
    }
    console.log(name, entries);
  };
  await zip("starter");
  await p.goto(origin);
  await surface("review");
  await action("revision-compare");
  await click("[data-revision-checkpoint]");
  await expect(drawer).toContainText("No changes since the checkpoint");
  await action("close-drawer");
  await action("rename-title");
  await p.locator("[data-writer-title]").fill("My practice draft");
  await p.keyboard.press("Enter");
  await save();
  await p.reload();
  await expect(p.locator("[data-writer-title]")).toHaveText(
    "My practice draft",
  );
  await p.goto(origin);
  await action("articles");
  p.once("dialog", (d) => d.accept());
  await action("reset");
  await p.reload();
  await expect(editor).toContainText(guides[0].lead);
  await expect(editor).not.toContainText(marker);
  await action("articles");
  await p.locator("[data-import-draft-input]").setInputFiles(output + "/review-data.json");
  await save();
  await p.reload();
  await expect(editor).toContainText(marker);
  await action("articles");
  p.once("dialog", (d) => d.accept());
  await action("reset");
  await p.reload();
  await expect(editor).not.toContainText(marker);
  await action("articles");
  await p.getByRole("button", { name: guides[1].title }).click();
  await expect(p.locator("[data-writer-title]")).toHaveText(guides[1].title);
  await action("find-related-links");
  await expect(drawer.locator('a[href="/review"]')).toHaveCount(1);
  await action("close-drawer");
  await action("insert-image");
  await expect(drawer).toContainText("Writer Toolbar");
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await click('[data-asset-inspect="toolbar"]');
  await click("[data-asset-alt-proposal]");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toBe([
      "Image alt proposal for human review",
      "Asset ID: toolbar",
      "Filename: toolbar.png",
      "Source alt: The Writer toolbar includes Image, Section and Links.",
      "Proposed alt: [describe this image in its article context]",
    ].join("\n"));
  await p.getByRole("button", { name: "Back to gallery" }).click();
  await action("close-drawer");
  await editor.locator(":scope > p").first().click();
  await action("insert-pattern");
  await click('[data-pattern-choice="warning"]');
  await editor
    .locator('[data-pattern-inline-field="message"]')
    .fill("Keep a review copy.");
  await save();
  await p.reload();
  await expect(editor).toContainText("Keep a review copy.");
  await surface("preview");
  await click('[data-preview="narrow"]');
  await expect(p.locator("[data-article-canvas]")).toContainText(
    "Keep a review copy.",
  );
  await surface("review");
  await zip("sections");
  for (const guide of guides) {
    await p.goto(origin + guide.path + "?surface=preview");
    await expect(p.locator("[data-article-title]")).toHaveText(guide.title);
    const links = p.locator("[data-article-canvas] a");
    await expect(links).toHaveCount(2);
    for (const other of guides.filter((g) => g !== guide)) {
      const [tab] = await Promise.all([
        p.waitForEvent("popup"),
        links.filter({ hasText: other.title }).click(),
      ]);
      await expect(tab.locator("[data-writer-title]")).toHaveText(other.title);
      await tab.close();
    }
  }
  for (const [choice, path] of [
    ["create-from-scratch", "blank"],
    ["create-from-template", "template"],
  ]) {
    await action("articles");
    if (choice === "create-from-template") await click('[data-document-id="new"]');
    else await action(choice);
    await expect(p).toHaveURL(origin + "/?draft=" + path);
    await editor.locator(":scope > p").first().click();
    await p.keyboard.insertText(marker);
    await save();
    await p.reload();
    await expect(editor).toContainText(marker);
  }
  assert.deepEqual(
    requests.filter(
      (url) => /^https?:/.test(url) && new URL(url).origin !== origin,
    ),
    [],
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    requests.length,
    "requests, zero external requests or browser errors",
  );
});

const paragraph = (text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
const heading = (text) => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const healthFor = (content, previewState = { state: "current" }) => compileArticleHealth({
  articlePackage: compileArticlePackage({
    documentId: "scratch",
    title: "A titled draft for the reader",
    editorJSON: { type: "doc", content },
  }),
  previewState,
  draftState: {
    review_status: "draft",
    has_unsaved_changes: false,
    storage_available: true,
    prototype_version: "test",
  },
});
const coverageRow = (html, id) => {
  const match = html.match(new RegExp(`<tr><th scope="row">${id}<br>[\\s\\S]*?</tr>`));
  assert.ok(match, id);
  return match[0];
};

test("Review file badges, section kinds, and article goal summaries", async () => {
  assert.equal(ARTICLE_FORGE_ARTICLE_HEALTH_VERSION, "article-forge-article-health.v3");
  assert.equal(ARTICLE_FORGE_REVIEW_BUNDLE_VERSION, "article-forge-review-bundle.v1");
  assert.equal(ARTICLE_FORGE_REVISION_COMPARE_VERSION, "article-forge-revision-compare.v1");
  assert.equal(DRAFT_SUMMARY_VERSION, "article-forge-draft-summary.v1");

  const met = healthFor([paragraph("Open the screen and choose the option that finishes the task.")]);
  assert.equal(met.summary.review_readiness.gate, "clear");
  assert.equal(met.summary.blocker, 0);
  assert.equal(met.eligible_check_ids.includes("answer-first"), true);
  assert.equal(met.coverage.find((check) => check.check_id === "answer-first").verdict, "pass");
  assert.equal(met.eligible_check_ids.includes("key-takeaways"), false);
  assert.equal(met.coverage.find((check) => check.check_id === "key-takeaways").verdict, "pass");
  assert.equal(met.coverage.find((check) => check.check_id === "title_missing").verdict, "pass");
  assert.equal(EDITORIAL_HEALTH_CHECK_IDS.includes("title_missing"), false);
  const metFile = renderReviewBundle(compileReviewBundle({ title: "Met", articleHealth: met }));
  assert.match(coverageRow(metFile, "answer-first"), /class="badge pass">pass</);
  assert.doesNotMatch(coverageRow(metFile, "answer-first"), /Needs a person/);
  assert.match(coverageRow(metFile, "key-takeaways"), /Needs a person/);
  assert.equal(compileReviewBundle({ articleHealth: met }).article_health.coverage
    .find((check) => check.check_id === "key-takeaways").verdict, "pass");
  assert.match(coverageRow(metFile, "image_alt_missing"), /Needs a person/);
  assert.match(coverageRow(metFile, "title_missing"), /class="badge pass">pass</);

  const suggested = healthFor([
    heading("How do I start?"),
    paragraph("Open the screen and choose the option that finishes the task."),
  ]);
  const answer = suggested.findings.find((finding) => finding.check_id === "answer-first");
  assert.equal(answer.severity, "suggestion");
  assert.equal(suggested.summary.review_readiness.gate, "clear");
  assert.equal(suggested.coverage.find((check) => check.check_id === "answer-first").verdict, "fail");
  const suggestedFile = renderReviewBundle(compileReviewBundle({ title: "Suggestion", articleHealth: suggested }));
  assert.match(coverageRow(suggestedFile, "answer-first"), /class="badge fail">fail</);
  assert.doesNotMatch(coverageRow(suggestedFile, "answer-first"), /Needs a person/);

  const unknown = healthFor([paragraph("Open the screen and choose the option that finishes the task.")], { state: "missing" });
  assert.equal(unknown.coverage.find((check) => check.check_id === "preview_stale").verdict, "unknown");
  const unknownFile = renderReviewBundle(compileReviewBundle({ title: "Unknown", articleHealth: unknown }));
  assert.match(coverageRow(unknownFile, "preview_stale"), /class="badge unknown">unknown</);
  assert.doesNotMatch(coverageRow(unknownFile, "preview_stale"), /Needs a person/);

  assert.deepEqual(sectionKindsFromContent([
    paragraph("Ordinary"),
    heading("A heading"),
    { type: "assetBlock", attrs: { alt: "Shot" } },
    { type: "patternBlock", attrs: { patternType: "warning", message: "Stay put" } },
    { type: "patternBlock", attrs: { patternType: "note", message: "Also a warning" } },
    { type: "orderedList", attrs: { sourceGroup: "fix-steps" }, content: [] },
    { type: "bulletList", attrs: { sourceGroup: "detail-points" }, content: [] },
    { type: "orderedList", content: [] },
    { type: "bulletList", content: [] },
  ]), ["Warning", "Warning", "Steps", "Bullets"]);
  const unchangedWarning = renderReviewBundle(compileReviewBundle({
    title: "Section kinds",
    sectionKinds: ["Warning"],
    articlePackage: compileArticlePackage({
      title: "Section kinds",
      editorJSON: {
        type: "doc",
        content: [{ type: "patternBlock", attrs: { patternType: "warning", message: "Stay put" } }],
      },
    }),
    comparison: {
      status: "changed",
      baseline: { label: "Checkpoint", source_kind: "checkpoint", source_drift: false, availability: "available" },
      summary: { added: 0, changed: 1, moved: 0, removed: 0, total: 1, protected_touched: 0 },
      position_shifts: { count: 0, groups: [] },
      categories: [{ id: "prose", label: "Prose and lists", count: 1 }],
      changes: [{
        category: "prose", kind: "changed", unit: "paragraph", label: "Paragraph",
        baseline_position: 0, current_position: 0, protected: false, position_only: false,
        excerpt: { baseline: "Old sentence", current: "New sentence" }, detail: [],
      }],
    },
  }));
  const comparison = unchangedWarning.slice(unchangedWarning.indexOf('id="comparison"'), unchangedWarning.indexOf('id="section-kinds"'));
  const kinds = unchangedWarning.slice(unchangedWarning.indexOf('id="section-kinds"'), unchangedWarning.indexOf('id="images"'));
  assert.match(comparison, /New sentence/);
  assert.doesNotMatch(comparison, /Warning/);
  assert.match(kinds, /<li>Warning<\/li>/);
  assert.doesNotMatch(unchangedWarning, /<script/i);
  assert.match(unchangedWarning, /article-forge-review-bundle\.v1/);
  assert.match(unchangedWarning, /article-forge-article-health\.v3/);
  const ignoredDocument = renderReviewBundle(compileReviewBundle({
    title: "No kinds",
    sectionKinds: [],
    articlePackage: compileArticlePackage({
      title: "No kinds",
      editorJSON: { type: "doc", content: [{ type: "patternBlock", attrs: { patternType: "warning", message: "Stay put" } }] },
    }),
  }));
  assert.match(ignoredDocument, /There are no section patterns\./);

  const savedAt = "2026-12-05T18:00:00.000Z";
  const oldHowTo = {
    schema_version: DRAFT_SUMMARY_VERSION,
    saved_at: savedAt,
    title: "Untitled how-to article",
    start_kind: "template",
    article_health: { blockers: 0, warnings: 0, coverage: "complete" },
    preview_state: "never_built",
    review_state: "draft",
    section_instances: [],
  };
  assert.equal(isDraftSummary(oldHowTo), true);
  assert.equal(isDraftSummary({ ...oldHowTo, document_id: "new" }), true);
  assert.equal(isDraftSummary({ ...oldHowTo, document_id: "fix-a-problem" }), true);
  assert.equal(isDraftSummary({ ...oldHowTo, document_id: "existing" }), false);
  const goalSummary = createDraftSummary({
    savedAt, title: "Fix a problem", startKind: "template", documentId: "fix-a-problem",
    previewState: "never_built", reviewState: "draft", document: { type: "doc", content: [] },
  });
  assert.equal(goalSummary?.document_id, "fix-a-problem");
  assert.equal(goalSummary?.start_kind, "template");
  assert.equal(createDraftSummary({
    savedAt, title: "Fix a problem", startKind: "template", documentId: "existing",
    previewState: "never_built", reviewState: "draft", document: { type: "doc", content: [] },
  }), null);
  assert.match(guides[0].sections[0][1], /Use template for a how-to outline/);
  const picker = await readFile("index.html", "utf8");
  assert.match(picker, /How-to article/);
  assert.match(picker, /Use template/);
  assert.match(picker, /Blank article/);
  for (const goal of ["Fix a problem", "Explain an idea", "Lay out the details", "Get someone started", "Announce a change"]) {
    assert.ok(picker.indexOf("How-to article") < picker.indexOf(goal));
    assert.ok(picker.indexOf(goal) < picker.indexOf("Blank article"));
  }
});

test("Editorial standards, compare display, article goals, and review file", async (t) => {
  const server = createDemoServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 960 } });
  const errors = [];
  const external = [];
  ctx.on("page", (page) => {
    page.on("pageerror", (e) => errors.push(e.stack));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  });
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ["data:", "blob:", "file:"].includes(url.protocol)) return route.continue();
    external.push(url.href);
    return route.abort();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  const click = (s) => p.locator(s).click();
  const action = (name) => click(`[data-action="${name}"]:visible`);
  const surface = (name) => click(`[data-surface="${name}"]`);
  const editor = p.locator("[data-writer-editor] .ProseMirror");
  const drawer = p.locator("[data-drawer]");
  const canvas = p.locator("[data-article-canvas]");
  await p.goto(origin + "/");
  await surface("review");
  await action("issues");
  await p.getByRole("button", { name: "Check again" }).click();
  await expect(drawer).toContainText("0 blockers");
  const standardIds = await drawer.locator("[data-health-standard]").evaluateAll((nodes) => nodes.map((node) => node.dataset.healthStandard));
  assert.deepEqual(standardIds, [...EDITORIAL_HEALTH_CHECK_IDS]);
  await expect(drawer.locator('[data-health-standard="media-proof"]')).toContainText("Needs a person");
  await expect(drawer.locator('[data-health-standard="media-proof"]')).not.toContainText("Met");
  await expect(drawer.locator('[data-health-standard="answer-first"]')).not.toContainText("Needs a person");
  const suggestion = drawer.locator('[data-health-standard-status="suggestion"]');
  if (await suggestion.count()) {
    const title = (await suggestion.first().innerText()).split("—")[0].trim();
    await expect(drawer.locator("details").filter({ hasText: title })).toHaveCount(1);
  }
  await action("back-to-review");
  await action("revision-compare");
  await expect(drawer.locator("[data-revision-view]")).toHaveValue("change-list");
  await expect(drawer.locator(".revision-compare__status")).toContainText("1 change since the earlier guide");
  await expect(drawer).toContainText("Text edited");
  await expect(drawer).toContainText("Start typing in Writer");
  await drawer.locator("[data-revision-view]").selectOption("in-place");
  await expect(drawer.locator(".revision-change--changed s")).toContainText("Start typing in Writer");
  await expect(drawer.locator(".revision-change--changed")).toContainText(guides[0].lead.slice(0, 24));
  await expect(drawer.locator(".revision-change--changed")).not.toContainText("Text edited");
  await drawer.locator("[data-revision-view]").selectOption("new-words");
  await expect(drawer.locator(".revision-change--changed")).toContainText(guides[0].lead.slice(0, 24));
  await expect(drawer.locator(".revision-change--changed")).not.toContainText("Start typing in Writer");
  await expect(drawer.locator(".revision-change--changed")).not.toContainText("→");
  await drawer.locator("[data-revision-view]").selectOption("beside");
  const stack = drawer.locator(".revision-change__beside");
  await expect(stack.locator(".revision-change__role").nth(0)).toHaveText("Current");
  await expect(stack.locator(".revision-change__role").nth(1)).toHaveText("Updated");
  await expect(stack.locator("p").nth(0)).toContainText("Start typing in Writer");
  await expect(stack.locator("p").nth(1)).toContainText(guides[0].lead.slice(0, 24));
  await drawer.locator("[data-revision-view]").selectOption("hidden");
  await expect(drawer.locator(".revision-compare__status")).toContainText("1 change since the earlier guide");
  await expect(drawer.locator(".revision-category")).toHaveCount(0);
  await p.reload();
  await surface("review");
  await action("revision-compare");
  await expect(drawer.locator("[data-revision-view]")).toHaveValue("hidden");
  await p.evaluate(() => localStorage.setItem("af.demo.guides.revision-compare-view.v1", "nope"));
  await p.reload();
  await surface("review");
  await action("revision-compare");
  await expect(drawer.locator("[data-revision-view]")).toHaveValue("change-list");
  await expect(drawer).toContainText("Text edited");
  await drawer.locator("[data-revision-view]").selectOption("beside");
  await action("back-to-review");
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    click("[data-review-bundle-download]"),
  ]);
  const reviewPath = resolve(".artifacts/walkthrough/compare-review.html");
  await mkdir(resolve(".artifacts/walkthrough"), { recursive: true });
  await download.saveAs(reviewPath);
  const reviewHtml = await readFile(reviewPath, "utf8");
  assert.match(reviewHtml.slice(reviewHtml.indexOf('id="comparison"'), reviewHtml.indexOf('id="section-kinds"')), /Start typing in Writer/);
  assert.match(coverageRow(reviewHtml, "media-proof"), /Needs a person/);
  assert.doesNotMatch(reviewHtml, /<script/i);
  await p.locator("[data-review-dialog] button[aria-label='Close']").click();
  await action("insert-image");
  await click('[data-asset-choice="toolbar"]');
  await surface("review");
  await action("revision-compare");
  await drawer.locator("[data-revision-view]").selectOption("in-place");
  await expect(drawer.locator(".revision-change--added").filter({ hasText: /toolbar/i })).toHaveCount(1);
  await expect(drawer.locator(".revision-change--added s")).toHaveCount(0);
  await action("close-drawer");
  await action("articles");
  await p.locator("article.entry-card", { has: p.getByRole("heading", { name: "Fix a problem", exact: true }) }).getByRole("button").click();
  await expect(p).toHaveURL(origin + "/?draft=fix-a-problem");
  await expect(p.locator("[data-writer-title]")).toHaveText("Fix a problem");
  await expect(editor).toContainText("What's going wrong");
  await expect(editor).not.toContainText("Before you begin");
  await expect(editor).toContainText("Find the setting or screen involved.");
  const promptMark = await editor.locator("[data-template-guidance]").first().evaluate((el) => getComputedStyle(el, "::before").content);
  assert.match(promptMark, /Prompt/);
  await surface("review");
  await action("issues");
  await expect(drawer).toContainText("0 blockers");
  await expect(drawer.locator('[data-health-standard="answer-first"]')).toContainText("Met");
  await expect(drawer.locator('[data-health-standard="key-takeaways"]')).toContainText("Suggestion");
  await action("close-drawer");
  await surface("preview");
  await expect(canvas).toContainText("What's going wrong");
  await expect(canvas).toContainText("Fix it");
  await expect(canvas).not.toContainText("Find the setting or screen involved.");
  await expect(canvas).not.toContainText("Describe the symptom the reader can recognize.");
  await p.reload();
  await surface("preview");
  await expect(canvas).not.toContainText("Find the setting or screen involved.");
  await surface("write");
  await expect(editor).toContainText("Find the setting or screen involved.");
  await editor.locator("[data-template-guidance]").first().click();
  await p.keyboard.type("Noted");
  await expect(editor.locator("p").first()).not.toHaveAttribute("data-template-guidance");
  await surface("review");
  await action("issues");
  await expect(drawer).toContainText("Preview stale");
  await expect(drawer).toContainText("1 blocker");
  await expect(drawer.locator('[data-health-standard="key-takeaways"]')).toContainText("Suggestion");
  await action("back-to-review");
  const [goalDownload] = await Promise.all([
    p.waitForEvent("download"),
    click("[data-review-bundle-download]"),
  ]);
  const goalPath = resolve(".artifacts/walkthrough/goal-review.html");
  await goalDownload.saveAs(goalPath);
  const goalHtml = await readFile(goalPath, "utf8");
  const goalKinds = goalHtml.slice(goalHtml.indexOf('id="section-kinds"'), goalHtml.indexOf('id="images"'));
  assert.match(goalKinds, /<li>Steps<\/li>/);
  assert.match(goalKinds, /<li>Bullets<\/li>/);
  assert.doesNotMatch(goalKinds, /Find the setting or screen involved/);
  assert.doesNotMatch(goalHtml, /<script/i);
  const goalChanged = goalHtml.slice(goalHtml.indexOf('id="comparison"'), goalHtml.indexOf('id="section-kinds"'));
  assert.doesNotMatch(goalChanged, /<li>Steps<\/li>|<li>Bullets<\/li>/);
  await p.evaluate((summary) => localStorage.setItem("af.demo.guides.draft-summary.v1", JSON.stringify(summary)), {
    schema_version: "article-forge-draft-summary.v1",
    saved_at: "2026-12-05T18:00:00.000Z",
    title: "Untitled how-to article",
    start_kind: "template",
    article_health: { blockers: 0, warnings: 0, coverage: "complete" },
    preview_state: "never_built",
    review_state: "draft",
    section_instances: [],
  });
  await p.goto(origin + "/?draft=template");
  await expect(p.locator("[data-writer-title]")).toHaveText("Untitled how-to article");
  await expect(editor).toContainText("Before you begin");
  await expect(editor).not.toContainText("What's going wrong");
  await p.goto(origin + "/?draft=fix-a-problem");
  await expect(editor).toContainText("What's going wrong");
  await expect(editor).not.toContainText("Before you begin");
  await p.goto(origin + "/?draft=blank");
  await expect(editor).not.toContainText("Before you begin");
  await expect(editor).not.toContainText("What's going wrong");
  await p.goto(origin + guides[0].path);
  await expect(p.locator("[data-writer-title]")).toHaveText(guides[0].title);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
});
