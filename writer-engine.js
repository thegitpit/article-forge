import { Editor, Extension, Node as TiptapNode } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { contentFingerprint } from "./article-package.js";
import {
  canonicalPatternType,
  isMacroLibraryPattern,
  macroDefinitionAtVersion,
  macroStructureFingerprint,
  patternDefinition,
  patternStructureFingerprint,
  patternTypeLabel,
  WRITER_PATTERN_INSERTION_ORIGINS,
} from "./section-editor/pattern-definitions.js";

let generatedNodeCounter = 1;

const nodeId = (prefix) => {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  const id = `${prefix}-${Date.now()}-${generatedNodeCounter}`;
  generatedNodeCounter += 1;
  return id;
};

const derivedNodeId = (prefix, signature, occurrences) => {
  const fingerprint = contentFingerprint(signature).replace(/^fnv1a32-/u, "");
  const occurrence = (occurrences.get(fingerprint) || 0) + 1;
  occurrences.set(fingerprint, occurrence);
  return `${prefix}-fixture-${fingerprint}-${occurrence}`;
};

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

const patternDataJSON = (value) => JSON.stringify(parsePatternData(value));

const insertionOriginValues = new Set(Object.values(WRITER_PATTERN_INSERTION_ORIGINS));
const normalizedInsertionOrigin = (
  value,
  fallback = WRITER_PATTERN_INSERTION_ORIGINS.compatibilityBackfill,
) => insertionOriginValues.has(value) ? value : fallback;

const normalizePatternProvenance = (value, fallbackOrigin) => {
  const provenance = parsePatternData(value);
  return {
    ...provenance,
    insertion_origin: normalizedInsertionOrigin(provenance.insertion_origin, fallbackOrigin),
  };
};

const patternContractDefinition = (type, version = null) => {
  if (!isMacroLibraryPattern(type)) return patternDefinition(type);
  return macroDefinitionAtVersion(type, version) || patternDefinition(type);
};

export const backfillWriterDefinitionReceipts = (documentJSON) => {
  if (!documentJSON || typeof documentJSON !== "object") return documentJSON;
  const visit = (node) => {
    if (!node || typeof node !== "object") return node;
    const next = { ...node };
    if (node.type === "patternBlock") {
      const attrs = { ...node.attrs };
      const type = String(attrs.patternType || "note");
      const definition = patternDefinition(type)?.definition;
      if (!attrs.definitionId && definition?.id) attrs.definitionId = definition.id;
      if (!attrs.definitionVersion && definition?.version) attrs.definitionVersion = definition.version;
      if (!attrs.patternStructure) {
        attrs.patternStructure = isMacroLibraryPattern(type)
          ? macroStructureFingerprint(type, attrs.definitionVersion)
          : patternStructureFingerprint(type, parsePatternData(attrs.patternData));
      }
      if (isMacroLibraryPattern(type)) {
        const contract = patternContractDefinition(type, attrs.definitionVersion);
        if (!attrs.lockedPaths) attrs.lockedPaths = JSON.stringify(contract?.lockedPaths || []);
        if (!attrs.editablePaths) attrs.editablePaths = JSON.stringify(contract?.editablePaths || []);
        if (!attrs.insertedAt) attrs.insertedAt = "legacy://insertion-time-unavailable";
        if (!attrs.provenance) {
          attrs.provenance = JSON.stringify({
            mode: "compatibility-backfill",
            source: "legacy-browser-local-draft",
            propagation: "none",
            insertedFromVersion: Number(attrs.definitionVersion) || attrs.definitionVersion || null,
            explicitLocalUpdates: [],
            ...(contract?.mapping?.source ? { definitionSource: contract.mapping.source } : {}),
          });
        }
      }
      attrs.provenance = JSON.stringify(normalizePatternProvenance(
        attrs.provenance,
        WRITER_PATTERN_INSERTION_ORIGINS.compatibilityBackfill,
      ));
      next.attrs = attrs;
    }
    if (Array.isArray(node.content)) next.content = node.content.map(visit);
    return next;
  };
  return visit(documentJSON);
};

const assetBlock = (assetById) => TiptapNode.create({
  name: "assetBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      instanceId: {
        default: null,
        parseHTML: (element) => element.dataset.instanceId || null,
      },
      assetId: {
        default: null,
        parseHTML: (element) => element.dataset.assetId || null,
      },
      src: {
        default: "",
        parseHTML: (element) => element.querySelector("img")?.getAttribute("src") || "",
      },
      alt: {
        default: "",
        parseHTML: (element) => element.querySelector("img")?.getAttribute("alt") || "",
      },
      title: {
        default: "Image",
        parseHTML: (element) => element.dataset.assetTitle || element.querySelector("figcaption")?.textContent || "Image",
      },
      width: {
        default: "50",
        parseHTML: (element) => element.dataset.imageWidth || "50",
      },
      crop: {
        default: "original",
        parseHTML: (element) => element.dataset.crop || "original",
      },
      focal: {
        default: "center",
        parseHTML: (element) => element.dataset.focal || "center",
      },
      wrap: {
        default: "none",
        parseHTML: (element) => element.dataset.wrap || "none",
      },
      localStaged: {
        default: false,
        parseHTML: (element) => element.dataset.localStagedImage != null,
      },
      contentHash: {
        default: null,
        parseHTML: (element) => element.dataset.localStagedImage || null,
      },
    };
  },

  parseHTML() {
    return [{ tag: "figure[data-af-asset]" }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const asset = assetById(attrs.assetId) || {};
    const title = asset.title || attrs.title || "Image";
    const src = asset.src || attrs.src || "";
    const alt = attrs.localStaged === true ? attrs.alt || "" : typeof asset.alt === "string" ? asset.alt : attrs.alt || "";
    const instanceId = attrs.instanceId || nodeId("asset");
    const caption = alt ? `${title} · ${attrs.localStaged ? "browser-local" : "asset-owned"} alt text` : `${title} · missing asset alt text`;
    return [
      "figure",
      {
        class: "writer-asset",
        "data-af-asset": "",
        "data-image-block": "",
        "data-instance-id": instanceId,
        "data-asset-id": attrs.assetId || "",
        "data-asset-title": title,
        "data-image-width": String(attrs.width || "50"),
        "data-crop": attrs.crop || "original",
        "data-focal": attrs.focal || "center",
        "data-wrap": attrs.wrap || "none",
        "data-missing-alt": alt ? "false" : "true",
        ...(asset.localStaged || attrs.localStaged
          ? { "data-local-staged-image": attrs.contentHash || asset.contentHash || "true" }
          : {}),
        contenteditable: "false",
      },
      ["span", { class: "writer-asset__type" }, "Image"],
      ["img", { "data-asset-image": "", src, alt }],
      ["figcaption", {}, caption],
      [
        "button",
        {
          type: "button",
          class: "image-resize-handle",
          "data-resize-handle": "",
          "aria-label": "Resize image. Use left and right arrow keys or drag.",
          title: "Drag to resize · arrow keys snap between sizes",
          tabindex: "0",
        },
        "Resize",
      ],
    ];
  },
});

