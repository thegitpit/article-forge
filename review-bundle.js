import { articlePackageFilename, contentFingerprint, safeLinkDestination } from "./article-package.js";
import { ARTICLE_FORGE_ARTICLE_HEALTH_VERSION, ARTICLE_HEALTH_GROUP_IDS, ARTICLE_HEALTH_SEVERITIES } from "./article-health.js";
import { canonicalPatternType, patternTypeLabel } from "./section-editor/pattern-definitions.js";
import { ARTICLE_FORGE_ASSET_HEALTH_VERSION, ASSET_HEALTH_SEVERITIES } from "./asset-health.js";
import { ARTICLE_FORGE_REVISION_COMPARE_VERSION } from "./revision-compare.js";
import { ARTICLE_FORGE_PROTOTYPE_VERSION } from "./version.js";

export const ARTICLE_FORGE_REVIEW_BUNDLE_VERSION = "article-forge-review-bundle.v1";
export const ARTICLE_FORGE_LOCAL_REVIEW_VERSION = "article-forge-local-review.v1";

// Raw staged bytes, before base64 encoding, across all rendered placements.
export const REVIEW_BUNDLE_EMBEDDED_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const REVIEW_BUNDLE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
const IMAGE_EXTENSIONS = Object.freeze({ "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" });

const list = (value) => Array.isArray(value) ? value : [];
const scalar = (value) => ["string", "number", "boolean"].includes(typeof value) ? value : null;
const fields = (value, names) => Object.fromEntries(names.map((name) => [name, scalar(value?.[name])]));
export const localReviewChecks = (articlePackage) => {
  const receipt = articlePackage.local_change_receipt;
  return {
    schema_version: "article-forge-local-review-checks.v1",
    article: fields(articlePackage.article, ["local_document_id", "title"]),
    validation: receipt.validation,
    pattern_instances: receipt.pattern_instances.map((instance) => ({
      ...fields(instance, [
        "source_path", "instance_id", "definition_id", "definition_version",
        "current_library_version", "pattern_type", "label",
      ]),
      validation: instance.validation,
    })),
    stale_pattern_warnings: receipt.stale_pattern_warnings,
    blocks_added: receipt.blocks_added,
    source_blocks_preserved: receipt.source_blocks_preserved.map((block) => fields(block, [
      "source_path", "managed_id", "byte_identical", "byte_length",
    ])),
  };
};

const reviewDocumentNode = (node) => {
  if (node.type === "managedBlock") {
    return { ...node, attrs: fields(node.attrs, ["managedId", "title", "description"]) };
  }
  return node.content ? { ...node, content: node.content.map(reviewDocumentNode) } : node;
};

export const compileLocalReviewData = (articlePackage) => {
  const review = {
    schema_version: ARTICLE_FORGE_LOCAL_REVIEW_VERSION,
    article: fields(articlePackage.article, ["local_document_id", "entry_mode", "title", "breadcrumb", "kicker", "meta"]),
    document: {
      ...fields(articlePackage.document, ["format", "editor_version"]),
      value: reviewDocumentNode(articlePackage.document.value),
    },
    review: {
      status: articlePackage.review.status === "ready_for_handoff" ? "ready_for_review" : "needs_attention",
      blockers: articlePackage.review.blockers,
      warnings: articlePackage.review.warnings,
    },
    checks: localReviewChecks(articlePackage),
    ...(articlePackage.template_guidance_excluded
      ? { template_guidance_excluded: articlePackage.template_guidance_excluded }
      : {}),
  };
  return {
    ...review,
    content_fingerprint: {
      algorithm: "fnv1a32-non-security",
      value: contentFingerprint(review),
    },
  };
};

export const localReviewDataFilename = (articlePackage) => articlePackageFilename(articlePackage)
  .replace(/-v1\.json$/u, "-review-data-v1.json");

export const serializeLocalReviewJSON = (data) => JSON.stringify(data, null, 2) + "\n";

const unavailableFinding = (finding) => finding?.confidence === "unverifiable"
  || finding?.check_id === "link_internal_route_unverifiable";

