import {
  canonicalPatternType,
  isMacroLibraryPattern,
  macroDefinitionAtVersion,
  patternDefinition,
  patternStaleStatus,
  resolveEditablePatternPaths,
  validatePatternValues,
} from "./section-editor/pattern-definitions.js";

export const ARTICLE_FORGE_PACKAGE_VERSION = "article-forge-package.v1";
export const ARTICLE_FORGE_CAPABILITY_VERSION = "article-forge-capabilities.v1";
export const ARTICLE_FORGE_LOCAL_RECEIPT_VERSION = "article-forge-local-change-receipt.v1";

const supportedMarks = new Set(["bold", "italic", "underline", "link"]);
const supportedBodyNodes = new Set(["paragraph", "bulletList", "orderedList", "listItem", "hardBreak", "text"]);
const imageWidths = new Set(["25", "50", "75", "100"]);
const imageWraps = new Set(["none", "left", "right"]);
const imageCrops = new Set(["original", "wide", "landscape", "square"]);
const imageFocals = new Set(["center", "top", "bottom", "left", "right"]);
const calloutKinds = new Set(["warning"]);

const parsePatternData = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const parseJSONValue = (value, fallback) => {
  if (value && typeof value === "object") return value;
  try {
    const parsed = JSON.parse(String(value || ""));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
};

export const ARTICLE_FORGE_CAPABILITIES = Object.freeze({
  schema_version: ARTICLE_FORGE_CAPABILITY_VERSION,
  source_format: "tiptap-json@3.35.1",
  target_contract: "storyblok-shaped-proposal",
  components: {
    body_text: {
      component: "BodyText",
      field: "ArticleText",
      nodes: ["paragraph", "bullet_list", "ordered_list", "list_item", "hard_break", "text"],
      marks: ["bold", "italic", "underline", "link"],
    },
    headings: {
      2: "SectionTitle",
      3: "H3SubSectionTitle",
    },
    image: {
      component: "ImageField",
      asset_field: "ImageAsset",
      placement_field: "LayoutMode",
      layout_modes: ["standard", "wide", "wrap-left", "wrap-right"],
      width_percent: [25, 50, 75, 100],
      crop: ["original", "wide", "landscape", "square"],
      focal_point: ["center", "top", "bottom", "left", "right"],
      alt_text_owner: "asset",
    },
    callout: {
      component: "BlockQuote",
      body_field: "BlockField",
      kinds: ["warning"],
    },
    structured_steps: {
      component: "StepByStepGrid",
      contract: "ordered-steps-v1",
      row_components: ["BodyText", "ImageField"],
    },
  },
  unsupported_policy: "retain-in-tiptap-document-and-report-needs-attention",
  managed_content_policy: "preserve-reference-and-never-infer-fields",
});

const sortedValue = (value) => {
  if (Array.isArray(value)) return value.map(sortedValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortedValue(value[key])]),
  );
};

export const canonicalJSONString = (value) => JSON.stringify(sortedValue(value));