const patternBlock = (assetById, allowPatternStructureEditing = false) => TiptapNode.create({
  name: "patternBlock",
  group: "block",
  atom: true,
  draggable: false,
  selectable: true,

  addAttributes() {
    return {
      instanceId: {
        default: null,
        parseHTML: (element) => element.dataset.instanceId || null,
      },
      patternType: {
        default: "note",
        parseHTML: (element) => element.dataset.patternType || "note",
      },
      message: {
        default: "",
        parseHTML: (element) => element.dataset.message || element.querySelector("p")?.textContent || "",
      },
      patternData: {
        default: "{}",
        parseHTML: (element) => element.dataset.patternData || "{}",
      },
      definitionId: {
        default: null,
        parseHTML: (element) => element.dataset.patternDefinitionId || null,
      },
      definitionVersion: {
        default: null,
        parseHTML: (element) => element.dataset.patternDefinitionVersion || null,
      },
      patternStructure: {
        default: null,
        parseHTML: (element) => element.dataset.patternStructure || null,
      },
      lockedPaths: {
        default: "[]",
        parseHTML: (element) => element.dataset.patternLockedPaths || "[]",
      },
      editablePaths: {
        default: "[]",
        parseHTML: (element) => element.dataset.patternEditablePaths || "[]",
      },
      insertedAt: {
        default: null,
        parseHTML: (element) => element.dataset.patternInsertedAt || null,
      },
      provenance: {
        default: "{}",
        parseHTML: (element) => element.dataset.patternProvenance || "{}",
      },
    };
  },

  parseHTML() {
    return [{ tag: "aside[data-af-pattern]" }];
  },

  renderHTML({ node }) {
    const type = String(node.attrs.patternType || "note");
    const label = patternTypeLabel(type);
    const data = parsePatternData(node.attrs.patternData);
    const definitionEntry = patternContractDefinition(type, node.attrs.definitionVersion);
    const definition = definitionEntry?.definition;
    const structure = node.attrs.patternStructure || patternStructureFingerprint(type, data);
    const sharedAttributes = {
      class: `writer-pattern writer-pattern--${canonicalPatternType(type)}${type === "expandable-answer" ? " writer-pattern--faq-group" : ""}`,
      "data-af-pattern": "",
      "data-pattern": type,
      "data-pattern-type": type,
      "data-instance-id": node.attrs.instanceId || nodeId("pattern"),
      "data-message": node.attrs.message || "",
      "data-pattern-data": patternDataJSON(data),
      "data-pattern-definition-id": node.attrs.definitionId || definition?.id || "",
      "data-pattern-definition-version": node.attrs.definitionVersion || definition?.version || "",
      "data-pattern-structure": structure,
      "data-pattern-locked-paths": node.attrs.lockedPaths || JSON.stringify(definitionEntry?.lockedPaths || []),
      "data-pattern-editable-paths": node.attrs.editablePaths || JSON.stringify(definitionEntry?.editablePaths || []),
      "data-pattern-inserted-at": node.attrs.insertedAt || "legacy://insertion-time-unavailable",
      "data-pattern-provenance": node.attrs.provenance || "{}",
      "data-pattern-structure-owner": "editor",
      "data-pattern-value-owner": "writer",
      contenteditable: "false",
    };

    if (type === "quick-answer") {
      const contract = definitionEntry?.structure || {};
      const summary = String(contract.summaryTemplate || "{{featureName}} helps you {{readerOutcome}}.")
        .replaceAll("{{featureName}}", String(data.featureName || ""))
        .replaceAll("{{readerOutcome}}", String(data.readerOutcome || ""));
      const bullets = [data.readerOutcome, data.importantLimit].filter(Boolean).map((value) => ["li", {}, String(value)]);
      return [
        "aside",
        sharedAttributes,
        ["div", { class: "writer-pattern__section-tools" }, ["span", {}, `${label} · v${node.attrs.definitionVersion || definition?.version || "?"}`]],
        [
          "div",
          { class: "writer-pattern__copy writer-pattern__quick-answer" },
          ["strong", {}, contract.heading || "Quick answer"],
          ["p", {}, summary],
          ["ul", {}, ...bullets],
        ],
        ["button", { type: "button", "data-edit-pattern": "", tabindex: "0" }, "Edit quick answer"],
      ];
    }

    if (type === "faq-group") {
      const entries = Array.isArray(data.entries) && data.entries.length
        ? data.entries
        : [{ question: "", answer: "" }];
      return [
        "aside",
        sharedAttributes,
        ["div", { class: "writer-pattern__section-tools" }, ["span", {}, `${label} · v${node.attrs.definitionVersion || definition?.version || "?"}`]],
        [
          "div",
          { class: "writer-pattern__copy writer-pattern__faq" },
          ...entries.map((entry, index) => [
            "details",
            { open: index === 0 ? "" : undefined },
            ["summary", {}, String(entry?.question || `Question ${index + 1}`)],
            ["p", {}, String(entry?.answer || "Answer required")],
          ]),
        ],
        ["button", { type: "button", "data-edit-pattern": "", tabindex: "0" }, "Edit FAQ group"],
      ];
    }

    if (type === "navigation-procedure") {
      const steps = [
        `Open ${data.startingArea || "the starting area"}.`,
        `Choose ${data.destination || "the destination"}.`,
        String(data.action || "Complete the action."),
      ];
      return [
        "aside",
        sharedAttributes,
        ["div", { class: "writer-pattern__section-tools" }, ["span", {}, `${label} · v${node.attrs.definitionVersion || definition?.version || "?"}`]],
        [
          "div",
          { class: "writer-pattern__copy writer-pattern__navigation" },
          ["strong", {}, definitionEntry?.structure?.heading || "Navigate there"],
          ["ol", { class: "writer-pattern__steps" }, ...steps.map((step) => ["li", {}, step])],
          ...(data.screenshot ? [["p", { class: "writer-pattern__summary" }, `Screenshot: ${data.screenshot}`]] : []),
          ...(data.relatedArticle ? [["p", { class: "writer-pattern__summary" }, `Related article: ${data.relatedArticle}`]] : []),
        ],
        ["button", { type: "button", "data-edit-pattern": "", tabindex: "0" }, "Edit navigation procedure"],
      ];
    }

    if (type === "expandable-answer") {
      const contract = definitionEntry?.structure || {};
      const imageReference = String(data.supportingImage || "Supporting image required");
      return [
        "aside",
        sharedAttributes,
        ["div", { class: "writer-pattern__section-tools" }, ["span", {}, `${label} · v${node.attrs.definitionVersion || definition?.version || "?"}`]],
        [
          "div",
          { class: "writer-pattern__copy writer-pattern__faq" },
          ["p", { class: "writer-pattern__summary" }, String(data.collapsedAnswer || "Add the concise collapsed answer.")],
          [
            "details",
            {},
            ["summary", {}, contract.behavior?.expandButtonCopy || "Click to expand"],
            [
              "div",
              { class: "pattern-block__summary-card" },
              [
                "div",
                {},
                ["p", {}, String(data.expandedLead || "Add expanded point 1.")],
                ["p", {}, String(data.expandedSupport || "Add expanded point 2.")],
              ],
              ["div", { class: "pattern-block__media-placeholder", role: "img", "aria-label": `Supporting image reference: ${imageReference}` }, imageReference],
            ],
          ],
        ],
        ["button", { type: "button", "data-edit-pattern": "", tabindex: "0" }, "Edit expandable answer"],
      ];
    }

    if (type === "summary-with-steps") {
      const governedHowTo = Number(node.attrs.definitionVersion || definition?.version) === 6;
      const summaryCards = Array.isArray(data.summaryCards) && data.summaryCards.length
        ? data.summaryCards.slice(0, governedHowTo ? 1 : 2)
        : [{ heading: "Quick summary", body: "Add a short overview." }];
      const steps = Array.isArray(data.steps) && data.steps.length
        ? data.steps
        : governedHowTo
          ? [{ instruction: "" }, { instruction: "" }]
          : [{ instruction: "Add an instruction." }];
      const summaryCardNodes = summaryCards.map((card, index) => {
        const asset = assetById(card?.assetId) || {};
        const imageAction = asset.src ? "Change image" : "Add image";
        const media = [
          "button",
          {
            type: "button",
            class: asset.src ? "writer-pattern__inline-media has-image" : "writer-pattern__inline-media",
            "data-pattern-inline-media": "summary",
            "data-pattern-index": String(index),
            "aria-label": `${imageAction} for summary ${index + 1} (optional)`,
          },
          ...(asset.src ? [["img", { src: asset.src, alt: asset.alt || "" }]] : []),
          ["span", {}, imageAction],
        ];
        return [
          "div",
          {
            class: "writer-pattern__summary-card writer-pattern__inline-card",
            "data-pattern-summary-card": "",
            "data-asset-id": card?.assetId || "",
          },
          [
            "div",
            { class: "writer-pattern__summary-copy" },
            [
              "strong",
              {
                "data-pattern-inline-field": "summary-heading",
                "data-placeholder": "Quick summary",
                contenteditable: "true",
                spellcheck: "true",
                tabindex: "0",
                ...(governedHowTo ? { "aria-required": "true", "data-required": "true" } : {}),
              },
              String(card?.heading || ""),
            ],
            ...(governedHowTo ? [["span", { class: "writer-pattern__field-requirement" }, "Required"]] : []),
            [
              "p",
              {
                "data-pattern-inline-field": "summary-body",
                "data-placeholder": "Add a short overview.",
                contenteditable: "true",
                spellcheck: "true",
                tabindex: "0",
                ...(governedHowTo ? { "aria-required": "true", "data-required": "true" } : {}),
              },
              String(card?.body || ""),
            ],
            ...(governedHowTo ? [["span", { class: "writer-pattern__field-requirement" }, "Required"]] : []),
          ],
          media,
          ...(allowPatternStructureEditing && summaryCards.length > 1
            ? [[
                "button",
                {
                  type: "button",
                  class: "writer-pattern__inline-remove",
                  "data-pattern-remove-summary": String(index),
                  "aria-label": `Remove summary ${index + 1}`,
                },
                "Remove",
              ]]
            : []),
        ];
      });
      const stepNodes = steps.map((step, index) => {
        const stepAsset = assetById(step?.assetId) || {};
        const imageAction = stepAsset.src ? "Change image" : "Add image";
        return [
          "li",
          { "data-pattern-step": "", "data-asset-id": step?.assetId || "" },
          [
            "span",
            {
              "data-pattern-inline-field": "step-instruction",
              "data-placeholder": "Add an instruction.",
              contenteditable: "true",
              spellcheck: "true",
              tabindex: "0",
              ...(governedHowTo ? { "aria-required": "true", "data-required": "true" } : {}),
            },
            String(step?.instruction || ""),
          ],
          ...(governedHowTo ? [["span", { class: "writer-pattern__field-requirement" }, "Required"]] : []),
          [
            "button",
            {
              type: "button",
              class: stepAsset.src ? "writer-pattern__inline-media writer-pattern__inline-step-media has-image" : "writer-pattern__inline-media writer-pattern__inline-step-media",
              "data-pattern-inline-media": "step",
              "data-pattern-index": String(index),
              "aria-label": `${imageAction} for step ${index + 1} (optional)`,
            },
            ...(stepAsset.src ? [["img", { src: stepAsset.src, alt: stepAsset.alt || "" }]] : []),
            ["span", {}, imageAction],
          ],
          ...((allowPatternStructureEditing || governedHowTo) && steps.length > (governedHowTo ? 2 : 1)
            ? [[
                "button",
                {
                  type: "button",
                  class: "writer-pattern__inline-remove writer-pattern__inline-remove--step",
                  "data-pattern-remove-step": String(index),
                  "aria-label": `Remove step ${index + 1}`,
                },
                "Remove",
              ]]
            : []),
        ];
      });
      return [
        "aside",
        sharedAttributes,
        [
          "div",
          { class: "writer-pattern__section-tools" },
          ["span", {}, "How-to section"],
          ...(allowPatternStructureEditing ? [[
            "button",
            {
              type: "button",
              "data-edit-pattern": "",
              "aria-label": "Edit How-to section in focused editor",
            },
            "Edit section",
          ]] : []),
        ],
        [
          "div",
          { class: "writer-pattern__composite" },
          ["div", { class: "writer-pattern__summary-stack" }, ...summaryCardNodes],
          ...(!governedHowTo && allowPatternStructureEditing && summaryCards.length < 2
            ? [["button", { type: "button", class: "writer-pattern__inline-add", "data-pattern-add-summary": "" }, "+ Add another summary"]]
            : []),
          [
            "details",
            { class: "writer-pattern__details", open: "" },
            [
              "summary",
              {},
              ...(governedHowTo ? [["span", {}, "Show detailed steps"]] : [[
                "span",
                {
                  "data-pattern-inline-field": "expand-label",
                  "data-placeholder": "Show detailed steps",
                  contenteditable: "true",
                  spellcheck: "true",
                  tabindex: "0",
                },
                String(data.summary || ""),
              ]]),
            ],
            ["ol", { class: "writer-pattern__steps" }, ...stepNodes],
            ...((allowPatternStructureEditing || governedHowTo) && steps.length < (governedHowTo ? 10 : Number.POSITIVE_INFINITY)
              ? [["button", { type: "button", class: "writer-pattern__inline-add", "data-pattern-add-step": "" }, "+ Add step"]]
              : []),
          ],
        ],
      ];
    }

    if (type === "step-by-step") {
      const steps = Array.isArray(data.steps) && data.steps.length
        ? data.steps
        : [{ instruction: "", assetId: "" }];
      const stepNodes = steps.map((step, index) => {
        const stepAsset = assetById(step?.assetId) || {};
        const imageAction = stepAsset.src ? "Change image" : "Add image";
        return [
          "li",
          { "data-pattern-step": "", "data-asset-id": step?.assetId || "" },
          [
            "span",
            {
              "data-pattern-inline-field": "step-instruction",
              "data-placeholder": "Add an instruction.",
              contenteditable: "true",
              spellcheck: "true",
              tabindex: "0",
            },
            String(step?.instruction || ""),
          ],
          [
            "button",
            {
              type: "button",
              class: stepAsset.src ? "writer-pattern__inline-media writer-pattern__inline-step-media has-image" : "writer-pattern__inline-media writer-pattern__inline-step-media",
              "data-pattern-inline-media": "step",
              "data-pattern-index": String(index),
              "aria-label": `${imageAction} for step ${index + 1}`,
            },
            ...(stepAsset.src ? [["img", { src: stepAsset.src, alt: stepAsset.alt || "" }]] : []),
            ["span", {}, imageAction],
          ],
          ...(allowPatternStructureEditing && steps.length > 1
            ? [[
                "button",
                {
                  type: "button",
                  class: "writer-pattern__inline-remove writer-pattern__inline-remove--step",
                  "data-pattern-remove-step": String(index),
                  "aria-label": `Remove step ${index + 1}`,
                },
                "Remove",
              ]]
            : []),
        ];
      });
      return [
        "aside",
        sharedAttributes,
        [
          "div",
          { class: "writer-pattern__copy" },
          [
            "details",
            { class: "writer-pattern__details", open: "" },
            [
              "summary",
              {},
              [
                "span",
                {
                  "data-pattern-inline-field": "expand-label",
                  "data-placeholder": "Show detailed steps",
                  contenteditable: "true",
                  spellcheck: "true",
                  tabindex: "0",
                },
                String(data.summary || ""),
              ],
            ],
            ["ol", { class: "writer-pattern__steps" }, ...stepNodes],
            ...(allowPatternStructureEditing
              ? [["button", { type: "button", class: "writer-pattern__inline-add", "data-pattern-add-step": "" }, "+ Add step"]]
              : []),
          ],
        ],
      ];
    }

    if (type === "summary-card") {
      const asset = assetById(data.assetId) || {};
      const imageAction = asset.src ? "Change image" : "Add image";
      const media = [
        "button",
        {
          type: "button",
          class: asset.src ? "writer-pattern__inline-media has-image" : "writer-pattern__inline-media",
          "data-pattern-inline-media": "summary-card",
          "data-pattern-index": "0",
          "aria-label": `${imageAction} for summary card`,
        },
        ...(asset.src ? [["img", { src: asset.src, alt: asset.alt || "" }]] : []),
        ["span", {}, imageAction],
      ];
      return [
        "aside",
        sharedAttributes,
        [
          "div",
          { class: "writer-pattern__summary-card writer-pattern__inline-card", "data-asset-id": data.assetId || "" },
          [
            "div",
            { class: "writer-pattern__summary-copy" },
            [
              "strong",
              {
                "data-pattern-inline-field": "card-heading",
                "data-placeholder": "Quick summary",
                contenteditable: "true",
                spellcheck: "true",
                tabindex: "0",
              },
              String(data.heading || ""),
            ],
            [
              "p",
              {
                "data-pattern-inline-field": "card-body",
                "data-placeholder": "Add a short overview.",
                contenteditable: "true",
                spellcheck: "true",
                tabindex: "0",
              },
              String(data.body || ""),
            ],
          ],
          media,
        ],
      ];
    }

    if (type === "expandable-detail") {
      const variant = data.variant === "how-why" ? "how-why" : "basic";
      const title = String(data.title || "Expandable detail");
      const summary = String(data.summary || "Open for more detail.");
      return [
        "aside",
        sharedAttributes,
        ...(allowPatternStructureEditing ? [[
          "div",
          { class: "writer-pattern__inline-settings", role: "group", "aria-label": "Expandable detail layout" },
          ["span", {}, "Layout"],
          ["button", { type: "button", "data-pattern-variant": "basic", "aria-pressed": String(variant === "basic") }, "Basic"],
          ["button", { type: "button", "data-pattern-variant": "how-why", "aria-pressed": String(variant === "how-why") }, "How & why"],
        ]] : []),
        [
          "div",
          { class: "writer-pattern__copy" },
          [
            "details",
            { class: "writer-pattern__details", open: "" },
            [
              "summary",
              {},
              [
                "span",
                {
                  "data-pattern-inline-field": "detail-title",
                  "data-placeholder": "Expandable detail",
                  contenteditable: "true",
                  spellcheck: "true",
                  tabindex: "0",
                },
                title === "Expandable detail" && !data.title ? "" : title,
              ],
            ],
            [
              "p",
              { class: "writer-pattern__summary" },
              [
                "span",
                {
                  "data-pattern-inline-field": "detail-summary",
                  "data-placeholder": "Add a short introduction.",
                  contenteditable: "true",
                  spellcheck: "true",
                  tabindex: "0",
                },
                summary === "Open for more detail." && !data.summary ? "" : summary,
              ],
            ],
            ...(variant === "how-why"
              ? [
                  ["h5", {}, "Purpose"],
                  [
                    "p",
                    {
                      "data-pattern-inline-field": "detail-purpose",
                      "data-placeholder": "Explain why this matters.",
                      contenteditable: "true",
                      spellcheck: "true",
                      tabindex: "0",
                    },
                    String(data.purpose || ""),
                  ],
                  ["h5", {}, "What to add"],
                  [
                    "p",
                    {
                      "data-pattern-inline-field": "detail-what",
                      "data-placeholder": "Describe what the reader should add.",
                      contenteditable: "true",
                      spellcheck: "true",
                      tabindex: "0",
                    },
                    String(data.whatToAdd || ""),
                  ],
                ]
              : [[
                  "p",
                  {
                    "data-pattern-inline-field": "detail-body",
                    "data-placeholder": "Add the detail.",
                    contenteditable: "true",
                    spellcheck: "true",
                    tabindex: "0",
                  },
                  String(data.body || ""),
                ]]),
          ],
        ],
      ];
    }

    if (canonicalPatternType(type) === "warning") {
      return [
        "aside",
        sharedAttributes,
        [
          "div",
          { class: "writer-pattern__copy" },
          ["strong", {}, label],
          [
            "p",
            {
              "data-pattern-inline-field": "message",
              "data-placeholder": "Add a warning.",
              contenteditable: "true",
              spellcheck: "true",
              tabindex: "0",
            },
            node.attrs.message || "",
          ],
        ],
      ];
    }

    return [
      "aside",
      sharedAttributes,
      ["div", { class: "writer-pattern__copy" }, ["strong", {}, label], ["p", { "data-pattern-message": "" }, node.attrs.message || ""]],
      ["button", { type: "button", "data-edit-pattern": "", tabindex: "0" }, `Edit ${label.toLowerCase()}`],
    ];
  },
});