// Article Health already includes package blockers. Count its finding instances
// once; the package receipt remains separate technical evidence.
export const projectReviewTruth = ({ articleHealth = null, openComments = 0 } = {}) => {
  const available = Boolean(articleHealth && articleHealth.available !== false
    && articleHealth.status !== "unavailable" && Array.isArray(articleHealth.findings)
    && Array.isArray(articleHealth.coverage));
  const findings = list(articleHealth?.findings);
  const measured = available ? findings.filter((finding) => !unavailableFinding(finding)) : [];
  const unavailable = findings.filter(unavailableFinding);
  const comments = Number.isSafeInteger(openComments) && openComments > 0 ? openComments : 0;
  const blocking = measured.filter((finding) => finding.severity === "blocker").length;
  return {
    attention_count: blocking + comments,
    blocking_issues: blocking,
    open_comments: comments,
    measured_findings: measured.length,
    unavailable_checks: unavailable.length,
    measured_blockers: blocking,
    measured_warnings: measured.filter((finding) => finding.severity === "warning").length,
    measured_suggestions: measured.filter((finding) => finding.severity === "suggestion").length,
    health_available: available,
  };
};

export const reviewFindingsLabel = (truth) => !truth.health_available ? "Unavailable"
  : `${truth.measured_findings} finding${truth.measured_findings === 1 ? "" : "s"} · ${truth.unavailable_checks} check${truth.unavailable_checks === 1 ? "" : "s"} unavailable`;
export const reviewHandoffStatus = (truth, { downloadBlocked = false } = {}) => {
  const needsAttention = !truth.health_available || truth.attention_count > 0 || downloadBlocked;
  return {
    needs_attention: needsAttention,
    label: needsAttention ? "Needs attention"
      : truth.measured_findings === 0 && truth.unavailable_checks === 0 ? "Checks clear" : "Review file available",
  };
};
export const reviewAttentionLabel = (truth) => {
  const count = truth.attention_count;
  return `Review article${count ? ` · ${count} item${count === 1 ? "" : "s"} need${count === 1 ? "s" : ""} attention` : ""}${truth.health_available ? "" : " · checks unavailable"}`;
};
const minuteStamp = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? `${date.toISOString().slice(0, 16)}Z` : null;
};

// Read only the compiled component proposal, never articlePackage.document.
// Catalog metadata fills in canonical references omitted by pattern proposals.
const packageImages = (articlePackage, imageAssets, assetRows) => {
  const images = [];
  const visit = (blocks, position = null, placement = null) => list(blocks).forEach((block, index) => {
    const top = position ?? Number(/:c-(\d+)/u.exec(block.local_key || "")?.[1] ?? index);
    const location = placement || `block ${top + 1}`;
    const asset = block.component === "ImageField" ? block.fields?.ImageAsset : null;
    if (asset) {
      const metadata = imageAssets.find((item) => String(item.id) === String(asset.id));
      const row = assetRows.find((item) => String(item.asset_id) === String(asset.id));
      const staged = /^local-[a-f0-9]{16}$/u.test(String(asset.id));
      images.push({
        asset_id: scalar(asset.id), filename: scalar(metadata?.filename ?? row?.filename ?? asset.title),
        alt: scalar(asset.alt ?? metadata?.alt), placement: location, position: top,
        instance_id: scalar(block.local_instance_id),
        provenance: staged ? "Only in this browser" : "Guide asset",
        content_hash: staged && metadata?.localStaged === true && /^[a-f0-9]{64}$/u.test(metadata.contentHash || "")
          && asset.id === `local-${metadata.contentHash.slice(0, 16)}` ? metadata.contentHash : null,
      });
    }
    visit(block.components, top, location);
    for (const key of ["blocks", "HiddenBlockField", "CollapsedBlockField"]) visit(block.fields?.[key], top, location);
    let step = 0;
    list(block.fields?.rows).forEach((row) => {
      if (row.component === "StepByStepGridRow" || row.component === "BodyText") step += 1;
      visit([row], top, `step ${Math.max(1, step)} (${location})`);
    });
  });
  visit(articlePackage?.target_proposal?.blocks);
  return images;
};

// A presentation projection, not another health/comparison compiler. In particular,
// never traverse the article document or serialize a raw report: comparison source_id
// is a browser storage key, and runtime/session metadata has no place in an export.
// Built by the caller from the current document. The compiler stores this list and does not walk the article.
export const sectionKindsFromContent = (content) => list(content).flatMap((node) => {
  if (node?.type === "patternBlock") {
    return [patternTypeLabel(canonicalPatternType(String(node.attrs?.patternType || "note")))];
  }
  if ((node?.type === "orderedList" || node?.type === "bulletList") && node.attrs?.sourceGroup) {
    return [node.type === "orderedList" ? "Steps" : "Bullets"];
  }
  return [];
});