export const contentFingerprint = (value) => {
  const input = canonicalJSONString(value);
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a32-${(hash >>> 0).toString(16).padStart(8, "0")}`;
};

export const articlePlainText = (node) => {
  if (!node || typeof node !== "object") return "";
  if (node.type === "text") return String(node.text || "");
  return (node.content || []).map(articlePlainText).join(node.type === "paragraph" ? "" : " ").replace(/\s+/gu, " ").trim();
};

const pathFor = (index, suffix = "") => `doc.content[${index}]${suffix}`;

const localKey = (documentId, path, component) => {
  const compactPath = path.replaceAll("doc.content", "c").replace(/[^a-zA-Z0-9]+/gu, "-").replace(/^-|-$/gu, "");
  return `${documentId}:${compactPath || "root"}:${component}`;
};

export const safeLinkDestination = (href) => {
  if (!href || /[\s\u0000-\u001f]/u.test(href) || href.startsWith("//")) return false;
  if (href.startsWith("/") || href.startsWith("#") || href.startsWith("./") || href.startsWith("../")) return true;
  if (/^(?:mailto|tel):.+/iu.test(href)) return true;
  if (/^https?:\/\//iu.test(href)) {
    try {
      const parsed = new URL(href);
      return Boolean(parsed.hostname) && ["http:", "https:"].includes(parsed.protocol);
    } catch {
      return false;
    }
  }
  return !/^[a-z][a-z0-9+.-]*:/iu.test(href);
};

const normalizeMark = (mark, path, issues) => {
  if (!supportedMarks.has(mark?.type)) {
    issues.push({
      code: "unsupported_mark",
      path,
      message: `The ${mark?.type || "unknown"} text mark is outside the current export capability set.`,
    });
    return null;
  }
  if (mark.type !== "link") return { type: mark.type };
  const href = String(mark.attrs?.href || "").trim();
  if (!href) {
    issues.push({
      code: "invalid_link",
      path,
      message: "A link is missing its destination.",
    });
    return null;
  }
  if (!safeLinkDestination(href)) {
    issues.push({
      code: "unsafe_link_destination",
      path,
      message: "A link uses an unsupported or unsafe destination.",
    });
    return null;
  }
  return { type: "link", attrs: { href } };
};

const normalizeRichTextNode = (node, path, issues) => {
  if (!supportedBodyNodes.has(node?.type)) {
    issues.push({
      code: "unsupported_rich_text_node",
      path,
      message: `The ${node?.type || "unknown"} node needs a managed section pattern or a new approved capability.`,
    });
    return null;
  }

  if (node.type === "text") {
    const normalized = { type: "text", text: String(node.text || "") };
    const marks = (node.marks || [])
      .map((mark, index) => normalizeMark(mark, `${path}.marks[${index}]`, issues))
      .filter(Boolean);
    if (marks.length) normalized.marks = marks;
    return normalized;
  }

  const type = {
    bulletList: "bullet_list",
    orderedList: "ordered_list",
    listItem: "list_item",
    hardBreak: "hard_break",
  }[node.type] || node.type;
  const normalized = { type };
  if (node.type === "orderedList") {
    const start = Number(node.attrs?.start || 1);
    if (start !== 1) normalized.attrs = { order: start };
  }
  const content = (node.content || [])
    .map((child, index) => normalizeRichTextNode(child, `${path}.content[${index}]`, issues))
    .filter(Boolean);
  if (content.length) normalized.content = content;
  return normalized;
};

const richTextDocument = (nodes, paths) => {
  const issues = [];
  const content = nodes
    .map((node, index) => normalizeRichTextNode(node, paths[index], issues))
    .filter(Boolean);
  return {
    value: { type: "doc", content },
    issues,
  };
};

const imagePresentation = (attrs = {}, path) => {
  const issues = [];
  const width = String(attrs.width || "50");
  const wrap = String(attrs.wrap || "none");
  const crop = String(attrs.crop || "original");
  const focal = String(attrs.focal || "center");
  if (!imageWidths.has(width)) issues.push({ code: "unsupported_image_width", path, message: `Image width ${width} is not supported.` });
  if (!imageWraps.has(wrap)) issues.push({ code: "unsupported_image_wrap", path, message: `Image wrap ${wrap} is not supported.` });
  if (!imageCrops.has(crop)) issues.push({ code: "unsupported_image_crop", path, message: `Image crop ${crop} is not supported.` });
  if (!imageFocals.has(focal)) issues.push({ code: "unsupported_image_focal_point", path, message: `Image focal point ${focal} is not supported.` });
  const layoutMode = wrap === "left"
    ? "wrap-left"
    : wrap === "right"
      ? "wrap-right"
      : width === "100"
        ? "wide"
        : "standard";
  return {
    value: {
      layout_mode: layoutMode,
      width_percent: Number(width),
      crop,
      focal_point: focal,
    },
    issues,
  };
};

const imageProposal = (node, path, documentId) => {
  const attrs = node.attrs || {};
  const presentation = imagePresentation(attrs, path);
  const issues = [...presentation.issues];
  const assetId = String(attrs.assetId || "").trim();
  const alt = String(attrs.alt || "").trim();
  if (!assetId) issues.push({ code: "missing_asset_identity", path, message: "The image has no asset identity." });
  if (!alt) issues.push({ code: "missing_asset_alt_text", path, message: "The selected asset has no canonical alt text." });
  return {
    proposal: {
      local_key: localKey(documentId, path, "ImageField"),
      component: "ImageField",
      source_uid: null,
      local_instance_id: attrs.instanceId || null,
      fields: {
        ImageAsset: {
          id: assetId || null,
          title: String(attrs.title || "Image"),
          src: String(attrs.src || ""),
          alt,
        },
        LayoutMode: presentation.value.layout_mode,
      },
      presentation: presentation.value,
    },
    issues,
  };
};

const calloutProposal = (node, path, documentId) => {
  const attrs = node.attrs || {};
  const kind = canonicalPatternType(String(attrs.patternType || "note"));
  const message = String(attrs.message || "").trim();
  const issues = [];
  if (!calloutKinds.has(kind)) issues.push({ code: "unsupported_callout_kind", path, message: `Callout kind ${kind || "unknown"} is not approved.` });
  if (!message) issues.push({ code: "empty_callout", path, message: "The callout needs a message." });
  return {
    proposal: {
      local_key: localKey(documentId, path, "BlockQuote"),
      component: "BlockQuote",
      source_uid: null,
      local_instance_id: attrs.instanceId || null,
      source_definition: attrs.definitionId ? {
        id: attrs.definitionId,
        version: attrs.definitionVersion || null,
        structure: attrs.patternStructure || null,
        structure_owner: "editor",
        value_owner: "writer",
      } : null,
      fields: {
        BlockField: [
          {
            component: "BodyText",
            source_uid: null,
            fields: {
              ArticleText: {
                type: "doc",
                content: [{ type: "paragraph", content: message ? [{ type: "text", text: message }] : [] }],
              },
            },
          },
        ],
      },
    },
    issues,
  };
};

const unresolvedPatternProposal = (node, path, documentId) => {
  const patternType = String(node.attrs?.patternType || "unknown");
  const pendingCodes = {
    "summary-card": "summary_card_contract_pending",
    "summary-with-steps": "summary_with_steps_contract_pending",
    "step-by-step": "expandable_steps_contract_pending",
    "expandable-detail": "expandable_detail_contract_pending",
  };
  const pendingMessages = {
    "summary-card": "Summary card is preserved, but its side-by-side media component contract is still pending.",
    "summary-with-steps": "How-to section is preserved, but its combined summary-card and expanding-wrapper contract is still pending.",
    "step-by-step": "Expandable steps is preserved, but its nested expanding-wrapper contract is still pending.",
    "expandable-detail": "Expandable detail is preserved, but its nested editor-defined component contract is still pending.",
  };
  return {
    proposal: {
      local_key: localKey(documentId, path, "unresolved-pattern"),
      kind: "unresolved_pattern",
      pattern_type: patternType,
      local_instance_id: node.attrs?.instanceId || null,
      source_definition: node.attrs?.definitionId ? {
        id: node.attrs.definitionId,
        version: node.attrs.definitionVersion || null,
        structure: node.attrs.patternStructure || null,
        structure_owner: "editor",
        value_owner: "writer",
      } : null,
      preserved_fields: [
        "patternType",
        "message",
        "patternData",
        "definitionId",
        "definitionVersion",
        "patternStructure",
      ],
      fields: {
        message: String(node.attrs?.message || ""),
        pattern_data: parsePatternData(node.attrs?.patternData),
      },
    },
    issues: [{
      code: pendingCodes[patternType] || "unsupported_pattern_type",
      path,
      message: pendingMessages[patternType] || `Section pattern type ${patternType} has no approved export mapping.`,
    }],
  };
};

const howToPatternProposal = (node, path, documentId) => {
  const attrs = node.attrs || {};
  const values = parsePatternData(attrs.patternData);
  const definition = patternDefinition("summary-with-steps");
  const cards = Array.isArray(values.summaryCards) ? values.summaryCards : [];
  const steps = Array.isArray(values.steps) ? values.steps : [];
  const summary = cards[0] || {};
  const behavior = definition?.structure?.disclosure?.behavior || {};
  const colors = definition?.structure?.disclosure?.colors || {};
  const issues = [];
  const required = (value, fieldPath, label) => {
    if (!String(value || "").trim()) {
      issues.push({
        code: "howto_required_field_empty",
        path: `${path}.attrs.patternData.${fieldPath}`,
        message: `${label} is required before review file handoff.`,
      });
    }
  };
  if (cards.length !== 1) {
    issues.push({
      code: "howto_structure_mismatch",
      path: `${path}.attrs.patternData.summaryCards`,
      message: "The approved How-to contract requires exactly one summary.",
    });
  }
  if (steps.length < 2 || steps.length > 10) {
    issues.push({
      code: "howto_step_count_out_of_bounds",
      path: `${path}.attrs.patternData.steps`,
      message: "The approved How-to contract requires between two and ten steps.",
    });
  }
  if (String(values.summary || "Show detailed steps") !== "Show detailed steps") {
    issues.push({
      code: "howto_locked_value_mismatch",
      path: `${path}.attrs.patternData.summary`,
      message: "The How-to expand label must remain exactly Show detailed steps.",
    });
  }
  required(summary.heading, "summaryCards[0].heading", "Summary heading");
  required(summary.body, "summaryCards[0].body", "Summary body");
  steps.forEach((step, index) => required(step?.instruction, `steps[${index}].instruction`, `Step ${index + 1} instruction`));

  const imageBlock = (assetId) => assetId
    ? { component: "ImageField", source_uid: null, fields: { ImageAsset: { id: assetId } } }
    : null;
  const rows = steps.map((step) => ({
    component: "StepByStepGridRow",
    fields: {
      blocks: [
        { component: "BodyText", source_uid: null, fields: { ArticleText: String(step?.instruction || "") } },
        imageBlock(step?.assetId),
      ].filter(Boolean),
    },
  }));
  const components = [
    { component: "SectionTitle", source_uid: null, fields: { SectionHeader: String(summary.heading || "") } },
    { component: "BodyText", source_uid: null, fields: { ArticleText: String(summary.body || "") } },
    imageBlock(summary.assetId),
    {
      component: "ExpandingBlockQuote",
      source_uid: null,
      fields: {
        ExpandButtonCopy: behavior.expandButtonCopy,
        CollapseButtonCopy: behavior.collapseButtonCopy,
        Boldify: behavior.boldify,
        Buttonify: behavior.buttonify,
        InLineExpandCopy: behavior.inlineExpandCopy,
        RemoveDefaultText: behavior.removeDefaultText,
        // storyblok-palette stored value shape is unverified (receipt Finding 5).
        ColorSelect: colors.background,
        BorderColorSelect: colors.border,
        FontAndBorderColor: colors.fontAndBorder,
        CollapsedBlockField: [],
        HiddenBlockField: [{
          component: "StepByStepGrid",
          source_uid: null,
          fields: { rows },
        }],
      },
    },
  ].filter(Boolean);
  const validation = { valid: issues.length === 0, errors: issues };
  const receipt = {
    source_path: path,
    instance_id: attrs.instanceId || null,
    definition_id: attrs.definitionId || definition?.definition?.id || null,
    definition_version: Number(attrs.definitionVersion) || attrs.definitionVersion || null,
    current_library_version: definition?.definition?.version || null,
    pattern_type: "summary-with-steps",
    label: definition?.label || "How-to section",
    resolved_values: values,
    locked_paths: parseJSONValue(attrs.lockedPaths, definition?.lockedPaths || []),
    contributor_editable_paths: parseJSONValue(attrs.editablePaths, definition?.editablePaths || []),
    resolved_contributor_editable_paths: [
      "patternData.summaryCards.0.heading",
      "patternData.summaryCards.0.body",
      "patternData.summaryCards.0.assetId",
      ...steps.flatMap((_step, index) => [
        `patternData.steps.${index}.instruction`,
        `patternData.steps.${index}.assetId`,
      ]),
    ],
    validation,
    stale_version: { stale: false, patternType: "summary-with-steps", insertedVersion: 6, currentVersion: 6, changes: [] },
    provenance: parseJSONValue(attrs.provenance, {}),
    inserted_at: attrs.insertedAt || "legacy://insertion-time-unavailable",
    component_mapping: definition?.mapping || { status: "unverified", componentNames: [], fieldsVerified: false },
  };
  return {
    proposal: {
      local_key: localKey(documentId, path, "how-to-section"),
      kind: "how_to_section_proposal",
      import_ready: false,
      local_instance_id: attrs.instanceId || null,
      source_definition: {
        id: receipt.definition_id,
        version: receipt.definition_version,
        structure: attrs.patternStructure || null,
        structure_owner: "editor",
        value_owner: "writer",
      },
      components,
      mapping_evidence: receipt.component_mapping,
      explicit_boundary: "Approved render-contract receipt only; not a Storyblok payload and not evidence of writable field schema.",
    },
    receipt,
    issues,
  };
};

const macroPatternProposal = (node, path, documentId) => {
  const attrs = node.attrs || {};
  const patternType = String(attrs.patternType || "");
  const current = patternDefinition(patternType);
  const inserted = macroDefinitionAtVersion(patternType, attrs.definitionVersion) || current;
  const resolvedValues = parsePatternData(attrs.patternData);
  const validation = validatePatternValues(patternType, resolvedValues, attrs.definitionVersion);
  const stale = patternStaleStatus({
    patternType,
    definitionVersion: attrs.definitionVersion,
  });
  const lockedPaths = parseJSONValue(attrs.lockedPaths, inserted?.lockedPaths || []);
  const editablePaths = parseJSONValue(attrs.editablePaths, inserted?.editablePaths || []);
  const provenance = parseJSONValue(attrs.provenance, {});
  const issues = validation.errors.map((error) => ({
    code: "invalid_macro_value",
    path: `${path}.attrs.patternData.${error.path}`,
    message: error.message,
  }));
  const receipt = {
    source_path: path,
    instance_id: attrs.instanceId || null,
    definition_id: attrs.definitionId || inserted?.definition?.id || null,
    definition_version: Number(attrs.definitionVersion) || attrs.definitionVersion || null,
    current_library_version: Number(current?.definition?.version) || current?.definition?.version || null,
    pattern_type: patternType,
    label: inserted?.label || current?.label || patternType,
    resolved_values: validation.values,
    locked_paths: lockedPaths,
    contributor_editable_paths: editablePaths,
    resolved_contributor_editable_paths: resolveEditablePatternPaths(inserted, validation.values),
    validation: {
      valid: validation.valid,
      errors: validation.errors,
    },
    stale_version: stale,
    provenance,
    inserted_at: attrs.insertedAt || "legacy://insertion-time-unavailable",
    component_mapping: inserted?.mapping || current?.mapping || {
      status: "unverified",
      componentNames: [],
      fieldsVerified: false,
    },
  };
  return {
    proposal: {
      local_key: localKey(documentId, path, "local-macro"),
      kind: "local_macro_proposal",
      import_ready: false,
      local_instance_id: receipt.instance_id,
      source_definition: {
        id: receipt.definition_id,
        version: receipt.definition_version,
        structure: attrs.patternStructure || null,
        structure_owner: "editor",
        value_owner: "writer",
      },
      resolved_values: receipt.resolved_values,
      mapping_evidence: receipt.component_mapping,
      explicit_boundary: "Receipt only; not a Storyblok payload.",
    },
    receipt,
    issues,
  };
};

const structuredStepsProposal = (node, path, documentId) => {
  const issues = [];
  const rows = [];
  const seenInstances = new Set();
  const items = node.content || [];
  if (!items.length) issues.push({ code: "empty_structured_steps", path, message: "Structured Steps needs at least one instruction." });

  items.forEach((item, itemIndex) => {
    const itemPath = `${path}.content[${itemIndex}]`;
    if (item.type !== "listItem") {
      issues.push({ code: "invalid_structured_step", path: itemPath, message: "A Structured Steps row is not a list item." });
      return;
    }
    const children = item.content || [];
    const instructionNodes = children.filter((child) => child.type === "paragraph");
    const imageNodes = children.filter((child) => child.type === "assetBlock");
    const unknownNodes = children.filter((child) => !["paragraph", "assetBlock"].includes(child.type));
    if (instructionNodes.length !== 1) {
      issues.push({ code: "ambiguous_step_instruction", path: itemPath, message: "Each step must contain exactly one instruction paragraph." });
    }
    if (imageNodes.length > 1) {
      issues.push({ code: "ambiguous_step_images", path: itemPath, message: "Each step may contain at most one image." });
    }
    if (unknownNodes.length) {
      issues.push({ code: "unsupported_step_content", path: itemPath, message: "This step contains content outside the ordered-steps-v1 contract." });
    }
    const instruction = instructionNodes[0];
    if (instruction) {
      const richText = richTextDocument([instruction], [`${itemPath}.content[${children.indexOf(instruction)}]`]);
      issues.push(...richText.issues);
      rows.push({
        component: "BodyText",
        source_uid: null,
        fields: { ArticleText: richText.value },
      });
    }
    const image = imageNodes[0];
    if (image) {
      const imagePath = `${itemPath}.content[${children.indexOf(image)}]`;
      const mappedImage = imageProposal(image, imagePath, documentId);
      const instanceId = mappedImage.proposal.local_instance_id;
      if (instanceId && seenInstances.has(instanceId)) {
        issues.push({ code: "duplicate_nested_identity", path: imagePath, message: "A nested image identity is repeated within Structured Steps." });
      }
      if (instanceId) seenInstances.add(instanceId);
      issues.push(...mappedImage.issues);
      rows.push(mappedImage.proposal);
    }
  });

  return {
    proposal: {
      local_key: localKey(documentId, path, "StepByStepGrid"),
      component: "StepByStepGrid",
      source_uid: null,
      source_group: node.attrs?.sourceGroup || null,
      contract: "ordered-steps-v1",
      fields: { rows },
    },
    issues,
  };
};

const targetComponentCounts = (blocks) => {
  const counts = {};
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (typeof value.component === "string") counts[value.component] = (counts[value.component] || 0) + 1;
    Object.values(value).forEach(visit);
  };
  blocks.forEach(visit);
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
};

const issueRecord = (node, path, issue) => ({
  path,
  node_type: node?.type || "unknown",
  status: "needs_attention",
  target_component: null,
  source_preview: articlePlainText(node).slice(0, 120),
  issue,
});

export const compileArticlePackage = ({
  documentId,
  entryMode,
  title,
  breadcrumb,
  kicker,
  meta,
  editorJSON,
  source = {},
  protectedSourceBaseline = null,
}) => {
  const normalizedDocumentId = String(documentId || "draft");
  const doc = editorJSON && editorJSON.type === "doc"
    ? JSON.parse(JSON.stringify(editorJSON))
    : { type: "doc", content: [] };
  const blocks = [];
  const mappings = [];
  const blockers = [];
  const macroReceipts = [];
  const sourcePreservation = [];
  const baselineManagedSources = new Map();
  const baselineManagedComponents = new Map();
  const matchedBaselineManagedIds = new Set();
  if (protectedSourceBaseline?.immutable === true && protectedSourceBaseline.document?.type === "doc") {
    for (const [baselineIndex, baselineNode] of (protectedSourceBaseline.document.content || []).entries()) {
      if (baselineNode?.type !== "managedBlock") continue;
      const baselineManagedId = String(baselineNode.attrs?.managedId || "").trim();
      if (!baselineManagedId) {
        const baselinePath = `protectedSourceBaseline.document.content[${baselineIndex}]`;
        const hasRawSource = baselineNode.attrs?.rawSource !== undefined
          && baselineNode.attrs?.rawSource !== null;
        const baselineRawSource = hasRawSource ? String(baselineNode.attrs.rawSource) : "";
        sourcePreservation.push({
          managed_id: null,
          source_component: String(baselineNode.attrs?.sourceComponent || "") || null,
          source_path: baselinePath,
          original_fingerprint: hasRawSource ? contentFingerprint(baselineRawSource) : null,
          current_fingerprint: null,
          byte_identical: null,
          byte_length: 0,
          raw_bytes_location: "authoritative bytes: unidentified immutable revision baseline; current managed block cannot be matched; raw bytes omitted from target proposal",
        });
        blockers.push({
          code: "protected_integrity_unchecked",
          path: baselinePath,
          message: "A protected baseline entry is missing its managed identity, so source preservation cannot be verified.",
        });
        continue;
      }
      if (baselineManagedSources.has(baselineManagedId)) {
        baselineManagedSources.set(baselineManagedId, null);
        baselineManagedComponents.set(baselineManagedId, null);
        continue;
      }
      const hasRawSource = baselineNode.attrs?.rawSource !== undefined
        && baselineNode.attrs?.rawSource !== null;
      baselineManagedSources.set(baselineManagedId, hasRawSource
        ? String(baselineNode.attrs.rawSource)
        : null);
      baselineManagedComponents.set(
        baselineManagedId,
        String(baselineNode.attrs?.sourceComponent || "") || null,
      );
    }
  }
  let bodyBuffer = [];
  let bodyPaths = [];

  const flushBody = () => {
    if (!bodyBuffer.length) return;
    const richText = richTextDocument(bodyBuffer, bodyPaths);
    if (richText.issues.length) {
      bodyBuffer.forEach((node, index) => {
        const matching = richText.issues.filter((issue) => issue.path.startsWith(bodyPaths[index]));
        const issues = matching.length ? matching : [{ code: "unsupported_body_text", path: bodyPaths[index], message: "This prose unit needs attention." }];
        issues.forEach((issue) => blockers.push(issue));
        mappings.push(issueRecord(node, bodyPaths[index], issues[0]));
      });
    } else {
      const rangePath = bodyPaths.length === 1 ? bodyPaths[0] : `${bodyPaths[0]}…${bodyPaths.at(-1)}`;
      blocks.push({
        local_key: localKey(normalizedDocumentId, rangePath, "BodyText"),
        component: "BodyText",
        source_uids: [],
        fields: { ArticleText: richText.value },
      });
      mappings.push({
        paths: [...bodyPaths],
        node_type: "prose_run",
        status: "mapped",
        target_component: "BodyText",
        source_preview: bodyBuffer.map(articlePlainText).join(" ").slice(0, 120),
      });
    }
    bodyBuffer = [];
    bodyPaths = [];
  };

  const templateGuidanceParagraph = (node) => node?.type === "paragraph" && node.attrs?.templateGuidance === true;
  const omitTemplateGuidance = (node) => {
    if (templateGuidanceParagraph(node)) return null;
    if (!Array.isArray(node?.content)) return node;
    let changed = false;
    const content = [];
    for (const child of node.content) {
      const next = omitTemplateGuidance(child);
      if (next !== child) changed = true;
      if (next) content.push(next);
    }
    if (!changed) return node;
    if (node.type === "listItem" && !content.length) return null;
    if ((node.type === "bulletList" || node.type === "orderedList") && !content.length) return null;
    return { ...node, content };
  };
  const guidanceExcludedPaths = [];
  const collectGuidancePaths = (node, path) => {
    if (templateGuidanceParagraph(node)) guidanceExcludedPaths.push(path);
    (node.content || []).forEach((child, index) => collectGuidancePaths(child, `${path}.content[${index}]`));
  };
  (doc.content || []).forEach((node, index) => collectGuidancePaths(node, pathFor(index)));
  const excludeGuidance = (node, path) => {
    mappings.push({
      path,
      node_type: node.type,
      status: "excluded",
      target_component: null,
      source_preview: "template guidance",
    });
  };

  (doc.content || []).forEach((node, index) => {
    const path = pathFor(index);
    const isList = node.type === "bulletList" || node.type === "orderedList";
    const exportNode = node.type === "paragraph" || isList ? omitTemplateGuidance(node) : node;
    if ((node.type === "paragraph" || isList) && !exportNode) {
      excludeGuidance(node, path);
      return;
    }
    const isStructuredSteps = node.type === "orderedList" && Boolean(node.attrs?.sourceGroup);
    if (["paragraph", "bulletList", "orderedList", "hardBreak"].includes(node.type) && !isStructuredSteps) {
      bodyBuffer.push(exportNode);
      bodyPaths.push(path);
      return;
    }
    flushBody();

    if (node.type === "heading" && [2, 3].includes(Number(node.attrs?.level))) {
      const component = Number(node.attrs.level) === 2 ? "SectionTitle" : "H3SubSectionTitle";
      const headingTitle = articlePlainText(node);
      if (!headingTitle) blockers.push({ code: "empty_heading", path, message: "A heading cannot be empty." });
      blocks.push({
        local_key: localKey(normalizedDocumentId, path, component),
        component,
        source_uid: null,
        stable_anchor: node.attrs?.stableAnchor || null,
        fields: { Title: headingTitle },
      });
      mappings.push({ path, node_type: "heading", status: headingTitle ? "mapped" : "needs_attention", target_component: component, source_preview: headingTitle });
      return;
    }

    if (node.type === "assetBlock") {
      const result = imageProposal(node, path, normalizedDocumentId);
      blocks.push(result.proposal);
      blockers.push(...result.issues);
      mappings.push({ path, node_type: node.type, status: result.issues.length ? "needs_attention" : "mapped", target_component: "ImageField", source_preview: node.attrs?.title || "Image" });
      return;
    }

    if (node.type === "patternBlock") {
      const patternType = canonicalPatternType(String(node.attrs?.patternType || "note"));
      const result = isMacroLibraryPattern(patternType)
        ? macroPatternProposal(node, path, normalizedDocumentId)
        : patternType === "summary-with-steps" && Number(node.attrs?.definitionVersion) === 6
          ? howToPatternProposal(node, path, normalizedDocumentId)
        : calloutKinds.has(patternType)
        ? calloutProposal(node, path, normalizedDocumentId)
        : unresolvedPatternProposal(node, path, normalizedDocumentId);
      blocks.push(result.proposal);
      blockers.push(...result.issues);
      if (result.receipt) macroReceipts.push(result.receipt);
      const targetComponent = calloutKinds.has(patternType)
        ? "BlockQuote"
        : patternType === "summary-with-steps" && Number(node.attrs?.definitionVersion) === 6
          ? "ExpandingBlockQuote"
        : patternType === "faq-group"
          ? "AccordionMenu"
          : patternType === "expandable-answer"
            ? "ExpandingBlockQuote"
        : null;
      mappings.push({
        path,
        node_type: node.type,
        status: result.issues.length
          ? "needs_attention"
          : isMacroLibraryPattern(patternType)
            ? "preserved"
            : "mapped",
        target_component: targetComponent,
        source_preview: patternType === "step-by-step"
          ? `${parsePatternData(node.attrs?.patternData).steps?.length || 0} steps`
          : patternType === "summary-card"
            ? String(parsePatternData(node.attrs?.patternData).heading || "Summary card").slice(0, 120)
          : patternType === "summary-with-steps"
            ? `${parsePatternData(node.attrs?.patternData).summaryCards?.length || 0} summary cards + ${parsePatternData(node.attrs?.patternData).steps?.length || 0} steps`
          : patternType === "expandable-detail"
            ? String(parsePatternData(node.attrs?.patternData).title || "Expandable detail").slice(0, 120)
          : patternType === "expandable-answer"
            ? String(parsePatternData(node.attrs?.patternData).collapsedAnswer || "Expandable answer").slice(0, 120)
            : String(node.attrs?.message || "").slice(0, 120),
      });
      return;
    }

    if (isStructuredSteps) {
      const result = structuredStepsProposal(exportNode, path, normalizedDocumentId);
      blocks.push(result.proposal);
      blockers.push(...result.issues);
      mappings.push({ path, node_type: node.type, status: result.issues.length ? "needs_attention" : "mapped", target_component: "StepByStepGrid", source_preview: `${(exportNode.content || []).length} steps` });
      return;
    }

    if (node.type === "managedBlock") {
      const managedId = String(node.attrs?.managedId || "").trim();
      const hasRawSource = node.attrs?.rawSource !== undefined && node.attrs?.rawSource !== null;
      const rawSource = hasRawSource ? String(node.attrs.rawSource) : "";
      const baselineRawSource = managedId ? baselineManagedSources.get(managedId) : null;
      if (managedId && baselineManagedSources.has(managedId)) matchedBaselineManagedIds.add(managedId);
      const hasBaselineRawSource = typeof baselineRawSource === "string";
      const byteIdentical = hasRawSource && hasBaselineRawSource
        ? rawSource === baselineRawSource
        : null;
      const preservation = {
        managed_id: managedId || null,
        source_component: String(node.attrs?.sourceComponent || "") || null,
        source_path: path,
        original_fingerprint: hasBaselineRawSource ? contentFingerprint(baselineRawSource) : null,
        current_fingerprint: hasRawSource ? contentFingerprint(rawSource) : null,
        byte_identical: byteIdentical,
        byte_length: new TextEncoder().encode(rawSource).length,
        raw_bytes_location: "current bytes: document.value managedBlock attrs; authoritative bytes: immutable revision baseline; both omitted from target proposal",
      };
      sourcePreservation.push(preservation);
      if (!managedId) blockers.push({ code: "missing_managed_identity", path, message: "Managed content is missing its protected identity." });
      if (byteIdentical === false) {
        blockers.push({
          code: "protected_source_drift",
          path,
          message: `${managedId || "Protected content"} no longer matches the immutable raw-source baseline.`,
        });
      } else if (byteIdentical === null) {
        blockers.push({
          code: "protected_integrity_unchecked",
          path,
          message: `${managedId || "Protected content"} cannot be verified because its immutable raw-source baseline or current raw source is unavailable.`,
        });
      }
      blocks.push({
        local_key: localKey(normalizedDocumentId, path, "managed"),
        kind: "managed_reference",
        managed_id: managedId || null,
        source_component: preservation.source_component,
        preservation,
        explicit_boundary: "Raw source bytes stay only in the browser-local Tiptap document; this is not a CMS transport.",
      });
      mappings.push({ path, node_type: node.type, status: managedId && byteIdentical === true ? "preserved" : "needs_attention", target_component: null, source_preview: String(node.attrs?.title || "Managed content") });
      return;
    }

    const issue = {
      code: "unsupported_top_level_node",
      path,
      message: `The ${node.type || "unknown"} node has no approved export mapping. It remains in the Tiptap document.`,
    };
    blockers.push(issue);
    mappings.push(issueRecord(node, path, issue));
  });
  flushBody();

  for (const [managedId, baselineRawSource] of baselineManagedSources) {
    if (matchedBaselineManagedIds.has(managedId)) continue;
    const path = "document.value.content";
    sourcePreservation.push({
      managed_id: managedId,
      source_component: baselineManagedComponents.get(managedId) || null,
      source_path: path,
      original_fingerprint: typeof baselineRawSource === "string" ? contentFingerprint(baselineRawSource) : null,
      current_fingerprint: null,
      byte_identical: false,
      byte_length: 0,
      raw_bytes_location: "authoritative bytes: immutable revision baseline; current managed block is missing; raw bytes omitted from target proposal",
    });
    blockers.push({
      code: "protected_source_drift",
      path,
      message: `${managedId} is present in the immutable raw-source baseline but missing from the current document.`,
    });
  }

  const normalizedTitle = String(title || "").replace(/\s+/gu, " ").trim();
  if (!normalizedTitle) blockers.unshift({ code: "missing_article_title", path: "article.title", message: "Add an article title before downloading the handoff." });

  const sourceUnitWeight = (item) => Array.isArray(item.paths) ? item.paths.length : 1;
  const mapped = mappings.filter((item) => item.status === "mapped").reduce((total, item) => total + sourceUnitWeight(item), 0);
  const preserved = mappings.filter((item) => item.status === "preserved").reduce((total, item) => total + sourceUnitWeight(item), 0);
  const needsAttention = mappings.filter((item) => item.status === "needs_attention").reduce((total, item) => total + sourceUnitWeight(item), 0);
  const excluded = mappings.filter((item) => item.status === "excluded").reduce((total, item) => total + sourceUnitWeight(item), 0);
  const accounted = mapped + preserved + needsAttention + excluded;
  const macroValidationFailed = macroReceipts.some((receipt) => !receipt.validation.valid);
  const sourcePreservationDrifted = sourcePreservation.some((record) => record.byte_identical === false);
  const sourcePreservationUnavailable = sourcePreservation.some(
    (record) => record.byte_identical !== true && record.byte_identical !== false,
  );
  const localValidationStatus = macroValidationFailed || sourcePreservationDrifted
    ? "needs_attention"
    : sourcePreservationUnavailable
      ? "unavailable"
      : "valid";
  if (accounted !== (doc.content || []).length) {
    blockers.push({
      code: "incomplete_mapping_receipt",
      path: "document.value.content",
      message: `The receipt accounts for ${accounted} of ${(doc.content || []).length} top-level source units.`,
    });
  }
  const packageBody = {
    schema_version: ARTICLE_FORGE_PACKAGE_VERSION,
    effect: "download-only",
    capability_manifest: ARTICLE_FORGE_CAPABILITIES,
    article: {
      local_document_id: normalizedDocumentId,
      entry_mode: entryMode || normalizedDocumentId,
      title: normalizedTitle,
      breadcrumb: String(breadcrumb || ""),
      kicker: String(kicker || ""),
      meta: String(meta || ""),
    },
    source: {
      kind: source.kind || "prototype-fixture",
      storyblok_article_uid: source.storyblok_article_uid || null,
      has_storyblok_envelope: Boolean(source.has_storyblok_envelope),
    },
    document: {
      format: "tiptap-json",
      editor_version: "3.35.1",
      value: doc,
    },
    target_proposal: {
      format: "storyblok-shaped-proposal",
      import_ready: false,
      blocks,
    },
    mapping_receipt: {
      summary: {
        source_units: (doc.content || []).length,
        accounted_source_units: accounted,
        mapped_units: mapped,
        preserved_units: preserved,
        needs_attention_units: needsAttention,
        ...(excluded ? { excluded_units: excluded } : {}),
        target_components: targetComponentCounts(blocks),
      },
      mappings,
    },
    local_change_receipt: {
      schema_version: ARTICLE_FORGE_LOCAL_RECEIPT_VERSION,
      effect: "local-inspection-only",
      article_identity: {
        local_document_id: normalizedDocumentId,
        title: normalizedTitle,
        storyblok_article_uid: source.storyblok_article_uid || null,
      },
      pattern_instances: macroReceipts,
      validation: {
        status: localValidationStatus,
        reason: localValidationStatus === "unavailable"
          ? "source_preservation_baseline_unavailable"
          : null,
        valid_instance_count: macroReceipts.filter((receipt) => receipt.validation.valid).length,
        instance_count: macroReceipts.length,
      },
      stale_pattern_warnings: macroReceipts
        .filter((receipt) => receipt.stale_version.stale)
        .map((receipt) => ({
          instance_id: receipt.instance_id,
          definition_id: receipt.definition_id,
          inserted_version: receipt.stale_version.insertedVersion,
          current_version: receipt.stale_version.currentVersion,
          changes: receipt.stale_version.changes,
          propagation: "none",
        })),
      blocks_added: macroReceipts
        .filter((receipt) => receipt.provenance.fixtureInitial !== true)
        .map((receipt) => ({
          instance_id: receipt.instance_id,
          definition_id: receipt.definition_id,
          definition_version: receipt.definition_version,
        })),
      source_blocks_preserved: sourcePreservation,
      component_mapping_evidence: [...new Map(
        macroReceipts.flatMap((receipt) => receipt.component_mapping.componentNames.map((component) => [
          `${receipt.definition_id}:${component}`,
          {
            definition_id: receipt.definition_id,
            component,
            status: receipt.component_mapping.status,
            fields_verified: receipt.component_mapping.fieldsVerified,
          },
        ])),
      ).values()],
      approval_requirement: "A separate governed approval is required before any Storyblok operation. This local receipt creates no approval record.",
      dry_run: true,
      publish: false,
      storyblok_operation_occurred: false,
      external_operations: [],
      explicit_statement: "No Storyblok read, write, publication, authentication, or other CMS operation occurred.",
      write_eligibility: {
        storyblok: "not_eligible",
        publication: "not_eligible",
        external: "not_eligible",
      },
    },
    review: {
      status: blockers.length ? "needs_attention" : "ready_for_handoff",
      blockers,
      warnings: [],
    },
    ...(guidanceExcludedPaths.length ? {
      template_guidance_excluded: {
        count: guidanceExcludedPaths.length,
        paths: guidanceExcludedPaths,
        message: `Left ${guidanceExcludedPaths.length} template guidance ${guidanceExcludedPaths.length === 1 ? "block" : "blocks"} out of the export.`,
      },
    } : {}),
    write_eligibility: {
      storyblok: "not_eligible",
      reason: "This slice creates a local deterministic handoff and has no CMS client, credentials, source envelope, or write path.",
    },
  };

  return {
    ...packageBody,
    content_fingerprint: {
      algorithm: "fnv1a32-non-security",
      value: contentFingerprint(packageBody),
    },
  };
};

export const serializeArticlePackage = (articlePackage) => `${JSON.stringify(sortedValue(articlePackage), null, 2)}\n`;

export const articlePackageFilename = (articlePackage) => {
  const slug = String(articlePackage?.article?.title || articlePackage?.article?.local_document_id || "untitled-article")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, 72) || "untitled-article";
  return `article-forge-${slug}-v1.json`;
};