const managedBlock = TiptapNode.create({
  name: "managedBlock",
  group: "block",
  atom: true,
  draggable: false,
  selectable: false,
  isolating: true,

  addAttributes() {
    return {
      managedId: {
        default: "managed-content",
        parseHTML: (element) => element.dataset.managedId || "managed-content",
      },
      title: {
        default: "Interactive demo",
        parseHTML: (element) => element.dataset.title || element.querySelector("strong")?.textContent || "Interactive demo",
      },
      description: {
        default: "Managed outside basic editing. Continue writing before or after it.",
        parseHTML: (element) => element.dataset.description || element.querySelector("p")?.textContent || "Managed outside basic editing. Continue writing before or after it.",
      },
      sourceComponent: {
        default: null,
        parseHTML: (element) => element.dataset.sourceComponent || null,
      },
      contributorTier: {
        default: "managed",
        parseHTML: (element) => element.dataset.contributorTier || "managed",
      },
      rawSource: {
        default: null,
        parseHTML: (element) => element.hasAttribute("data-source-raw")
          ? element.dataset.sourceRaw ?? ""
          : null,
      },
      originalRawSource: {
        default: null,
        parseHTML: (element) => element.hasAttribute("data-source-original-raw")
          ? element.dataset.sourceOriginalRaw ?? ""
          : null,
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-af-managed]" }];
  },

  renderHTML({ node }) {
    const hasRawSource = node.attrs.rawSource !== undefined && node.attrs.rawSource !== null;
    const hasOriginalRawSource = node.attrs.originalRawSource !== undefined && node.attrs.originalRawSource !== null;
    return [
      "div",
      {
        class: "writer-managed",
        "data-af-managed": "",
        "data-managed-content": "",
        "data-managed-id": node.attrs.managedId,
        "data-title": node.attrs.title,
        "data-description": node.attrs.description,
        "data-source-component": node.attrs.sourceComponent || "",
        "data-contributor-tier": node.attrs.contributorTier || "managed",
        ...(hasRawSource ? { "data-source-raw": String(node.attrs.rawSource) } : {}),
        ...(hasOriginalRawSource ? { "data-source-original-raw": String(node.attrs.originalRawSource) } : {}),
        contenteditable: "false",
      },
      ["span", { class: "writer-managed__icon", "aria-hidden": "true" }, "▶"],
      [
        "div",
        {},
        ["span", { class: "managed-label" }, node.attrs.contributorTier === "contributor"
          ? "Contributor content"
          : node.attrs.contributorTier === "locked" ? "Locked content" : "Managed content"],
        ["strong", {}, node.attrs.title],
        ["p", {}, node.attrs.description],
      ],
      ["button", { type: "button", "data-action": "managed-help", tabindex: "0" }, "Describe a protected edit"],
    ];
  },
});

const writerMetadata = Extension.create({
  name: "articleForgeWriterMetadata",

  addGlobalAttributes() {
    return [
      {
        types: ["link"],
        attributes: Object.fromEntries(["uuid", "anchor", "linktype"].map((name) => [name, {
          default: null,
          parseHTML: (element) => element.getAttribute(`data-source-link-${name}`) || null,
          renderHTML: (attributes) => attributes[name] ? { [`data-source-link-${name}`]: attributes[name] } : {},
        }])),
      },
      {
        types: ["heading"],
        attributes: {
          sourceUid: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element) => element.dataset.sourceUid || null,
            renderHTML: (attributes) => attributes.sourceUid ? { "data-source-uid": attributes.sourceUid } : {},
          },
          stableAnchor: {
            default: null,
            parseHTML: (element) => element.dataset.stableAnchor || element.id || null,
            renderHTML: (attributes) => attributes.stableAnchor
              ? { id: attributes.stableAnchor, "data-stable-anchor": attributes.stableAnchor }
              : {},
          },
          jumpInclude: {
            default: "true",
            parseHTML: (element) => element.dataset.jumpInclude || "true",
            renderHTML: (attributes) => ({ "data-jump-include": attributes.jumpInclude || "true" }),
          },
          jumpLabel: {
            default: "",
            parseHTML: (element) => element.dataset.jumpLabel || "",
            renderHTML: (attributes) => attributes.jumpLabel ? { "data-jump-label": attributes.jumpLabel } : {},
          },
        },
      },
      {
        types: ["orderedList", "bulletList"],
        attributes: {
          sourceGroup: {
            default: null,
            parseHTML: (element) => element.dataset.afListGroup || null,
            renderHTML: (attributes) => attributes.sourceGroup ? { "data-af-list-group": attributes.sourceGroup } : {},
          },
        },
      },
      {
        types: ["paragraph"],
        attributes: {
          sourceUid: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element) => element.dataset.sourceUid || null,
            renderHTML: (attributes) => attributes.sourceUid ? { "data-source-uid": attributes.sourceUid } : {},
          },
          templateGuidance: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element) => element.hasAttribute("data-template-guidance") ? true : null,
            renderHTML: (attributes) => attributes.templateGuidance === true ? { "data-template-guidance": "" } : {},
          },
        },
      },
    ];
  },
});

