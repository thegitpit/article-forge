import { canonicalJSONString, contentFingerprint } from "./article-package.js";

export const ARTICLE_FORGE_ASSET_HEALTH_VERSION = "article-forge-asset-health.v1";
export const ASSET_HEALTH_SEVERITIES = Object.freeze(["blocked", "review", "unknown", "info"]);
export const ASSET_HEALTH_CHECK_IDS = Object.freeze([
  "receipt_superseded", "receipt_freshness_unknown", "provenance_fallback_only",
  "provenance_remote_only", "dimensions_unknown", "layout_upscale", "crop_coverage_loss",
  "animated_crop_conflict", "duplicate_filename", "orphaned_bundled_asset",
]);
export const ASSET_HEALTH_ARTICLE_CHECK_REFS = Object.freeze([
  "image_alt_missing", "image_asset_identity_missing", "image_layout_unsupported",
  "image_alt_diverges_from_catalog", "image_asset_unknown", "image_asset_local_only",
  "image_alt_placeholder", "image_alt_overlong",
]);
const severityFor = Object.freeze({
  receipt_superseded: "review", receipt_freshness_unknown: "unknown",
  provenance_fallback_only: "info", provenance_remote_only: "info", dimensions_unknown: "unknown",
  layout_upscale: "review", crop_coverage_loss: "review", animated_crop_conflict: "review",
  duplicate_filename: "review", orphaned_bundled_asset: "review",
});
const positive = (value) => typeof value === "number" && Number.isFinite(value) && value > 0;
const timestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value))
  ? Date.parse(value) : null;
const round = (value) => Math.round(value * 1e6) / 1e6;
// Editor crop tokens and their styles.css .writer-asset aspect ratios.
const editorCropRatios = Object.freeze({ wide: 16 / 9, landscape: 4 / 3, square: 1 });
const cropRatio = (crop) => {
  if (Object.hasOwn(editorCropRatios, crop)) return editorCropRatios[crop];
  const ratio = /^([0-9]+(?:\.[0-9]+)?):([0-9]+(?:\.[0-9]+)?)$/u.exec(String(crop));
  return ratio && positive(Number(ratio[1])) && positive(Number(ratio[2]))
    ? Number(ratio[1]) / Number(ratio[2]) : null;
};

export const assetCropCoverageLoss = (width, height, crop = "original") => {
  if (!positive(width) || !positive(height)) return null;
  if (!crop || crop === "original") return 0;
  const targetRatio = cropRatio(crop);
  if (targetRatio === null) return null;
  const sourceRatio = width / height;
  return round(1 - Math.min(sourceRatio / targetRatio, targetRatio / sourceRatio));
};

