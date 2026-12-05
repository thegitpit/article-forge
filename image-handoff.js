import { ARTICLE_FORGE_PROTOTYPE_VERSION } from "./version.js";

export const ARTICLE_FORGE_IMAGE_HANDOFF_VERSION = "article-forge-image-handoff.v1";

const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const SUBMISSION_ID_PATTERN = /^[a-f0-9]{16}$/u;
const UTC_MINUTE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/u;
const IMAGE_CONTENT_TYPES = Object.freeze({
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
});

const string = (value) => typeof value === "string" ? value.trim() : "";
const list = (value) => Array.isArray(value) ? value : [];
const positiveInteger = (value) => Number.isInteger(Number(value)) && Number(value) > 0
  ? Number(value)
  : null;

const minuteStamp = (value) => {
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? `${date.toISOString().slice(0, 16)}Z` : "";
};

const bytesToHex = (buffer) => Array.from(
  new Uint8Array(buffer),
  (value) => value.toString(16).padStart(2, "0"),
).join("");

const sha256 = async (value) => bytesToHex(await globalThis.crypto.subtle.digest(
  "SHA-256",
  new TextEncoder().encode(value),
));

export const articleForgeImageHandoffSubmissionId = async (
  articleId,
  placementPath,
  contentHash,
) => (await sha256(`${articleId}|${placementPath}|${contentHash}`)).slice(0, 16);

const records = (stagedBytes) => {
  if (stagedBytes instanceof Map) {
    return [...stagedBytes.entries()].map(([contentHash, value]) => ({
      ...value,
      contentHash: value?.contentHash ?? value?.content_hash ?? contentHash,
    }));
  }
  if (Array.isArray(stagedBytes)) return stagedBytes;
  if (stagedBytes && typeof stagedBytes === "object") {
    return Object.entries(stagedBytes).map(([contentHash, value]) => ({
      ...(value && typeof value === "object" ? value : {}),
      contentHash: value?.contentHash ?? value?.content_hash ?? contentHash,
    }));
  }
  return [];
};

const byteLength = (record) => {
  const declared = Number(record?.byteLength ?? record?.byte_length);
  if (Number.isInteger(declared) && declared >= 0) return declared;
  const value = record?.bytes;
  const measured = Number(value?.byteLength ?? value?.length);
  return Number.isInteger(measured) && measured >= 0 ? measured : null;
};

const extensionFor = (filename, contentType) => {
  const extension = /\.([a-z0-9]+)$/iu.exec(string(filename))?.[1]?.toLowerCase();
  if (["gif", "jpeg", "jpg", "png", "webp"].includes(extension)) return extension;
  return IMAGE_CONTENT_TYPES[string(contentType).toLowerCase()] || "bin";
};

const handoffSource = (articlePackage, assetHealth) => {
  const packageSource = articlePackage?.source || {};
  const declared = articlePackage?.image_handoff_source
    || articlePackage?.handoff_source
    || packageSource.image_handoff
    || packageSource;
  const bridge = declared.bridge || articlePackage?.asset_bridge?.source || {};
  return {
    af_commit_sha: string(
      declared.af_commit_sha
      ?? declared.afCommitSha
      ?? articlePackage?.build?.commit
      ?? packageSource.commit,
    ),
    catalog_mode: string(declared.catalog_mode ?? declared.catalogMode ?? assetHealth?.mode),
    bridge_revision: string(declared.bridge_revision ?? declared.bridgeRevision ?? bridge.revision),
    bridge_sha256: string(declared.bridge_sha256 ?? declared.bridgeSha256 ?? bridge.sha256),
    bridge_captured_at: string(
      declared.bridge_captured_at
      ?? declared.bridgeCapturedAt
      ?? bridge.capturedAt
      ?? assetHealth?.captures?.receipt?.captured_at,
    ),
  };
};

const articleIdentity = (articlePackage) => ({
  id: string(articlePackage?.article?.id ?? articlePackage?.article?.local_document_id),
  title: string(articlePackage?.article?.title),
  breadcrumb: Array.isArray(articlePackage?.article?.breadcrumb)
    ? articlePackage.article.breadcrumb.map(String)
    : String(articlePackage?.article?.breadcrumb || ""),
});

const layoutMode = (attrs) => {
  if (string(attrs.layoutMode ?? attrs.layout_mode)) return string(attrs.layoutMode ?? attrs.layout_mode);
  if (attrs.wrap === "left") return "wrap-left";
  if (attrs.wrap === "right") return "wrap-right";
  return String(attrs.width || "50") === "100" ? "wide" : "standard";
};