const normalizedOrderedListStartsTransaction = (state) => {
  const nextStartBySourceGroup = new Map();
  const corrections = [];
  state.doc.descendants((node, position, parent) => {
    if (
      node.type.name !== "orderedList"
      || parent?.type.name !== "doc"
      || !node.attrs.sourceGroup
    ) return;
    const sourceGroup = String(node.attrs.sourceGroup);
    const expectedStart = nextStartBySourceGroup.get(sourceGroup) || 1;
    if (node.attrs.start !== expectedStart) corrections.push({ node, position, expectedStart });
    nextStartBySourceGroup.set(sourceGroup, expectedStart + node.childCount);
  });
  if (!corrections.length) return null;
  const transaction = state.tr;
  corrections.forEach(({ node, position, expectedStart }) => {
    transaction.setNodeMarkup(position, undefined, { ...node.attrs, start: expectedStart }, node.marks);
  });
  transaction.setMeta("addToHistory", false);
  transaction.setMeta("articleForgeListRenumber", true);
  return transaction;
};

const contiguousOrderedListStarts = Extension.create({
  name: "articleForgeContiguousOrderedListStarts",

  onCreate() {
    const transaction = normalizedOrderedListStartsTransaction(this.editor.state);
    if (transaction) this.editor.view.dispatch(transaction);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;
          return normalizedOrderedListStartsTransaction(newState);
        },
      }),
    ];
  },
});

const templateGuidanceRetirement = Extension.create({
  name: "articleForgeTemplateGuidanceRetirement",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;
          if (transactions.some((transaction) => transaction.getMeta("articleForgeTemplateGuidance"))) return null;
          const transaction = newState.tr;
          const retirements = [];
          oldState.doc.descendants((node, position) => {
            if (node.type.name !== "paragraph" || node.attrs.templateGuidance !== true) return;
            const mapped = transactions.reduce((next, step) => step.mapping.map(next, -1), position);
            const current = newState.doc.nodeAt(mapped);
            if (!current || current.type !== node.type || current.attrs.templateGuidance !== true) return;
            if (current.textContent === node.textContent) return;
            retirements.push({ mapped, attrs: current.attrs });
          });
          if (!retirements.length) return null;
          retirements.reverse().forEach(({ mapped, attrs }) => {
            transaction.setNodeMarkup(mapped, undefined, { ...attrs, templateGuidance: null });
          });
          transaction.setMeta("articleForgeTemplateGuidance", true);
          return transaction;
        },
      }),
    ];
  },
});

const protectedManagedContent = (onProtectedAttempt) => Extension.create({
  name: "protectManagedContent",

  addProseMirrorPlugins() {
    const managedIds = (doc) => {
      const ids = [];
      doc.descendants((node) => {
        if (node.type.name === "managedBlock") ids.push(node.attrs.managedId);
      });
      return ids;
    };
    return [
      new Plugin({
        filterTransaction: (transaction, state) => {
          if (!transaction.docChanged) return true;
          const before = managedIds(state.doc);
          if (!before.length) return true;
          const after = new Set(managedIds(transaction.doc));
          const allowed = before.every((id) => after.has(id));
          if (!allowed) onProtectedAttempt?.();
          return allowed;
        },
      }),
    ];
  },
});

const protectedPatternStructure = (allowEditing, onProtectedAttempt) => Extension.create({
  name: "protectPatternStructure",

  addProseMirrorPlugins() {
    const structures = (doc) => {
      const values = new Map();
      doc.descendants((node) => {
        if (node.type.name !== "patternBlock" || !node.attrs.instanceId) return;
        values.set(
          node.attrs.instanceId,
          {
            type: node.attrs.patternType,
            version: node.attrs.definitionVersion,
            data: parsePatternData(node.attrs.patternData),
            fingerprint: patternStructureFingerprint(
              node.attrs.patternType,
              parsePatternData(node.attrs.patternData),
            ),
          },
        );
      });
      return values;
    };
    const allowedWriterChange = (before, after) => {
      if (!before || !after || before.type !== "summary-with-steps" || Number(before.version) !== 6) return false;
      const summaryCount = Array.isArray(after.data.summaryCards) ? after.data.summaryCards.length : 0;
      const stepCount = Array.isArray(after.data.steps) ? after.data.steps.length : 0;
      return summaryCount === 1 && stepCount >= 2 && stepCount <= 10;
    };
    return [
      new Plugin({
        filterTransaction: (transaction, state) => {
          if (allowEditing || !transaction.docChanged) return true;
          const before = structures(state.doc);
          const after = structures(transaction.doc);
          const changed = [...before].some(([id, previous]) => {
            const next = after.get(id);
            return next && next.fingerprint !== previous.fingerprint && !allowedWriterChange(previous, next);
          });
          if (changed) onProtectedAttempt?.();
          return !changed;
        },
      }),
    ];
  },
});

const plainTextPaste = (editor, event, onNormalizedPaste) => {
  const text = event.clipboardData?.getData("text/plain");
  if (!text) return false;
  event.preventDefault();
  const normalizedBlocks = text
    .replaceAll("\r\n", "\n")
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => block.replaceAll("\n", " "));
  const content = normalizedBlocks.length === 1
    ? { type: "text", text: normalizedBlocks[0] }
    : normalizedBlocks.length > 1
      ? normalizedBlocks.map((block) => ({ type: "paragraph", content: [{ type: "text", text: block }] }))
      : { type: "text", text };
  editor.chain().focus().insertContent(content).run();
  onNormalizedPaste?.();
  return true;
};

export const createWriterEditor = ({
  element,
  content,
  assetById,
  onUpdate,
  onSelectionUpdate,
  onProtectedAttempt,
  onPatternStructureAttempt,
  onNormalizedPaste,
  onLocalImageDrop,
  allowPatternStructureEditing = false,
}) => {
  let editor;
  const localImageDragActive = (dataTransfer) =>
    Boolean(
      dataTransfer &&
        (Array.from(dataTransfer.types || []).includes("Files") ||
          Array.from(dataTransfer.types || []).includes("application/x-article-forge-asset-id") ||
          (dataTransfer.files && dataTransfer.files.length > 0)),
    );
  editor = new Editor({
    element,
    content,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        trailingNode: false,
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: "https",
        },
      }),
      TableKit,
      writerMetadata,
      templateGuidanceRetirement,
      contiguousOrderedListStarts,
      assetBlock(assetById),
      patternBlock(assetById, allowPatternStructureEditing),
      managedBlock,
      protectedManagedContent(onProtectedAttempt),
      protectedPatternStructure(allowPatternStructureEditing, onPatternStructureAttempt),
    ],
    editorProps: {
      attributes: {
        class: "writer-document__body",
        "aria-label": "Article body",
        spellcheck: "true",
      },
      handlePaste: (_view, event) => plainTextPaste(editor, event, onNormalizedPaste),
      handleDrop: (_view, event, _slice, moved) => {
        if (moved || !onLocalImageDrop || !localImageDragActive(event.dataTransfer)) return false;
        event.preventDefault();
        void onLocalImageDrop(event, editor);
        return true;
      },
      handleDOMEvents: {
        dragover: (_view, event) => {
          if (!localImageDragActive(event.dataTransfer)) return false;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
          return true;
        },
      },
    },
    onUpdate: ({ editor: currentEditor }) => onUpdate?.(currentEditor),
    onSelectionUpdate: ({ editor: currentEditor }) => onSelectionUpdate?.(currentEditor),
    onTransaction: ({ editor: currentEditor }) => onSelectionUpdate?.(currentEditor),
  });
  return editor;
};

const copyInlineContent = (source, target) => {
  [...source.childNodes].forEach((child) => target.append(child.cloneNode(true)));
};