export const compileReviewBundle = ({
  articlePackage = null, articleHealth = null, assetHealth = null, comparison = null,
  previewState = null, catalog = null, title = null, generatedAt = null, imageAssets = [], openComments = 0,
  sectionKinds = [],
} = {}) => {
  const healthAvailable = Boolean(articleHealth && articleHealth.status !== "unavailable"
    && Array.isArray(articleHealth.findings) && Array.isArray(articleHealth.coverage));
  const assetRows = list(assetHealth?.rows);
  return {
    schema_version: ARTICLE_FORGE_REVIEW_BUNDLE_VERSION,
    prototype_version: ARTICLE_FORGE_PROTOTYPE_VERSION,
    contracts: {
      review_data: ARTICLE_FORGE_LOCAL_REVIEW_VERSION,
      article_health: ARTICLE_FORGE_ARTICLE_HEALTH_VERSION,
      asset_health: ARTICLE_FORGE_ASSET_HEALTH_VERSION,
      revision_compare: ARTICLE_FORGE_REVISION_COMPARE_VERSION,
    },
    title: scalar(articlePackage?.article?.title ?? title),
    generated_at: minuteStamp(generatedAt),
    package_available: Boolean(articlePackage),
    images: packageImages(articlePackage, list(imageAssets), assetRows),
    review_truth: projectReviewTruth({ articleHealth, openComments }),
    review_readiness: fields(articleHealth?.summary?.review_readiness, ["gate", "blocker_count", "package_status"]),
    preview_state: scalar(previewState?.state),
    article_health: {
      available: healthAvailable,
      unavailable_reason: healthAvailable ? null : scalar(articleHealth?.unavailable_reason) || "Article Health did not run or its report is unavailable.",
      groups: list(articleHealth?.groups).map((group) => fields(group, ["id", "label"])),
      findings: list(articleHealth?.findings).map((finding) => ({
        ...fields(finding, ["check_id", "group", "severity", "title", "detail", "confidence"]),
        subject: fields(finding.subject, ["path", "excerpt"]),
      })),
      coverage: list(articleHealth?.coverage).map((check) => fields(check, ["check_id", "group", "verdict", "reason"])),
      eligible_check_ids: Array.isArray(articleHealth?.eligible_check_ids)
        ? articleHealth.eligible_check_ids.filter((id) => typeof id === "string")
        : null,
    },
    section_kinds: list(sectionKinds).filter((label) => typeof label === "string"),
    comparison: comparison ? {
      ...fields(comparison, ["status", "unavailable_reason"]),
      baseline: {
        ...fields(comparison.baseline, ["label", "source_kind", "source_drift", "availability"]),
        captured_at: minuteStamp(comparison.baseline?.captured_at),
      },
      summary: fields(comparison.summary, ["added", "changed", "moved", "removed", "total", "protected_touched"]),
      position_shifts: {
        count: scalar(comparison.position_shifts?.count) || 0,
        groups: list(comparison.position_shifts?.groups)
          .map((group) => fields(group, ["offset", "count", "statement"])),
      },
      categories: list(comparison.categories).map((category) => fields(category, ["id", "label", "count"])),
      changes: list(comparison.changes).map((change) => ({
        ...fields(change, ["category", "kind", "unit", "label", "baseline_position", "current_position", "protected", "position_only"]),
        excerpt: fields(change.excerpt, ["baseline", "current"]),
        detail: list(change.detail).map((detail) => fields(detail, ["field", "from", "to", "authored"])),
      })),
    } : null,
    asset_health: assetHealth && Array.isArray(assetHealth.findings) ? {
      mode: scalar(assetHealth.mode),
      summary: fields(assetHealth.summary, ["asset_count", "receipt_current_count", "receipt_related_count"]),
      coverage: fields(assetHealth.coverage, ["scope", "upstream_limit", "freshness_rule"]),
      layout: {
        ...fields(assetHealth.layout_compatibility, ["status", "basis"]),
        reference: fields(assetHealth.layout_compatibility?.reference_column, ["width", "source"]),
      },
      findings: list(assetHealth.findings).map((finding) => ({
        ...fields(finding, ["code", "severity", "message"]),
        assets: list(finding.asset_ids).map((id) => ({
          id: scalar(id),
          filename: scalar(assetRows.find((row) => row.asset_id === id)?.filename
            ?? list(finding.evidence?.assets).find((asset) => asset.asset_id === id)?.filename
            ?? (finding.asset_ids.length === 1 ? finding.evidence?.filename : null)),
        })),
        evidence: fields(finding.evidence, ["scale", "coverage_loss", "width_percent", "crop", "reference_only", "placement_index", "updated_at", "captured_at"]),
      })),
    } : null,
    catalog: fields(catalog, ["capturedAt", "sourceLabel"]),
  };
};