const placementFor = (node, index) => ({
  path: `doc.content[${index}]`,
  instance_id: string(node?.attrs?.instanceId ?? node?.attrs?.instance_id),
  layout_mode: layoutMode(node?.attrs || {}),
  width_percent: Number(node?.attrs?.width ?? node?.attrs?.widthPercent ?? 50),
  crop: node?.attrs?.crop ?? "original",
  focal: node?.attrs?.focal ?? node?.attrs?.focalPoint ?? "center",
});

const stagedRecordFor = (byHash, contentHash) => byHash.get(contentHash) || null;

const imageFor = (node, record, contentHash) => {
  const filename = string(record?.filename ?? record?.name ?? node?.attrs?.title);
  const contentType = string(record?.contentType ?? record?.content_type ?? record?.type).toLowerCase();
  return {
    content_hash: contentHash,
    filename,
    content_type: contentType,
    bytes: byteLength(record),
    width: positiveInteger(record?.width),
    height: positiveInteger(record?.height),
    local_asset_id: string(
      node?.attrs?.assetId
      ?? record?.localAssetId
      ?? record?.local_asset_id
      ?? (contentHash ? `local-${contentHash.slice(0, 16)}` : ""),
    ),
    file: contentHash
      ? `images/${contentHash}.${extensionFor(filename, contentType)}`
      : "",
  };
};

const matchesPlacement = (change, placement, index) => {
  const identity = string(change?.identity?.value);
  const currentPosition = Number(change?.current_position);
  return string(change?.current_path) === placement.path
    || (placement.instance_id && identity === placement.instance_id)
    || (Number.isInteger(currentPosition) && currentPosition === index);
};

const comparisonChangeFor = (comparison, placement, index) => list(comparison?.changes)
  .find((change) => change?.category === "images_layout"
    && matchesPlacement(change, placement, index)) || null;

const detailFor = (change, field) => list(change?.detail).find((detail) => detail?.field === field);

const assetHealthFindingCodes = (assetHealth, assetIds) => {
  const referenced = new Set(assetIds.map(string).filter(Boolean));
  return [...new Set(list(assetHealth?.findings)
    .filter((finding) => list(finding?.asset_ids).some((id) => referenced.has(string(id))))
    .map((finding) => string(finding?.code))
    .filter(Boolean))].sort();
};

const unresolvedItem = ({ reason, image, placement, change, findingCodes, missingFields = [] }) => ({
  intent: "unknown",
  reason,
  ...(missingFields.length ? { missing_fields: missingFields } : {}),
  image,
  placement,
  evidence: {
    comparison_change_id: string(change?.id) || null,
    asset_health_finding_codes: findingCodes,
  },
});

const missingImageFields = (image) => [
  ["content_hash", SHA256_PATTERN.test(image.content_hash)],
  ["filename", Boolean(image.filename)],
  ["content_type", Boolean(image.content_type)],
  ["bytes", Number.isInteger(image.bytes) && image.bytes >= 0],
  ["width", Number.isInteger(image.width) && image.width > 0],
  ["height", Number.isInteger(image.height) && image.height > 0],
  ["local_asset_id", Boolean(image.local_asset_id)],
  ["file", Boolean(image.file)],
].filter(([, present]) => !present).map(([field]) => field);

const sourceTimestamp = (articlePackage, comparison, assetHealth, source) => minuteStamp(
  articlePackage?.generated_at
  ?? articlePackage?.generatedAt
  ?? comparison?.generated_at
  ?? assetHealth?.generated_at
  ?? source.bridge_captured_at,
);