const cleanTextElement = (source, tagName = source.tagName.toLowerCase()) => {
  const target = document.createElement(tagName);
  copyInlineContent(source, target);
  if (source.dataset.stableAnchor) {
    target.dataset.stableAnchor = source.dataset.stableAnchor;
    target.id = source.dataset.stableAnchor;
  }
  if (source.dataset.jumpInclude) target.dataset.jumpInclude = source.dataset.jumpInclude;
  if (source.dataset.jumpLabel) target.dataset.jumpLabel = source.dataset.jumpLabel;
  if (source.hasAttribute?.("data-template-guidance")) target.setAttribute("data-template-guidance", "");
  return target;
};

const writerAssetElement = (figure, assetById, derivedIds) => {
  const asset = assetById(figure.dataset.assetId) || {};
  const element = document.createElement("figure");
  element.dataset.afAsset = "";
  element.dataset.instanceId = figure.dataset.instanceId || derivedIds.asset(figure);
  element.dataset.assetId = figure.dataset.assetId || "";
  element.dataset.assetTitle = asset.title || figure.dataset.assetTitle || "Image";
  element.dataset.imageWidth = figure.dataset.imageWidth || "50";
  element.dataset.crop = figure.dataset.crop || "original";
  element.dataset.focal = figure.dataset.focal || "center";
  element.dataset.wrap = figure.classList.contains("is-wrap-left")
    ? "left"
    : figure.classList.contains("is-wrap-right")
      ? "right"
      : figure.dataset.wrap || "none";
  const image = document.createElement("img");
  image.src = asset.src || figure.querySelector("img")?.getAttribute("src") || "";
  image.alt = figure.hasAttribute("data-local-staged-image") ? figure.querySelector("img")?.getAttribute("alt") || "" : typeof asset.alt === "string" ? asset.alt : figure.querySelector("img")?.getAttribute("alt") || "";
  const caption = document.createElement("figcaption");
  caption.textContent = asset.title || figure.querySelector("figcaption")?.textContent || "Image";
  element.append(image, caption);
  return element;
};

const writerPatternElement = (block, derivedIds) => {
  const element = document.createElement("aside");
  const type = block.dataset.patternType || block.dataset.pattern || "note";
  const message = block.dataset.message || block.querySelector("[data-pattern-message]")?.textContent || "";
  element.dataset.afPattern = "";
  element.dataset.instanceId = block.dataset.instanceId || derivedIds.pattern(block);
  element.dataset.patternType = type;
  element.dataset.message = message;
  element.dataset.patternData = patternDataJSON(block.dataset.patternData);
  const definition = patternDefinition(type)?.definition;
  element.dataset.patternDefinitionId = block.dataset.patternDefinitionId || definition?.id || "";
  element.dataset.patternDefinitionVersion = block.dataset.patternDefinitionVersion || definition?.version || "";
  element.dataset.patternStructure = block.dataset.patternStructure
    || patternStructureFingerprint(type, parsePatternData(block.dataset.patternData));
  const contract = patternContractDefinition(type, element.dataset.patternDefinitionVersion);
  element.dataset.patternLockedPaths = block.dataset.patternLockedPaths || JSON.stringify(contract?.lockedPaths || []);
  element.dataset.patternEditablePaths = block.dataset.patternEditablePaths || JSON.stringify(contract?.editablePaths || []);
  element.dataset.patternInsertedAt = block.dataset.patternInsertedAt || "legacy://insertion-time-unavailable";
  element.dataset.patternProvenance = JSON.stringify(normalizePatternProvenance(
    block.dataset.patternProvenance || {
      mode: "compatibility-backfill",
      source: "legacy-browser-local-fixture",
      propagation: "none",
      insertedFromVersion: Number(element.dataset.patternDefinitionVersion) || element.dataset.patternDefinitionVersion || null,
      explicitLocalUpdates: [],
    },
    WRITER_PATTERN_INSERTION_ORIGINS.compatibilityBackfill,
  ));
  const label = document.createElement("strong");
  label.textContent = patternTypeLabel(type);
  const paragraph = document.createElement("p");
  paragraph.textContent = message;
  element.append(label, paragraph);
  return element;
};

const writerManagedElement = (block) => {
  const element = document.createElement("div");
  element.dataset.afManaged = "";
  element.dataset.managedId = block.dataset.managedId || "local-example";
  element.dataset.title = block.dataset.title || block.querySelector("h4, strong")?.textContent || "Interactive demo";
  element.dataset.description = block.dataset.description
    || block.querySelector("p")?.textContent
    || "Managed outside basic editing. Continue writing before or after it.";
  element.dataset.sourceComponent = block.dataset.sourceComponent || "";
  if (block.hasAttribute("data-source-raw")) element.dataset.sourceRaw = block.dataset.sourceRaw ?? "";
  if (block.hasAttribute("data-source-original-raw")) {
    element.dataset.sourceOriginalRaw = block.dataset.sourceOriginalRaw ?? "";
  }
  const title = document.createElement("strong");
  title.textContent = element.dataset.title;
  const description = document.createElement("p");
  description.textContent = element.dataset.description;
  element.append(title, description);
  return element;
};

const listStartFromLabel = (label, level = 1) => {
  const segments = String(label || "").match(/\d+/g) || [];
  return Number.parseInt(segments[level - 1] || segments[0] || "1", 10) || 1;
};

const reviewListToWriter = (items, kind, group, assetById, derivedIds) => {
  const makeList = (level, item) => {
    const list = document.createElement(kind === "ordered" ? "ol" : "ul");
    list.dataset.afListGroup = group;
    if (kind === "ordered") list.start = listStartFromLabel(item.paragraph.dataset.listLabel, level);
    return list;
  };
  const root = makeList(1, items[0]);
  const stack = [{ list: root, lastItem: null }];

  items.forEach((item) => {
    let level = Math.max(1, Math.min(3, Number.parseInt(item.paragraph.dataset.listLevel || "1", 10) || 1));
    level = Math.min(level, stack.length + 1);
    while (stack.length > level) stack.pop();
    while (stack.length < level) {
      const parent = stack.at(-1);
      if (!parent?.lastItem) {
        level = stack.length;
        break;
      }
      const nested = makeList(stack.length + 1, item);
      parent.lastItem.append(nested);
      stack.push({ list: nested, lastItem: null });
    }
    const listItem = document.createElement("li");
    const paragraph = cleanTextElement(item.paragraph, "p");
    listItem.append(paragraph);
    item.attachments.forEach((attachment) => listItem.append(writerAssetElement(attachment, assetById, derivedIds)));
    stack.at(-1).list.append(listItem);
    stack.at(-1).lastItem = listItem;
  });
  return root;
};

const appendReviewSequenceToWriter = (children, target, assetById, derivedIds) => {
  const sequence = [...children];
  let index = 0;
  while (index < sequence.length) {
    const child = sequence[index];
    if (child.matches?.(".section-drag-summary, .section-drop-zone")) {
      index += 1;
      continue;
    }
    if (child.matches?.("p[data-list-kind]")) {
      const kind = child.dataset.listKind;
      const group = child.dataset.listGroup || `writer-list-${index + 1}`;
      const items = [];
      while (index < sequence.length) {
        const paragraph = sequence[index];
        if (!paragraph.matches?.(`p[data-list-kind="${kind}"][data-list-group="${CSS.escape(group)}"]`)) break;
        index += 1;
        const attachments = [];
        while (sequence[index]?.matches?.("figure[data-image-block]")) {
          attachments.push(sequence[index]);
          index += 1;
        }
        items.push({ paragraph, attachments });
      }
      target.append(reviewListToWriter(items, kind, group, assetById, derivedIds));
      continue;
    }
    if (child.matches?.("figure[data-image-block]")) target.append(writerAssetElement(child, assetById, derivedIds));
    else if (child.matches?.("[data-pattern]")) target.append(writerPatternElement(child, derivedIds));
    else if (child.matches?.("[data-managed-content]")) target.append(writerManagedElement(child));
    else if (child.matches?.("p, h2, h3, blockquote")) target.append(cleanTextElement(child));
    else if (child.matches?.("ol, ul, table")) target.append(child.cloneNode(true));
    else if (child.textContent?.trim()) {
      const fallback = document.createElement("p");
      fallback.dataset.afFallback = "";
      fallback.textContent = child.textContent.trim();
      target.append(fallback);
    }
    index += 1;
  }
};

export const reviewCanvasToWriterHTML = (canvas, assetById) => {
  const root = document.createElement("div");
  const assetOccurrences = new Map();
  const patternOccurrences = new Map();
  const derivedIds = {
    asset: (figure) => derivedNodeId("asset", {
      assetId: figure.dataset.assetId || "",
      src: figure.querySelector("img")?.getAttribute("src") || "",
    }, assetOccurrences),
    pattern: (block) => derivedNodeId("pattern", {
      type: block.dataset.patternType || block.dataset.pattern || "note",
      message: block.dataset.message || block.querySelector("[data-pattern-message]")?.textContent || "",
      patternData: parsePatternData(block.dataset.patternData),
      definitionId: block.dataset.patternDefinitionId || "",
      definitionVersion: block.dataset.patternDefinitionVersion || "",
      structure: block.dataset.patternStructure || "",
    }, patternOccurrences),
  };
  [...canvas.children].forEach((child) => {
    if (child.matches(".section-drop-zone")) return;
    if (child.matches(".article-section")) {
      const heading = child.querySelector(":scope > .section-heading-row > h2, :scope > .section-heading-row > h3");
      if (heading) root.append(cleanTextElement(heading));
      const content = child.querySelector(":scope > .section-content");
      if (content) appendReviewSequenceToWriter(content.children, root, assetById, derivedIds);
      return;
    }
    appendReviewSequenceToWriter([child], root, assetById, derivedIds);
  });
  return root.innerHTML || "<p></p>";
};

const editableParagraph = (source) => {
  const paragraph = document.createElement("p");
  paragraph.className = "editable-copy";
  paragraph.dataset.previewComponent = "BodyText";
  paragraph.contentEditable = "true";
  copyInlineContent(source, paragraph);
  if (source?.hasAttribute?.("data-template-guidance")) paragraph.setAttribute("data-template-guidance", "");
  if (!paragraph.hasChildNodes()) paragraph.append(document.createElement("br"));
  return paragraph;
};