// catalog is the already selected/merged Assets catalog. This compiler neither
// chooses a receipt nor changes the application's sanctioned fallback rules.
export const compileAssetHealth = ({
  catalog = {}, receipt = null, fallbackSnapshot = {}, referenceColumn = null,
  placements = [], now = null,
} = {}) => {
  const assets = Array.isArray(catalog.assets) ? catalog.assets : [];
  const fallback = Array.isArray(fallbackSnapshot.assets) ? fallbackSnapshot.assets : [];
  const fallbackById = new Map(fallback.map((asset) => [asset.id, asset]));
  const local = catalog.mode === "local";
  const receiptMode = catalog.mode === "read-receipt";
  const receiptAssets = receiptMode && Array.isArray(receipt?.assets) ? receipt.assets : [];
  const receiptById = new Map(receiptAssets.map((asset) => [asset.id, asset]));
  const receiptCapturedAt = receiptMode ? receipt?.source?.capturedAt ?? null : null;
  const capturedTime = timestamp(receiptCapturedAt);
  const reference = positive(referenceColumn?.width) && typeof referenceColumn?.source === "string"
    && referenceColumn.source.trim()
    ? { width: referenceColumn.width, source: referenceColumn.source } : null;
  const findings = [];
  const add = (code, assetIds, message, evidence = {}) => {
    const finding = {
      id: `${code}:${assetIds.join(",") || "catalog"}:${findings.filter((item) => item.code === code).length}`,
      code, severity: severityFor[code], asset_ids: assetIds, message, evidence,
    };
    findings.push(finding);
    return finding;
  };
  if (!local && capturedTime === null) add("receipt_freshness_unknown", [],
    "No usable receipt capture date is available; current upstream state is unknown.");
  const rows = assets.map((asset) => {
    const bundled = fallbackById.get(asset.id);
    const source = receiptById.get(asset.id);
    const backfilledFields = receiptMode && source && bundled
      ? ["width", "height"].filter((field) => !source[field] && bundled[field]) : [];
    const provenance = local ? "bundled" : !receiptMode ? "fallback_only" : bundled ? "receipt_with_bundled_bytes" : "remote_only";
    if (provenance === "fallback_only") add("provenance_fallback_only", [asset.id],
      "Only the built-in fallback snapshot describes this asset.");
    if (provenance === "remote_only") add("provenance_remote_only", [asset.id],
      "This receipt asset renders from the remote CDN; no built-in copy is available.");
    const updated = timestamp(source?.updatedAt ?? asset.updatedAt);
    if (receiptMode && capturedTime !== null) {
      if (updated === null) add("receipt_freshness_unknown", [asset.id],
        "The asset update date is unknown; it cannot be compared with the receipt capture.");
      else if (updated > capturedTime) add("receipt_superseded", [asset.id],
        "The recorded asset update post-dates this receipt capture.",
        { updated_at: source?.updatedAt ?? asset.updatedAt, captured_at: receiptCapturedAt });
    }
    const dimensionsKnown = positive(asset.width) && positive(asset.height);
    if (!dimensionsKnown) add("dimensions_unknown", [asset.id],
      "Intrinsic dimensions are unknown; layout fit cannot be established.");
    const uses = placements.filter((placement) => placement.asset_id === asset.id);
    const exposures = (uses.length ? uses : [{ width_percent: 100, crop: "original", reference_only: true }])
      .map((placement, index) => {
        const percent = Number(placement.width_percent ?? 100);
        const renderedWidth = reference && percent > 0 && percent <= 100 ? reference.width * percent / 100 : null;
        const cropLoss = assetCropCoverageLoss(asset.width, asset.height, placement.crop);
        const fit = dimensionsKnown && renderedWidth !== null && cropLoss !== null;
        // Under cover, the retained horizontal pixels also limit sharpness.
        const ratio = cropRatio(placement.crop);
        const retainedWidth = dimensionsKnown && ratio && cropLoss !== null
          ? Math.min(asset.width, asset.height * ratio) : asset.width;
        const scale = fit ? round(renderedWidth / retainedWidth) : null;
        const evidence = { placement_index: uses.length ? index : null, reference_only: !uses.length,
          reference_column: reference, width_percent: percent, crop: placement.crop || "original" };
        if (scale !== null && scale > 1) add("layout_upscale", [asset.id],
          uses.length ? "This placement can upscale at the declared reference column."
            : "Full-column use can upscale this asset at the declared reference width.", { ...evidence, scale });
        if (cropLoss !== null && cropLoss > 0) add("crop_coverage_loss", [asset.id],
          "Object-fit cover hides part of the source image.", { ...evidence, coverage_loss: cropLoss });
        if (asset.contentType === "image/gif" && placement.crop && placement.crop !== "original") {
          add("animated_crop_conflict", [asset.id],
            "A crop is requested for an animated GIF; review the full animation.", evidence);
        }
        return { ...evidence, status: fit ? "known" : "unknown", scale, coverage_loss: cropLoss };
      });
    return {
      asset_id: asset.id, filename: asset.filename, provenance, backfilled_fields: backfilledFields,
      width: dimensionsKnown ? asset.width : null, height: dimensionsKnown ? asset.height : null,
      bytes: asset.bytes ?? null, content_type: asset.contentType ?? null,
      receipt_role: asset.bridgeRole ?? null, placement_count: uses.length, layout: exposures,
    };
  });
  const duplicateGroups = [...new Set(rows.map((row) => row.filename).filter(Boolean))].sort()
    .map((filename) => rows.filter((row) => row.filename === filename))
    .filter((group) => group.length > 1);
  for (const group of duplicateGroups) add("duplicate_filename", group.map((row) => row.asset_id).sort(),
    "Multiple asset identities share this filename; filename equality does not prove identical bytes.",
    { filename: group[0].filename, assets: group.map(({ asset_id, width, height, bytes }) => ({ asset_id, width, height, bytes })) });
  const activeIds = new Set(assets.map((asset) => asset.id));
  const orphans = receiptMode ? fallback.filter((asset) => !activeIds.has(asset.id)) : [];
  for (const asset of orphans) add("orphaned_bundled_asset", [asset.id],
    "This built-in asset is outside the active receipt catalog; it is not necessarily unused upstream.",
    { filename: asset.filename });
  findings.sort((left, right) => ASSET_HEALTH_SEVERITIES.indexOf(left.severity) - ASSET_HEALTH_SEVERITIES.indexOf(right.severity)
    || ASSET_HEALTH_CHECK_IDS.indexOf(left.code) - ASSET_HEALTH_CHECK_IDS.indexOf(right.code)
    || left.id.localeCompare(right.id));
  const report = {
    schema_version: ARTICLE_FORGE_ASSET_HEALTH_VERSION,
    mode: local ? "local" : receiptMode ? "read-receipt" : "fallback",
    write_eligibility: { article: "not_eligible", cms: "not_eligible", external: "not_eligible" },
    summary: {
      asset_count: rows.length, receipt_current_count: rows.filter((row) => row.receipt_role === "current").length,
      receipt_related_count: rows.filter((row) => row.receipt_role === "related").length,
      bundled_bytes_count: rows.filter((row) => row.provenance !== "remote_only").length,
      remote_only_count: rows.filter((row) => row.provenance === "remote_only").length,
      unknown_dimensions_count: rows.filter((row) => row.width === null).length,
      backfilled_asset_count: rows.filter((row) => row.backfilled_fields.length).length,
      duplicate_filename_groups: duplicateGroups.length, orphaned_bundled_count: orphans.length,
      by_severity: Object.fromEntries(ASSET_HEALTH_SEVERITIES.map((severity) => [severity, findings.filter((item) => item.severity === severity).length])),
      by_code: Object.fromEntries(ASSET_HEALTH_CHECK_IDS.map((code) => [code, findings.filter((item) => item.code === code).length])),
    },
    layout_compatibility: { status: reference ? "reference_known" : "unknown", reference_column: reference,
      basis: "Declared reference column, not measured device pixels. Unplaced assets assume full-column use." },
    captures: { receipt: { captured_at: receiptCapturedAt }, fallback: { captured_at: fallbackSnapshot.capturedAt ?? null } },
    coverage: local ? {
      scope: "Images bundled with the Article Forge guides.",
      upstream_limit: "The catalog is local.",
      freshness_rule: "Images change with the installed edition.",
      article_health_check_refs: [...ASSET_HEALTH_ARTICLE_CHECK_REFS],
    } : {
      scope: "Active asset catalog and built-in fallback, including related assets outside the article.",
      upstream_limit: "New upstream assets are invisible until a new receipt is captured. No live availability or content check was made.",
      freshness_rule: "ASH-D1-B: compare recorded update dates with receipt capture; no calendar staleness threshold.",
      article_health_check_refs: [...ASSET_HEALTH_ARTICLE_CHECK_REFS],
    },
    package_v1: { image_asset_fields: ["id", "title", "src", "alt"],
      omitted_asset_fields: ["width", "height", "bytes", "contentType", "provenance", "capturedAt", "updatedAt", "backfilled_fields"],
      note: "Read-only description of ImageAsset fields; presentation is separate. No package contract change or alt-text revalidation." },
    rows, findings,
  };
  const fingerprint = contentFingerprint(report);
  const clock = typeof now === "number" && Number.isFinite(new Date(now).valueOf()) ? now : timestamp(now);
  const withAge = (capture) => {
    const captured = timestamp(capture.captured_at);
    return { ...capture, age_days: clock !== null && captured !== null && clock >= captured ? round((clock - captured) / 86_400_000) : null };
  };
  return { ...report, content_fingerprint: { algorithm: "fnv1a32-non-security", value: fingerprint },
    generated_at: clock === null ? null : new Date(clock).toISOString(),
    captures: { receipt: withAge(report.captures.receipt), fallback: withAge(report.captures.fallback) } };
};

export const serializeAssetHealth = (report) => canonicalJSONString(report);