export const compileArticleForgeImageHandoff = async (
  articlePackage = {},
  comparison = {},
  assetHealth = {},
  stagedBytes = [],
) => {
  const article = articleIdentity(articlePackage);
  const source = handoffSource(articlePackage, assetHealth);
  const stagedByHash = new Map(records(stagedBytes).map((record) => [
    string(record?.contentHash ?? record?.content_hash),
    record,
  ]));
  const candidates = list(articlePackage?.document?.value?.content)
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => node?.type === "assetBlock" && (
      node?.attrs?.localStaged === true
      || string(node?.attrs?.assetId).startsWith("local-")
      || stagedByHash.has(string(node?.attrs?.contentHash))
    ));
  const identities = candidates.map(({ node, index }) => ({
    contentHash: string(node?.attrs?.contentHash),
    placementPath: `doc.content[${index}]`,
  }));
  const placementIdentity = identities.length === 1
    ? identities[0].placementPath
    : identities.map(({ placementPath }) => placementPath).join(",");
  const contentIdentity = identities.length === 1
    ? identities[0].contentHash
    : identities.map(({ contentHash }) => contentHash).join(",");
  const submissionId = await articleForgeImageHandoffSubmissionId(
    article.id,
    placementIdentity,
    contentIdentity,
  );
  const items = [];
  const unresolved = [];
  const comparisonUnavailable = comparison?.status === "unavailable"
    || !Array.isArray(comparison?.changes);

  for (const { node, index } of candidates) {
    const contentHash = string(node?.attrs?.contentHash);
    const placement = placementFor(node, index);
    const record = stagedRecordFor(stagedByHash, contentHash);
    const image = imageFor(node, record, contentHash);
    const change = comparisonChangeFor(comparison, placement, index);
    const assetTransition = detailFor(change, "assetId");
    const baselineAssetId = string(assetTransition?.from);
    const currentAssetId = string(node?.attrs?.assetId);
    const findingCodes = assetHealthFindingCodes(
      assetHealth,
      [currentAssetId, baselineAssetId],
    );

    if (comparisonUnavailable) {
      unresolved.push(unresolvedItem({
        reason: string(comparison?.unavailable_reason) || "comparison_unavailable",
        image,
        placement,
        change,
        findingCodes,
      }));
      continue;
    }

    if (change?.kind === "changed" && change?.unit === "layout" && !assetTransition) continue;

    const missingFields = missingImageFields(image);
    if (!placement.path) missingFields.push("placement.path");
    if (!placement.instance_id) missingFields.push("placement.instance_id");
    if (!string(change?.id)) missingFields.push("evidence.comparison_change_id");
    if (missingFields.length) {
      unresolved.push(unresolvedItem({
        reason: "handoff_context_incomplete",
        image,
        placement,
        change,
        findingCodes,
        missingFields,
      }));
      continue;
    }

    const evidence = {
      comparison_change_id: string(change.id),
      asset_health_finding_codes: findingCodes,
    };
    if (change.kind === "added" && change.unit === "image") {
      items.push({ intent: "new", replaces: null, image, placement, evidence });
      continue;
    }
    if (change.kind === "changed" && change.unit === "image" && baselineAssetId) {
      if (string(assetTransition?.to) && string(assetTransition.to) !== currentAssetId) {
        unresolved.push(unresolvedItem({
          reason: "comparison_asset_identity_mismatch",
          image,
          placement,
          change,
          findingCodes,
        }));
        continue;
      }
      const baselineRow = list(assetHealth?.rows)
        .find((row) => string(row?.asset_id) === baselineAssetId);
      items.push({
        intent: "replace",
        replaces: {
          asset_id: baselineAssetId,
          filename: string(baselineRow?.filename),
          alt: String(detailFor(change, "alt")?.from ?? ""),
          title: String(detailFor(change, "title")?.from ?? ""),
        },
        image,
        placement,
        evidence,
      });
      continue;
    }
    unresolved.push(unresolvedItem({
      reason: "intent_not_resolved",
      image,
      placement,
      change,
      findingCodes,
    }));
  }

  return {
    submission_id: submissionId,
    schema_version: ARTICLE_FORGE_IMAGE_HANDOFF_VERSION,
    prototype_version: string(articlePackage?.prototype_version) || ARTICLE_FORGE_PROTOTYPE_VERSION,
    generated_at: sourceTimestamp(articlePackage, comparison, assetHealth, source),
    source,
    article,
    items,
    unresolved,
  };
};

const requiredString = (errors, value, path) => {
  if (!string(value)) errors.push(`${path} must be a non-empty string`);
};

const validateImage = (errors, image, path) => {
  if (!image || typeof image !== "object") {
    errors.push(`${path} must be an object`);
    return;
  }
  if (!SHA256_PATTERN.test(image.content_hash)) errors.push(`${path}.content_hash must be lowercase SHA-256`);
  requiredString(errors, image.filename, `${path}.filename`);
  requiredString(errors, image.content_type, `${path}.content_type`);
  if (!Number.isInteger(image.bytes) || image.bytes < 0) errors.push(`${path}.bytes must be a non-negative integer`);
  if (!Number.isInteger(image.width) || image.width <= 0) errors.push(`${path}.width must be a positive integer`);
  if (!Number.isInteger(image.height) || image.height <= 0) errors.push(`${path}.height must be a positive integer`);
  requiredString(errors, image.local_asset_id, `${path}.local_asset_id`);
  requiredString(errors, image.file, `${path}.file`);
};