export const previewLimitationText = (definition, { subject = "This section pattern" } = {}) => {
  const mapping = definition?.mapping && typeof definition.mapping === "object" ? definition.mapping : null;
  const status = String(mapping?.status || definition?.status || "").trim();
  const fieldsVerified = mapping?.fieldsVerified === true;
  const storageShape = String(mapping?.paletteStorageShape || "").trim();
  const approvedForm = /\bapproved\b/iu.test(status);
  const preserved = `${subject} is preserved in the draft`;
  if (approvedForm && !fieldsVerified) {
    const shape = !storageShape || storageShape === "unverified"
      ? "one stored-value shape not yet verified"
      : `one stored-value shape is ${storageShape}`;
    return `${preserved}. Mapping status ${status}: approved form; ${shape}.`;
  }
  if (approvedForm && fieldsVerified) {
    return `${preserved}. Mapping status ${status}: approved form; stored values are verified.`;
  }
  if (status) {
    return `${preserved}. Mapping status ${status}: no approved Help Center form yet.`;
  }
  return `${preserved} but does not have an approved Help Center form yet.`;
};

const reviewAssetElement = (source, assetById) => {
  const asset = assetById(source.dataset.assetId) || {};
  const figure = document.createElement("figure");
  figure.className = "article-image";
  if (source.dataset.wrap === "left") figure.classList.add("is-wrap-left");
  if (source.dataset.wrap === "right") figure.classList.add("is-wrap-right");
  figure.dataset.imageBlock = "";
  figure.dataset.instanceId = source.dataset.instanceId || nodeId("asset");
  figure.dataset.assetId = source.dataset.assetId || "";
  figure.dataset.imageWidth = source.dataset.imageWidth || "50";
  figure.dataset.crop = source.dataset.crop || "original";
  figure.dataset.focal = source.dataset.focal || "center";
  figure.dataset.previewComponent = "ImageField";
  const image = document.createElement("img");
  image.dataset.assetImage = "";
  image.src = asset.src || source.querySelector("img")?.getAttribute("src") || "";
  image.alt = source.hasAttribute("data-local-staged-image") ? source.querySelector("img")?.getAttribute("alt") || "" : typeof asset.alt === "string" ? asset.alt : source.querySelector("img")?.getAttribute("alt") || "";
  if (source.hasAttribute("data-local-staged-image")) figure.dataset.localStagedImage = source.dataset.localStagedImage;
  const caption = document.createElement("figcaption");
  const title = asset.title || source.dataset.assetTitle || "Image";
  caption.textContent = image.alt ? `${title} · asset-owned alt text` : `${title} · missing asset alt text`;
  figure.append(image, caption);
  return figure;
};

const reviewPatternElement = (source) => {
  const type = source.dataset.patternType || "note";
  const message = source.dataset.message || source.querySelector("p")?.textContent || "";
  const data = parsePatternData(source.dataset.patternData);
  const block = document.createElement("div");
  block.className = `pattern-block pattern-block--${canonicalPatternType(type)}${type === "expandable-answer" ? " pattern-block--faq-group" : ""}`;
  block.dataset.pattern = type;
  block.dataset.patternType = type;
  block.dataset.instanceId = source.dataset.instanceId || nodeId("pattern");
  block.dataset.message = message;
  block.dataset.patternData = patternDataJSON(data);
  const definition = patternDefinition(type)?.definition;
  block.dataset.patternDefinitionId = source.dataset.patternDefinitionId || definition?.id || "";
  block.dataset.patternDefinitionVersion = source.dataset.patternDefinitionVersion || definition?.version || "";
  block.dataset.patternStructure = source.dataset.patternStructure || patternStructureFingerprint(type, data);
  block.dataset.patternLockedPaths = source.dataset.patternLockedPaths || "[]";
  block.dataset.patternEditablePaths = source.dataset.patternEditablePaths || "[]";
  block.dataset.patternInsertedAt = source.dataset.patternInsertedAt || "legacy://insertion-time-unavailable";
  block.dataset.patternProvenance = source.dataset.patternProvenance || "{}";
  block.dataset.patternStructureOwner = "editor";
  block.dataset.patternValueOwner = "writer";
  const isApprovedCallout = canonicalPatternType(type) === "warning";
  const locallyRenderedMacro = isMacroLibraryPattern(type);
  block.dataset.previewComponent = isApprovedCallout
    ? "BlockQuote"
    : type === "faq-group"
      ? "AccordionMenu"
      : type === "expandable-answer"
        ? "ExpandingBlockQuote"
      : locallyRenderedMacro
        ? "proposed-composition"
        : "unsupported";
  block.dataset.previewSupport = isApprovedCallout ? "supported" : locallyRenderedMacro ? "browser-local" : "limitation";
  block.tabIndex = 0;
  const content = document.createElement("div");
  content.className = "pattern-block__content";
  if (!isApprovedCallout && !locallyRenderedMacro) {
    const limitation = document.createElement("p");
    limitation.className = "preview-limitation__label";
    limitation.textContent = `Preview limitation · ${previewLimitationText(patternContractDefinition(type, block.dataset.patternDefinitionVersion))}`;
    content.append(limitation);
  }
  if (type === "quick-answer") {
    const contract = patternContractDefinition(type, block.dataset.patternDefinitionVersion)?.structure || {};
    const heading = document.createElement("h4");
    heading.textContent = contract.heading || "Quick answer";
    const summary = document.createElement("p");
    summary.textContent = String(contract.summaryTemplate || "{{featureName}} helps you {{readerOutcome}}.")
      .replaceAll("{{featureName}}", String(data.featureName || ""))
      .replaceAll("{{readerOutcome}}", String(data.readerOutcome || ""));
    const list = document.createElement("ul");
    [data.readerOutcome, data.importantLimit].filter(Boolean).forEach((value) => {
      const item = document.createElement("li");
      item.textContent = String(value);
      list.append(item);
    });
    content.append(heading, summary, list);
  } else if (type === "faq-group") {
    const group = document.createElement("div");
    group.className = "pattern-block__faq";
    group.setAttribute("aria-label", "Frequently asked questions");
    const entries = Array.isArray(data.entries) && data.entries.length
      ? data.entries
      : [{ question: "Question required", answer: "Answer required" }];
    entries.forEach((entry, index) => {
      const details = document.createElement("details");
      if (index === 0) details.open = true;
      const summary = document.createElement("summary");
      summary.textContent = String(entry?.question || `Question ${index + 1}`);
      const answer = document.createElement("p");
      answer.textContent = String(entry?.answer || "Answer required");
      details.append(summary, answer);
      group.append(details);
    });
    content.append(group);
  } else if (type === "navigation-procedure") {
    const heading = document.createElement("h4");
    heading.textContent = patternContractDefinition(type, block.dataset.patternDefinitionVersion)?.structure?.heading || "Navigate there";
    const list = document.createElement("ol");
    [
      `Open ${data.startingArea || "the starting area"}.`,
      `Choose ${data.destination || "the destination"}.`,
      String(data.action || "Complete the action."),
    ].forEach((value) => {
      const item = document.createElement("li");
      item.textContent = value;
      list.append(item);
    });
    content.append(heading, list);
    if (data.relatedArticle) {
      const related = document.createElement("p");
      related.textContent = `Related article: ${data.relatedArticle}`;
      content.append(related);
    }
  } else if (type === "expandable-answer") {
    const contract = patternContractDefinition(type, block.dataset.patternDefinitionVersion)?.structure || {};
    const collapsed = document.createElement("p");
    collapsed.textContent = String(data.collapsedAnswer || "Add the concise collapsed answer.");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = contract.behavior?.expandButtonCopy || "Click to expand";
    const layout = document.createElement("div");
    layout.className = "pattern-block__summary-card";
    const copy = document.createElement("div");
    [data.expandedLead, data.expandedSupport].forEach((value, index) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = String(value || `Add expanded point ${index + 1}.`);
      copy.append(paragraph);
    });
    const imageReference = String(data.supportingImage || "Supporting image required");
    const image = document.createElement("div");
    image.className = "pattern-block__media-placeholder";
    image.setAttribute("role", "img");
    image.setAttribute("aria-label", `Supporting image reference: ${imageReference}`);
    image.textContent = imageReference;
    layout.append(copy, image);
    details.append(summary, layout);
    details.addEventListener("toggle", () => {
      summary.textContent = details.open
        ? contract.behavior?.collapseButtonCopy || "Click to collapse"
        : contract.behavior?.expandButtonCopy || "Click to expand";
    });
    content.append(collapsed, details);
  } else if (type === "step-by-step") {
    const details = document.createElement("details");
    details.className = "pattern-block__details";
    const summary = document.createElement("summary");
    summary.textContent = String(data.summary || "Show step-by-step instructions");
    const list = document.createElement("ol");
    list.className = "pattern-block__steps";
    const steps = Array.isArray(data.steps) && data.steps.length ? data.steps : [{ instruction: "Add an instruction." }];
    const sourceSteps = [...source.querySelectorAll(".writer-pattern__steps > li")];
    steps.forEach((step, index) => {
      const item = document.createElement("li");
      const copy = document.createElement("span");
      copy.textContent = String(step?.instruction || "Add an instruction.");
      item.append(copy);
      const sourceImage = sourceSteps[index]?.querySelector(".writer-pattern__inline-step-media img, .writer-pattern__step-media");
      if (sourceImage) {
        const image = document.createElement("img");
        image.className = "pattern-block__step-media";
        image.src = sourceImage.getAttribute("src") || "";
        image.alt = sourceImage.getAttribute("alt") || "";
        item.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "pattern-block__step-placeholder";
        placeholder.textContent = "Image";
        item.append(placeholder);
      }
      list.append(item);
    });
    details.append(summary, list);
    content.append(details);
  } else if (type === "summary-with-steps") {
    const summaryCards = Array.isArray(data.summaryCards) && data.summaryCards.length
      ? data.summaryCards.slice(0, 2)
      : [{ heading: "Summary", body: "Add summary text." }];
    const summaryStack = document.createElement("div");
    summaryStack.className = "pattern-block__summary-stack";
    const sourceCards = [...source.querySelectorAll(".writer-pattern__summary-card")];
    summaryCards.forEach((card, index) => {
      const layout = document.createElement("div");
      layout.className = "pattern-block__summary-card";
      const copy = document.createElement("div");
      const title = document.createElement("h4");
      title.textContent = String(card?.heading || "Summary");
      const body = document.createElement("p");
      body.textContent = String(card?.body || "Add summary text.");
      copy.append(title, body);
      const sourceImage = sourceCards[index]?.querySelector(".writer-pattern__inline-media img, .writer-pattern__media img");
      if (sourceImage) {
        const figure = document.createElement("figure");
        figure.className = "pattern-block__media";
        const image = document.createElement("img");
        image.src = sourceImage.getAttribute("src") || "";
        image.alt = sourceImage.getAttribute("alt") || "";
        figure.append(image);
        layout.append(copy, figure);
      } else {
        const placeholder = document.createElement("div");
        placeholder.className = "pattern-block__media-placeholder";
        placeholder.textContent = "Choose image";
        layout.append(copy, placeholder);
      }
      summaryStack.append(layout);
    });
    const details = document.createElement("details");
    details.className = "pattern-block__details";
    const summary = document.createElement("summary");
    summary.textContent = String(data.summary || "Show step-by-step instructions");
    const list = document.createElement("ol");
    list.className = "pattern-block__steps";
    const steps = Array.isArray(data.steps) && data.steps.length ? data.steps : [{ instruction: "Add an instruction." }];
    const sourceSteps = [...source.querySelectorAll(".writer-pattern__steps > li")];
    steps.forEach((step, index) => {
      const item = document.createElement("li");
      const copy = document.createElement("span");
      copy.textContent = String(step?.instruction || "Add an instruction.");
      item.append(copy);
      const sourceImage = sourceSteps[index]?.querySelector(".writer-pattern__inline-step-media img, .writer-pattern__step-media");
      if (sourceImage) {
        const image = document.createElement("img");
        image.className = "pattern-block__step-media";
        image.src = sourceImage.getAttribute("src") || "";
        image.alt = sourceImage.getAttribute("alt") || "";
        item.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "pattern-block__step-placeholder";
        placeholder.textContent = "Image";
        item.append(placeholder);
      }
      list.append(item);
    });
    details.append(summary, list);
    content.append(summaryStack, details);
  } else if (type === "summary-card") {
    const layout = document.createElement("div");
    layout.className = "pattern-block__summary-card";
    const copy = document.createElement("div");
    const title = document.createElement("h4");
    title.textContent = String(data.heading || "Summary");
    const body = document.createElement("p");
    body.textContent = String(data.body || "Add summary text.");
    copy.append(title, body);
    const sourceImage = source.querySelector(".writer-pattern__inline-media img, .writer-pattern__media img");
    if (sourceImage) {
      const figure = document.createElement("figure");
      figure.className = "pattern-block__media";
      const image = document.createElement("img");
      image.src = sourceImage.getAttribute("src") || "";
      image.alt = sourceImage.getAttribute("alt") || "";
      figure.append(image);
      layout.append(copy, figure);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "pattern-block__media-placeholder";
      placeholder.textContent = "Choose image";
      layout.append(copy, placeholder);
    }
    content.append(layout);
  } else if (type === "expandable-detail") {
    const details = document.createElement("details");
    details.className = "pattern-block__details";
    const summary = document.createElement("summary");
    summary.textContent = String(data.title || "Expandable detail");
    const intro = document.createElement("p");
    intro.textContent = String(data.summary || "Open for more detail.");
    details.append(summary, intro);
    if (data.variant === "how-why") {
      const purposeTitle = document.createElement("h5");
      purposeTitle.textContent = "Purpose";
      const purpose = document.createElement("p");
      purpose.textContent = String(data.purpose || "Add the purpose.");
      const whatTitle = document.createElement("h5");
      whatTitle.textContent = "What to add";
      const what = document.createElement("p");
      what.textContent = String(data.whatToAdd || "Add the recommended content.");
      details.append(purposeTitle, purpose, whatTitle, what);
    } else {
      const body = document.createElement("p");
      body.textContent = String(data.body || "Add the detail.");
      details.append(body);
    }
    content.append(details);
  } else {
    const title = document.createElement("h4");
    title.textContent = patternTypeLabel(type);
    const paragraph = document.createElement("p");
    paragraph.dataset.patternMessage = "";
    paragraph.textContent = message;
    content.append(title, paragraph);
  }
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "pattern-block__edit";
  edit.dataset.editPattern = "";
  edit.textContent = type === "summary-card"
    ? "Edit summary card"
    : type === "summary-with-steps"
      ? "Edit summary and steps"
    : type === "step-by-step"
      ? "Edit steps"
      : type === "expandable-detail"
        ? "Edit detail"
        : "Edit section pattern";
  if (isApprovedCallout || ["summary-card", "summary-with-steps", "step-by-step", "expandable-detail", "quick-answer", "faq-group", "navigation-procedure", "expandable-answer"].includes(type)) block.append(content);
  else block.append(content, edit);
  return block;
};