export const reviewBundleFilename = (bundle) => articlePackageFilename({ article: { title: bundle.title } })
  .replace(/-v1\.json$/u, "-review-bundle-v1.html");

const escapeHTML = (value) => String(value ?? "unknown").replace(/[&<>"']/gu, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const badge = (value) => {
  const tone = value === "Needs a person" ? "attention"
    : ["pass", "clear"].includes(value) ? "pass"
    : ["fail", "blocked", "blocker"].includes(value) ? "fail"
      : ["warning", "review", "suggestion", "info"].includes(value) ? "attention" : "unknown";
  return `<span class="badge ${tone}">${escapeHTML(value)}</span>`;
};
const coverageBadge = (check, eligibleIds) => {
  const skipped = check?.verdict === "pass"
    && Array.isArray(eligibleIds)
    && !eligibleIds.includes(check.check_id);
  return badge(skipped ? "Needs a person" : check?.verdict);
};
const unknown = (reason) => `<p class="notice unknown">${badge("unknown")} ${escapeHTML(reason)}</p>`;
const valueHTML = (value, isLink = false) => {
  if (value === null || value === undefined) return "<em>not recorded</em>";
  const escaped = escapeHTML(value);
  if (!isLink) return escaped;
  return typeof value === "string" && safeLinkDestination(value)
    ? `<a href="${escaped}" rel="noopener noreferrer">${escaped}</a>`
    : `<code>${escaped}</code> <small>(unsafe destination; inert text)</small>`;
};
const definitionList = (entries) => `<dl>${entries.map(([label, value]) =>
  `<dt>${escapeHTML(label)}</dt><dd>${valueHTML(value)}</dd>`).join("")}</dl>`;

const freshnessHTML = (bundle) => {
  const health = bundle.article_health;
  const state = bundle.preview_state;
  const labels = { current: "Preview matches the draft", stale: "Preview is older than the draft", never_built: "Preview has never been built" };
  if (!Object.hasOwn(labels, state)) {
    const reason = health.coverage.find((check) => check.check_id === "preview_stale")?.reason;
    return unknown(reason || "Preview state is unavailable.");
  }
  const heading = `<p><strong>${escapeHTML(labels[state])}</strong> · ${escapeHTML(state)}</p>`;
  if (!health.available) return heading + unknown(health.unavailable_reason);
  const finding = health.findings.find((item) => item.check_id === `preview_${state}`);
  if (finding) return heading + `<p>${badge(finding.severity)} ${escapeHTML(finding.detail)}</p>`;
  const coverage = health.coverage.filter((check) => ["preview_stale", "preview_never_built"].includes(check.check_id));
  return heading + (coverage.length ? coverage.map((check) => `<p>${badge(check.verdict)} ${escapeHTML(check.check_id)} · ${escapeHTML(check.reason ?? "No reason recorded.")}</p>`).join("")
    : unknown("Preview checks were not recorded."));
};

const comparisonHTML = (comparison, images) => {
  if (!comparison) return unknown("Revision comparison did not run or its report is unavailable.");
  const intro = definitionList([
    ["Comparison status", comparison.status], ["Baseline", comparison.baseline.label],
    ["Baseline kind", comparison.baseline.source_kind], ["Baseline availability", comparison.baseline.availability],
    ["Baseline captured (UTC, minute)", comparison.baseline.captured_at],
    ["Recorded source drift", comparison.baseline.source_drift],
    ["Protected content changed or reordered", comparison.changes.some((change) => change.protected && !change.position_only)],
  ]);
  if (comparison.unavailable_reason || comparison.status === "unavailable") {
    return intro + unknown(comparison.unavailable_reason || "Comparison is unavailable.");
  }
  const presentedSummary = comparison.changes
    .filter(({ position_only: positionOnly }) => !positionOnly)
    .reduce((summaryValue, change) => ({
      ...summaryValue,
      [change.kind]: summaryValue[change.kind] + 1,
      total: summaryValue.total + 1,
    }), { added: 0, changed: 0, moved: 0, removed: 0, total: 0 });
  const summary = definitionList(["added", "changed", "moved", "removed", "total"].map((key) => [key, presentedSummary[key]]));
  const categories = comparison.categories.length
    ? `<ul>${comparison.categories.map((category) => `<li>${escapeHTML(category.label)} (${escapeHTML(category.id)}): ${escapeHTML(category.count)}</li>`).join("")}</ul>`
    : "<p>No changed categories recorded.</p>";
  const changeHTML = (change, extraAttributes = "") => `<article class="finding"${extraAttributes}>
    <h3>${escapeHTML(change.kind)} · ${escapeHTML(change.label)}</h3>
    ${images.filter((image) => image.position === change.current_position).map((image) => `<p>Image: ${escapeHTML(image.filename)} · ${escapeHTML(image.provenance)} · ${escapeHTML(image.placement)} · alt: ${escapeHTML(image.alt || "missing")}${image.provenance === "Guide asset" ? ` · asset id: ${escapeHTML(image.asset_id)}` : ""}</p>`).join("")}
    <p>${escapeHTML(change.category)} / ${escapeHTML(change.unit)} · baseline position: ${escapeHTML(change.baseline_position)} · draft position: ${escapeHTML(change.current_position)}</p>
    ${change.protected ? "<p>Protected content</p>" : ""}
    ${definitionList([["Baseline excerpt", change.excerpt.baseline], ["Draft excerpt", change.excerpt.current]])}
    ${change.detail.length ? `<table><thead><tr><th>Recorded field</th><th>Baseline</th><th>Draft</th></tr></thead><tbody>${change.detail.map((detail) => `<tr><th scope="row">${escapeHTML(detail.field)}${detail.authored === false ? " (not authored)" : ""}</th><td>${valueHTML(detail.from, detail.field === "href")}</td><td>${valueHTML(detail.to, detail.field === "href")}</td></tr>`).join("")}</tbody></table>` : ""}
  </article>`;
  const changes = comparison.changes
    .filter(({ position_only: positionOnly }) => !positionOnly)
    .map((change) => changeHTML(change)).join("");
  const shifts = list(comparison.position_shifts?.groups).map((group) => {
    const rows = comparison.changes.filter((change) => change.position_only
      && change.current_position - change.baseline_position === group.offset);
    return `<details data-review-position-shifts="${escapeHTML(group.offset)}"><summary>${escapeHTML(group.statement)}</summary>${rows.map((change) =>
      changeHTML(change, " data-review-position-shift-row")).join("")}</details>`;
  }).join("");
  return (changes || "<p>No authored changes recorded.</p>") + shifts
    + `<details><summary>Comparison evidence</summary>${intro}${summary}${categories}</details>`;
};

const articleHealthHTML = (health, truth) => {
  const missing = health.available ? "" : unknown(`Article Health unavailable: ${health.unavailable_reason} Findings are not a complete assessment.`);
  const measured = health.findings.filter((finding) => !unavailableFinding(finding));
  const unchecked = health.findings.filter(unavailableFinding);
  const groups = [...new Set([...ARTICLE_HEALTH_GROUP_IDS, ...measured.map((finding) => finding.group)])];
  const rendered = groups.filter((id) => measured.some((finding) => finding.group === id)).map((id) => {
    const label = health.groups.find((group) => group.id === id)?.label || id;
    const findings = measured.filter((finding) => finding.group === id);
    const severities = [...new Set([...ARTICLE_HEALTH_SEVERITIES, ...findings.map((finding) => finding.severity)])];
    return `<h3>${escapeHTML(label)} · ${escapeHTML(id)}</h3><ul class="findings">${severities.flatMap((severity) => findings.filter((finding) => finding.severity === severity)).map((finding) =>
      `<li class="finding">${badge(finding.severity)} <strong>${escapeHTML(finding.title)}</strong><p>${escapeHTML(finding.detail)}</p><small>${escapeHTML(finding.check_id)} · ${escapeHTML(finding.confidence)}${finding.subject.path ? ` · ${escapeHTML(finding.subject.path)}` : ""}</small>${finding.subject.excerpt ? `<p>${escapeHTML(finding.subject.excerpt)}</p>` : ""}</li>`).join("")}</ul>`;
  }).join("");
  const unavailableRows = unchecked.length
    ? `<div data-review-unavailable-findings><h3>${escapeHTML(unchecked.length)} checks unavailable</h3><ul class="findings">${unchecked.map((finding) =>
      `<li class="finding">${badge("unknown")} ${badge(finding.severity)} <strong>${escapeHTML(finding.title)}</strong><p>${escapeHTML(finding.detail)}</p><small>${escapeHTML(finding.check_id)} · Not checked${finding.subject.path ? ` · ${escapeHTML(finding.subject.path)}` : ""}</small></li>`).join("")}</ul></div>`
    : "";
  return `<p data-review-finding-summary>${escapeHTML(reviewFindingsLabel(truth))}</p>`
    + missing + (rendered || (health.available && !unchecked.length ? "<p>No Article Health findings recorded. See coverage below for unknown checks.</p>" : ""))
    + unavailableRows;
};

const assetHealthHTML = (bundle) => {
  const catalog = definitionList([["Catalog capturedAt", bundle.catalog.capturedAt], ["Catalog sourceLabel", bundle.catalog.sourceLabel]]);
  const missingCatalog = !bundle.catalog.capturedAt || !bundle.catalog.sourceLabel
    ? unknown("Catalog capture date or source label was not recorded.") : "";
  const health = bundle.asset_health;
  if (!health) return catalog + missingCatalog + unknown("Asset Health did not run or its report is unavailable.");
  const coverage = definitionList([
    ["Catalog mode", health.mode], ["Catalog assets", health.summary.asset_count],
    ["Receipt article set", health.summary.receipt_current_count], ["Receipt related set", health.summary.receipt_related_count],
    ["Scope", health.coverage.scope], ["Upstream limitation", health.coverage.upstream_limit], ["Freshness rule", health.coverage.freshness_rule],
    ["Layout evidence", health.layout.status], ["Reference column width", health.layout.reference.width],
    ["Reference column source", health.layout.reference.source], ["Layout basis", health.layout.basis],
  ]);
  const severities = [...new Set([...ASSET_HEALTH_SEVERITIES, ...health.findings.map((finding) => finding.severity)])];
  const findings = severities.filter((severity) => health.findings.some((finding) => finding.severity === severity)).map((severity) =>
    `<h3>${badge(severity)}</h3><ul class="findings">${health.findings.filter((finding) => finding.severity === severity).map((finding) => `<li class="finding"><strong>${escapeHTML(finding.code)}</strong><p>${escapeHTML(finding.message)}</p>
      ${finding.assets.length ? `<ul>${finding.assets.map((asset) => `<li>Asset ${escapeHTML(asset.id)} · ${asset.filename ? escapeHTML(asset.filename) : "filename unknown"}</li>`).join("")}</ul>` : ""}
      ${definitionList(Object.entries(finding.evidence).filter(([, value]) => value !== null))}</li>`).join("")}</ul>`).join("");
  return catalog + missingCatalog + coverage + (findings || "<p>No Asset Health findings recorded.</p>");
};

const stagedImageRecord = (image, { mode, stagedImages }) => mode === "demo" && image.asset_id === "toolbar"
  ? stagedImages.get("guide:toolbar") : mode === "demo"
  && image.provenance === "Only in this browser" && /^[a-f0-9]{64}$/u.test(image.content_hash || "")
  && image.asset_id === `local-${image.content_hash.slice(0, 16)}`
  ? stagedImages.get(image.content_hash) : null;
const stagedImageBytes = (record) => record?.bytes instanceof Uint8Array ? record.bytes
  : record?.bytes instanceof ArrayBuffer ? new Uint8Array(record.bytes) : null;
const stagedImageFilename = (image, record) => {
  const extension = /\.(png|jpe?g|gif|webp)$/iu.exec(record?.filename || image.filename || "")?.[1]?.toLowerCase()
    || IMAGE_EXTENSIONS[record?.contentType] || "bin";
  if (image.asset_id === "toolbar") return "images/toolbar.png";
  return `images/${image.content_hash}.${extension}`;
};

// ZIP files cover every readable staged image, including unchanged placements.
// Manifest intent/disposition remains the separate handoff compiler's decision.
export const reviewBundleImageEntries = (bundle, { mode = "production", stagedImages = new Map() } = {}) => {
  const entries = new Map();
  for (const image of list(bundle.images)) {
    const record = stagedImageRecord(image, { mode, stagedImages });
    const bytes = stagedImageBytes(record);
    if (!Object.hasOwn(IMAGE_EXTENSIONS, record?.contentType || "") || !bytes?.byteLength) continue;
    const name = stagedImageFilename(image, record);
    entries.set(name, { name, bytes });
  }
  return [...entries.values()];
};

const imagesHTML = (images, { mode, stagedImages }) => {
  let embeddedBytes = 0;
  return images.map((image) => {
    // The compiler never carries a URI. Only typed bytes from the staging store
    // and an exact allowlisted MIME type may create an image element here.
    const record = stagedImageRecord(image, { mode, stagedImages });
    const type = record?.contentType;
    const allowed = Object.hasOwn(IMAGE_EXTENSIONS, type || "");
    const bytes = stagedImageBytes(record);
    let picture = "";
    let note = "";
    if (image.provenance === "Only in this browser" || image.asset_id === "toolbar") {
      const file = stagedImageFilename(image, record);
      if (mode !== "demo") note = "Embedded images are unavailable in production mode.";
      else if (!allowed || !bytes?.byteLength) note = "Staged bytes are unavailable or the image type is unsupported; no image is embedded.";
      else if (embeddedBytes + bytes.byteLength > REVIEW_BUNDLE_EMBEDDED_IMAGE_MAX_BYTES) {
        note = `The total embedded-image limit (${REVIEW_BUNDLE_EMBEDDED_IMAGE_MAX_BYTES} bytes) would be exceeded. See ${file} in the image handoff ZIP.`;
      } else {
        embeddedBytes += bytes.byteLength;
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
        picture = `<img data-review-staged-image src="data:${type};base64,${btoa(binary)}" alt="${escapeHTML(image.alt || "")}">`;
      }
    }
    return `<article class="finding"><h3>${escapeHTML(image.filename || "Filename unknown")}</h3>
      ${definitionList([["Provenance", image.provenance], ["Placement", image.placement], ["Alt text", image.alt || "missing"], ["Filename", image.filename], ...(image.provenance === "Guide asset" ? [["Guide asset id", image.asset_id]] : [])])}
      ${picture}${note ? `<p class="notice unknown">${escapeHTML(note)}</p>` : ""}</article>`;
  }).join("") || "<p>No images recorded for this draft.</p>";
};

const sectionKindsHTML = (kinds) => {
  const labels = list(kinds).filter((label) => typeof label === "string" && label);
  const body = labels.length
    ? `<ul>${labels.map((label) => `<li>${escapeHTML(label)}</li>`).join("")}</ul>`
    : "<p>There are no section patterns.</p>";
  return `<section id="section-kinds"><h2>Section kinds</h2>${body}</section>`;
};

export const renderReviewBundle = (bundle, { mode = "production", stagedImages = new Map() } = {}) => {
  const health = bundle.article_health;
  const gate = bundle.review_readiness;
  const truth = bundle.review_truth || projectReviewTruth({ articleHealth: health });
  const healthMissing = !health.available
    ? unknown(`Article Health unavailable: ${health.unavailable_reason} Findings and coverage are not a complete assessment.`) : "";
  const gateMessage = !health.available ? "Article Health could not run. Open Article Health to try again."
    : gate.gate === "blocked" ? "Open Article Health for details on the blocking findings."
      : gate.gate === "clear" ? "Article Health found no blockers."
        : "Review gate is unknown; no readiness claim is available.";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${REVIEW_BUNDLE_CSP}">
<title>${escapeHTML(bundle.title || "Untitled article")} — review file</title>
<style>
  :root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f5f3ee;color:#1c1917;font:16px/1.6 system-ui,sans-serif}main{max-width:1000px;margin:2rem auto;padding:0 1.25rem}header,section{background:#fff;border:1px solid #e4dfd6;border-radius:12px;padding:1.5rem;margin-bottom:1.25rem}h1{font-size:2rem;line-height:1.2}h2{font-size:1.4rem}h3{font-size:1.1rem}h1,h2,h3{overflow-wrap:anywhere}p,dd,td,li{overflow-wrap:anywhere;white-space:pre-wrap}small{color:#635d55}dl{display:grid;grid-template-columns:minmax(10rem,1fr) 3fr;gap:.35rem 1rem}dt{font-weight:650}dd{margin:0}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;padding:.55rem;border:1px solid #e4dfd6;overflow-wrap:anywhere}th{background:#f2efe9}.badge{display:inline-block;border:1px solid currentColor;border-radius:5px;padding:.1rem .5rem;font-weight:700;font-size:.85rem}.pass{color:#2b6a4b;background:#eaf4ee}.fail{color:#b42318;background:#fef2f2}.unknown{color:#6d4c7d;background:#f5eff8}.attention{color:#a16207;background:#fef6e4}.notice{border-left:4px solid currentColor;padding:.8rem}.findings{list-style:none;padding:0}.finding{border:1px solid #e4dfd6;border-radius:6px;padding:1rem;margin:1rem 0}.finding p{margin:.5rem 0}a{color:#b84315}img{display:block;max-width:100%;height:auto;margin:1rem 0}code{font-size:.9em}footer{padding:1rem} @media(max-width:600px){main{padding:0 .5rem}header,section{padding:1rem}dl{grid-template-columns:1fr}dd{margin-bottom:.6rem}}@media print{body{background:#fff}main{max-width:none;margin:0}section{break-inside:auto}h2,h3{break-after:avoid}}
</style></head><body><main>
<header id="review-header"><p>Article Forge · review file</p><h1>${escapeHTML(bundle.title || "Untitled article — title not recorded")}</h1>
<p>${badge(gate.gate)} <strong>Review gate</strong> · blockers: ${escapeHTML(gate.blocker_count)} · review file status: ${escapeHTML(gate.package_status)}</p>
<p data-review-attention>${escapeHTML(truth.attention_count)} item${truth.attention_count === 1 ? "" : "s"} need${truth.attention_count === 1 ? "s" : ""} attention · ${escapeHTML(reviewFindingsLabel(truth))}</p>
<p>${escapeHTML(gateMessage)}</p>${healthMissing}${!bundle.package_available ? unknown("Review file is unavailable; article evidence is incomplete.") : ""}

<p>This report captures findings and checks that were unavailable when it was downloaded.</p></header>
<section id="comparison"><h2>What changed</h2>${comparisonHTML(bundle.comparison, list(bundle.images))}</section>
${sectionKindsHTML(bundle.section_kinds)}
<section id="images"><h2>Images</h2>${imagesHTML(list(bundle.images), { mode, stagedImages })}</section>
<section id="article-health"><h2>Article Health</h2>${articleHealthHTML(health, truth)}</section>
<section id="asset-health"><h2>Asset Health</h2>${assetHealthHTML(bundle)}</section>
<section id="freshness"><h2>Preview freshness</h2>${freshnessHTML(bundle)}</section>
<section id="coverage"><h2>Recorded rationale</h2>${!health.available ? unknown(`Article Health unavailable: ${health.unavailable_reason} Coverage is incomplete; unknown is not pass.`) : ""}
${health.coverage.length ? `<table><thead><tr><th>Check / group</th><th>Verdict</th><th>Recorded reason</th></tr></thead><tbody>${health.coverage.map((check) => `<tr><th scope="row">${escapeHTML(check.check_id)}<br><small>${escapeHTML(check.group)}</small></th><td>${coverageBadge(check, health.eligible_check_ids)}</td><td>${escapeHTML(check.reason ?? "No reason recorded.")}</td></tr>`).join("")}</tbody></table>` : unknown("No coverage checks were recorded.")}</section>
<section id="evidence"><h2>Evidence</h2>${definitionList([["Generated in this browser (UTC, minute)", bundle.generated_at], ["Article Forge version", bundle.prototype_version], ["Review file contract", bundle.schema_version], ...Object.entries(bundle.contracts)])}</section>
<footer>Generated in Article Forge for offline review.</footer>
</main></body></html>`;
};