const validatePlacement = (errors, placement, path) => {
  if (!placement || typeof placement !== "object") {
    errors.push(`${path} must be an object`);
    return;
  }
  requiredString(errors, placement.path, `${path}.path`);
  requiredString(errors, placement.instance_id, `${path}.instance_id`);
  requiredString(errors, placement.layout_mode, `${path}.layout_mode`);
  if (!Number.isFinite(placement.width_percent)
    || placement.width_percent <= 0
    || placement.width_percent > 100) {
    errors.push(`${path}.width_percent must be greater than zero and at most 100`);
  }
  if (placement.crop === undefined) errors.push(`${path}.crop is required`);
  if (placement.focal === undefined) errors.push(`${path}.focal is required`);
};

export const validateArticleForgeImageHandoff = (manifest) => {
  const errors = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return { valid: false, errors: ["manifest must be an object"] };
  }
  if (manifest.schema_version !== ARTICLE_FORGE_IMAGE_HANDOFF_VERSION) {
    errors.push(`schema_version must be ${ARTICLE_FORGE_IMAGE_HANDOFF_VERSION}`);
  }
  if (!SUBMISSION_ID_PATTERN.test(manifest.submission_id)) {
    errors.push("submission_id must be 16 lowercase hexadecimal characters");
  }
  requiredString(errors, manifest.prototype_version, "prototype_version");
  if (!UTC_MINUTE_PATTERN.test(manifest.generated_at)) {
    errors.push("generated_at must be a UTC minute");
  }
  const source = manifest.source || {};
  if (string(source.af_commit_sha).length < 7) errors.push("source.af_commit_sha must identify a commit");
  requiredString(errors, source.catalog_mode, "source.catalog_mode");
  requiredString(errors, source.bridge_revision, "source.bridge_revision");
  if (!SHA256_PATTERN.test(source.bridge_sha256)) errors.push("source.bridge_sha256 must be lowercase SHA-256");
  if (!string(source.bridge_captured_at) || !Number.isFinite(Date.parse(source.bridge_captured_at))) {
    errors.push("source.bridge_captured_at must be an ISO timestamp");
  }
  requiredString(errors, manifest.article?.id, "article.id");
  requiredString(errors, manifest.article?.title, "article.title");
  if (!(typeof manifest.article?.breadcrumb === "string"
    || (Array.isArray(manifest.article?.breadcrumb)
      && manifest.article.breadcrumb.every((entry) => typeof entry === "string")))) {
    errors.push("article.breadcrumb must be a string or string array");
  }
  if (!Array.isArray(manifest.items)) errors.push("items must be an array");
  list(manifest.items).forEach((item, index) => {
    const path = `items[${index}]`;
    if (!["new", "replace"].includes(item?.intent)) errors.push(`${path}.intent must be new or replace`);
    if (item?.intent === "new" && item?.replaces !== null) errors.push(`${path}.replaces must be null for new intent`);
    if (item?.intent === "replace") {
      requiredString(errors, item?.replaces?.asset_id, `${path}.replaces.asset_id`);
      for (const field of ["filename", "alt", "title"]) {
        if (typeof item?.replaces?.[field] !== "string") errors.push(`${path}.replaces.${field} must be a string`);
      }
    }
    validateImage(errors, item?.image, `${path}.image`);
    validatePlacement(errors, item?.placement, `${path}.placement`);
    requiredString(errors, item?.evidence?.comparison_change_id, `${path}.evidence.comparison_change_id`);
    if (!Array.isArray(item?.evidence?.asset_health_finding_codes)
      || !item.evidence.asset_health_finding_codes.every((code) => Boolean(string(code)))) {
      errors.push(`${path}.evidence.asset_health_finding_codes must be a string array`);
    }
  });
  if (!Array.isArray(manifest.unresolved)) errors.push("unresolved must be an array");
  list(manifest.unresolved).forEach((item, index) => {
    const path = `unresolved[${index}]`;
    if (item?.intent !== "unknown") errors.push(`${path}.intent must be unknown`);
    requiredString(errors, item?.reason, `${path}.reason`);
    validatePlacement(errors, item?.placement, `${path}.placement`);
  });
  if (JSON.stringify(manifest).includes("blob:")) errors.push("manifest must not contain blob URLs");
  return { valid: errors.length === 0, errors };
};