const reviewManagedElement = (source) => {
  const block = document.createElement("div");
  block.className = "managed-content";
  block.dataset.managedContent = "";
  block.dataset.managedId = source.dataset.managedId || "local-example";
  block.dataset.sourceComponent = source.dataset.sourceComponent || "";
  if (source.hasAttribute("data-source-raw")) block.dataset.sourceRaw = source.dataset.sourceRaw ?? "";
  if (source.hasAttribute("data-source-original-raw")) {
    block.dataset.sourceOriginalRaw = source.dataset.sourceOriginalRaw ?? "";
  }
  block.tabIndex = 0;
  block.setAttribute("role", "group");
  block.setAttribute("aria-label", "Managed interactive walkthrough");
  const preview = document.createElement("div");
  preview.className = "managed-content__preview";
  const icon = document.createElement("span");
  icon.className = "play-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "▶";
  preview.append(icon);
  const copy = document.createElement("div");
  const label = document.createElement("span");
  label.className = "managed-label";
  label.textContent = "Managed content";
  const title = document.createElement("h4");
  title.textContent = source.dataset.title || "Interactive demo";
  const description = document.createElement("p");
  description.textContent = source.dataset.description || "Managed outside basic editing. Continue editing before or after it.";
  copy.append(label, title, description);
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = "managed-help";
  button.textContent = "Describe a protected edit";
  block.append(preview, copy, button);
  return block;
};

let mappedListCounter = 1;

const isTemplateGuidance = (node) => Boolean(node?.hasAttribute?.("data-template-guidance"));

const appendWriterListToReview = (list, target, assetById, level = 1, inheritedGroup = null) => {
  const kind = list.tagName === "OL" ? "ordered" : "unordered";
  const group = list.dataset.afListGroup || inheritedGroup || `mapped-list-${mappedListCounter++}`;
  let appended = 0;
  [...list.children].filter((child) => child.matches("li")).forEach((listItem) => {
    const paragraphSource = [...listItem.children].find((child) => child.matches("p"));
    const guidanceItem = isTemplateGuidance(paragraphSource) || (!paragraphSource && isTemplateGuidance(listItem));
    const extras = [...listItem.children].filter((child) => child !== paragraphSource);
    if (guidanceItem && extras.length === 0) return;
    if (!guidanceItem) {
      const paragraph = editableParagraph(paragraphSource || listItem);
      paragraph.dataset.listKind = kind;
      paragraph.dataset.listGroup = group;
      paragraph.dataset.listLevel = String(Math.max(1, Math.min(3, level)));
      target.append(paragraph);
      appended += 1;
    }
    [...listItem.children].forEach((child) => {
      if (child === paragraphSource) return;
      if (child.matches("figure[data-af-asset]")) target.append(reviewAssetElement(child, assetById));
      else if (child.matches("aside[data-af-pattern]")) target.append(reviewPatternElement(child));
      else if (child.matches("div[data-af-managed]")) target.append(reviewManagedElement(child));
      else if (child.matches("ol, ul")) appended += appendWriterListToReview(child, target, assetById, level + 1, group);
    });
  });
  return appended;
};

const sectionFromHeading = (heading) => {
  const stableAnchor = heading.dataset.stableAnchor || heading.id || `section-${Date.now()}-${generatedNodeCounter++}`;
  const zone = document.createElement("div");
  zone.className = "section-drop-zone";
  zone.dataset.dropBefore = stableAnchor;
  zone.setAttribute("aria-hidden", "true");
  const zoneLabel = document.createElement("span");
  zoneLabel.textContent = "Move section here";
  zone.append(zoneLabel);

  const section = document.createElement("section");
  section.className = "article-section";
  section.dataset.sectionId = stableAnchor;
  const header = document.createElement("header");
  header.className = "section-heading-row";
  const drag = document.createElement("button");
  drag.type = "button";
  drag.className = "drag-handle";
  drag.draggable = true;
  drag.setAttribute("aria-label", `Drag ${heading.textContent.trim() || "section"} section`);
  drag.title = "Drag complete section";
  drag.textContent = "⠿";
  const reviewHeading = document.createElement(heading.tagName.toLowerCase());
  reviewHeading.className = "editable-heading";
  reviewHeading.contentEditable = "true";
  reviewHeading.dataset.previewComponent = heading.tagName === "H3" ? "H3SubSectionTitle" : "SectionTitle";
  reviewHeading.id = stableAnchor;
  reviewHeading.dataset.stableAnchor = stableAnchor;
  reviewHeading.dataset.jumpInclude = heading.dataset.jumpInclude || "true";
  if (heading.dataset.jumpLabel) reviewHeading.dataset.jumpLabel = heading.dataset.jumpLabel;
  copyInlineContent(heading, reviewHeading);
  const moves = document.createElement("div");
  moves.className = "section-move-buttons";
  [
    ["up", "↑"],
    ["down", "↓"],
  ].forEach(([direction, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.moveSection = direction;
    button.setAttribute("aria-label", `Move section ${direction}`);
    button.textContent = label;
    moves.append(button);
  });
  const editSection = document.createElement("button");
  editSection.type = "button";
  editSection.className = "preview-edit-section";
  editSection.dataset.action = "edit-section";
  editSection.dataset.editSection = stableAnchor;
  editSection.setAttribute("aria-label", `Edit ${heading.textContent.trim() || "this section"} in Write`);
  editSection.textContent = "Edit this section";
  header.append(drag, reviewHeading, moves, editSection);
  const summary = document.createElement("div");
  summary.className = "section-drag-summary";
  summary.hidden = true;
  summary.textContent = "Complete heading subtree";
  const content = document.createElement("div");
  content.className = "section-content";
  section.append(header, summary, content);
  return { zone, section, content };
};

const appendWriterNodeToReview = (node, target, assetById, stats) => {
  if (node.matches("p")) {
    if (isTemplateGuidance(node)) return;
    target.append(editableParagraph(node));
    stats.textBlocks += 1;
    return;
  }
  if (node.matches("h3")) {
    const heading = cleanTextElement(node, "h3");
    heading.className = "editable-heading";
    heading.contentEditable = "true";
    heading.dataset.previewComponent = "H3SubSectionTitle";
    target.append(heading);
    stats.headings += 1;
    return;
  }
  if (node.matches("ol, ul")) {
    if (appendWriterListToReview(node, target, assetById) > 0) stats.lists += 1;
    return;
  }
  if (node.matches("figure[data-af-asset]")) {
    target.append(reviewAssetElement(node, assetById));
    stats.assets += 1;
    return;
  }
  if (node.matches("aside[data-af-pattern]")) {
    target.append(reviewPatternElement(node));
    stats.patterns += 1;
    return;
  }
  if (node.matches("div[data-af-managed]")) {
    target.append(reviewManagedElement(node));
    stats.managed += 1;
    return;
  }
  if (node.matches("table, .tableWrapper")) {
    const table = node.matches("table") ? node.cloneNode(true) : node.querySelector("table")?.cloneNode(true);
    if (table) {
      table.classList.add("article-table");
      table.dataset.previewSupport = "limitation";
      table.dataset.previewLimitation = "table";
      table.querySelectorAll("th, td").forEach((cell) => { cell.contentEditable = "true"; });
      const limitation = document.createElement("aside");
      limitation.className = "preview-limitation";
      limitation.dataset.previewLimitation = "table";
      limitation.dataset.previewSupport = "limitation";
      const label = document.createElement("strong");
      label.textContent = "Preview limitation";
      const detail = document.createElement("p");
      detail.textContent = "This table is preserved in the draft but has no approved export mapping.";
      limitation.append(label, detail, table);
      target.append(limitation);
      stats.tables += 1;
      return;
    }
  }
  if (node.matches("blockquote")) {
    const limitation = document.createElement("aside");
    limitation.className = "preview-limitation";
    limitation.dataset.previewLimitation = "blockquote";
    limitation.dataset.previewSupport = "limitation";
    const label = document.createElement("strong");
    label.textContent = "Preview limitation";
    const detail = document.createElement("p");
    detail.textContent = previewLimitationText(null, { subject: "This blockquote" });
    const excerpt = cleanTextElement(node, "blockquote");
    excerpt.className = "preview-limitation__excerpt";
    limitation.append(label, detail, excerpt);
    target.append(limitation);
    stats.fallbacks += 1;
    return;
  }
  if (node.textContent?.trim()) {
    const limitation = document.createElement("aside");
    limitation.className = "preview-limitation";
    limitation.dataset.previewLimitation = node.localName || "unknown";
    limitation.dataset.previewSupport = "limitation";
    const label = document.createElement("strong");
    label.textContent = "Preview limitation";
    const detail = document.createElement("p");
    detail.textContent = `This ${node.localName || "content"} structure is preserved in the draft but is not represented faithfully in the Help Center preview yet.`;
    limitation.append(label, detail);
    target.append(limitation);
    stats.fallbacks += 1;
  }
};

export const writerHTMLToReviewFragment = (html, assetById) => {
  const template = document.createElement("template");
  template.innerHTML = html;
  const fragment = document.createDocumentFragment();
  const stats = { textBlocks: 0, headings: 0, lists: 0, assets: 0, patterns: 0, managed: 0, tables: 0, fallbacks: 0 };
  let target = fragment;
  [...template.content.children].forEach((node) => {
    if (node.matches("h2")) {
      const section = sectionFromHeading(node);
      fragment.append(section.zone, section.section);
      target = section.content;
      stats.headings += 1;
      return;
    }
    appendWriterNodeToReview(node, target, assetById, stats);
  });
  stats.textBlocks = [...template.content.querySelectorAll("p, blockquote")]
    .filter((node) => !node.closest("[data-af-pattern], [data-af-managed]")).length;
  stats.headings = template.content.querySelectorAll("h2, h3").length;
  stats.lists = template.content.querySelectorAll("ol, ul").length;
  stats.assets = template.content.querySelectorAll("[data-af-asset]").length;
  stats.patterns = template.content.querySelectorAll("[data-af-pattern]").length;
  stats.managed = template.content.querySelectorAll("[data-af-managed]").length;
  stats.tables = template.content.querySelectorAll("table").length;
  return { fragment, stats };
};

export const focusWriterTopLevel = (editor, index) => {
  if (!editor || !Number.isInteger(index) || index < 0 || index >= editor.state.doc.childCount) return false;
  let position = 0;
  for (let i = 0; i < index; i++) position += editor.state.doc.child(i).nodeSize;
  const node = editor.state.doc.child(index);
  const chain = editor.chain();
  const selected = (node.isAtom ? chain.setNodeSelection(position) : chain.setTextSelection(position + 1)).run();
  if (selected) editor.view.focus();
  return selected;
};

export const writerDocumentStats = (editor) => {
  const stats = { words: 0, blocks: 0, headings: 0, assets: 0, patterns: 0, managed: 0, tables: 0 };
  if (!editor) return stats;
  const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, " ", " ").trim();
  stats.words = text ? text.split(/\s+/u).length : 0;
  editor.state.doc.descendants((node) => {
    if (node.isBlock) stats.blocks += 1;
    if (node.type.name === "heading") stats.headings += 1;
    if (node.type.name === "assetBlock") stats.assets += 1;
    if (node.type.name === "patternBlock") stats.patterns += 1;
    if (node.type.name === "managedBlock") stats.managed += 1;
    if (node.type.name === "table") stats.tables += 1;
  });
  return stats;
};

const insertAtomicWriterBlock = (editor, content, { insertAt = null } = {}) => {
  const before = editor.state.doc;
  const hadTrailingParagraph = before.lastChild?.type.name === "paragraph" && before.lastChild.content.size === 0;
  const chain = editor.chain().focus();
  if (Number.isInteger(insertAt) && insertAt >= 0 && insertAt <= before.content.size) {
    chain.insertContentAt(insertAt, content).run();
  } else {
    chain.insertContent(content).run();
  }
  const after = editor.state.doc;
  const trailing = after.lastChild;
  if (!hadTrailingParagraph && trailing?.type.name === "paragraph" && trailing.content.size === 0) {
    const from = after.content.size - trailing.nodeSize;
    editor.view.dispatch(editor.state.tr.delete(from, after.content.size).setMeta("addToHistory", false));
  }
};

export const insertWriterAsset = (editor, asset) => {
  const instanceId = nodeId("asset");
  insertAtomicWriterBlock(editor, {
    type: "assetBlock",
    attrs: {
      instanceId,
      assetId: asset.id,
      src: asset.src,
      alt: asset.alt,
      title: asset.title,
      width: "50",
      crop: "original",
      focal: "center",
      wrap: "none",
      localStaged: Boolean(asset.localStaged),
      contentHash: asset.contentHash || null,
    },
  });
  return instanceId;
};

export const insertWriterPattern = (editor, message, patternType = "warning", patternData = {}, definition = null, options = {}) => {
  const instanceId = nodeId("pattern");
  const entry = patternDefinition(patternType);
  const identity = definition || entry?.definition;
  const insertedAt = options.insertedAt || `browser-local://pattern-insertion/${instanceId}`;
  const provenance = {
    ...(options.provenance || {
      mode: "copy-on-insert",
      source: "article-forge-macro-library",
      propagation: "none",
      insertedFromVersion: identity?.version || null,
      explicitLocalUpdates: [],
      fixtureInitial: false,
      ...(entry?.mapping?.source ? { definitionSource: entry.mapping.source } : {}),
    }),
    insertion_origin: normalizedInsertionOrigin(
      options.insertionOrigin,
      WRITER_PATTERN_INSERTION_ORIGINS.writerSectionGallery,
    ),
  };
  insertAtomicWriterBlock(editor, {
    type: "patternBlock",
    attrs: {
      instanceId,
      patternType,
      message,
      patternData: patternDataJSON(patternData),
      definitionId: identity?.id || null,
      definitionVersion: identity?.version || null,
      patternStructure: patternStructureFingerprint(patternType, patternData),
      lockedPaths: JSON.stringify(entry?.lockedPaths || []),
      editablePaths: JSON.stringify(entry?.editablePaths || []),
      insertedAt,
      provenance: JSON.stringify(provenance),
    },
  }, { insertAt: options.insertAt });
  return instanceId;
};

export const selectWriterNode = (editor, element, expectedType) => {
  if (!editor || !element) return false;
  let position;
  try {
    position = editor.view.posAtDOM(element, 0);
  } catch {
    return false;
  }
  const candidates = [position, position - 1, position + 1].filter((candidate) => candidate >= 0);
  const match = candidates.find((candidate) => editor.state.doc.nodeAt(candidate)?.type.name === expectedType);
  if (match === undefined) return false;
  return editor.chain().focus().setNodeSelection(match).run();
};

export const selectedWriterNode = (editor) => editor?.state.selection?.node || null;

export const updateSelectedWriterNode = (editor, type, attributes) => {
  if (!editor || editor.state.selection.node?.type.name !== type) return false;
  return editor.chain().focus().updateAttributes(type, attributes).run();
};

export const writerJSONKey = (editor) => JSON.stringify(editor?.getJSON() || null);
