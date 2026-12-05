/**
 * Section-editor pattern definitions.
 * Authoring home for reusable section patterns. Insertion (app.js, writer-engine.js)
 * may import this module; this module must never import Writer insertion or Tiptap code.
 */
import {
  EXPANDING_BLOCK_QUOTE_PALETTES,
  EXPANDING_BLOCK_QUOTE_PRESENTATION_FIELDS,
} from "./arrangement-mapping.js";

export const ARTICLE_FORGE_PATTERN_DEFINITIONS_VERSION = "article-forge-pattern-definitions.v5";
export const ARTICLE_FORGE_MACRO_LIBRARY_VERSION = "article-forge-macro-library.v2";
export const WRITER_PATTERN_INSERTION_ORIGINS = Object.freeze({
  macroStudio: "macro-studio",
  writerSectionGallery: "writer-section-gallery",
  compatibilityBackfill: "compatibility-backfill",
});
export const STRUCTURE_ENTRY_POINT_GUIDANCE = "Section patterns shape one section in this draft; macros are built in Macro Studio, then inserted as one local copy.";
const definitionIdentity = (type, version = ARTICLE_FORGE_PATTERN_DEFINITIONS_VERSION) => Object.freeze({
  id: `article-forge.${type}`,
  version,
  structureOwner: "editor",
  valueOwner: "writer",
});

const macroIdentity = (type, version) => Object.freeze({
  id: `article-forge.${type}`,
  version,
  structureOwner: "editor",
  valueOwner: "writer",
});

const macroUpdatePolicy = Object.freeze({
  mode: "copy-on-insert",
  propagation: "never-automatic",
  staleInstanceBehavior: "warn-and-require-explicit-local-update",
  summary: "Existing article instances keep their inserted version until a contributor explicitly updates that local copy.",
});

const HOWTO_PATTERN_DEFINITION_VERSION = 6;

const quickAnswerV1 = Object.freeze({
  definition: macroIdentity("quick-answer", 1),
  type: "quick-answer",
  label: "Quick answer / key takeaways",
  description: "Give readers the outcome before the detailed explanation.",
  preview: "✓",
  status: "Experimental · local",
  owner: "Article Forge",
  readiness: "Local section example.",
  intendedUse: "A short orientation at the beginning of a task article.",
  avoidUse: "Do not use for warnings, policy language, or a full procedure.",
  fields: Object.freeze([
    Object.freeze({ key: "featureName", label: "Feature name", type: "text", required: true }),
    Object.freeze({ key: "readerOutcome", label: "Reader outcome", type: "textarea", required: true }),
  ]),
  lockedPaths: Object.freeze([
    "structure.heading",
    "structure.summaryTemplate",
    "structure.bulletOrder",
    "structure.style",
  ]),
  editablePaths: Object.freeze([
    "patternData.featureName",
    "patternData.readerOutcome",
  ]),
  validationRules: Object.freeze(["featureName required", "readerOutcome required"]),
  structure: Object.freeze({
    kind: "quick_answer",
    heading: "Key takeaways",
    summaryTemplate: "Use {{featureName}} to {{readerOutcome}}.",
    bulletOrder: Object.freeze(["readerOutcome"]),
    style: "compact-bullets",
  }),
  mapping: Object.freeze({
    status: "proposed",
    componentNames: Object.freeze(["SectionTitle", "BodyText"]),
    fieldsVerified: false,
    note: "Component identities follow current local contracts; no writable fields were inferred.",
  }),
  updatePolicy: macroUpdatePolicy,
  insert: Object.freeze({
    message: "",
    data: Object.freeze({ featureName: "", readerOutcome: "" }),
    focus: '[data-macro-field="featureName"]',
  }),
});

const quickAnswerV2 = Object.freeze({
  ...quickAnswerV1,
  definition: macroIdentity("quick-answer", 2),
  fields: Object.freeze([
    ...quickAnswerV1.fields,
    Object.freeze({ key: "importantLimit", label: "Important limit", type: "textarea", required: false }),
  ]),
  editablePaths: Object.freeze([
    ...quickAnswerV1.editablePaths,
    "patternData.importantLimit",
  ]),
  validationRules: Object.freeze([
    ...quickAnswerV1.validationRules,
    "importantLimit optional",
  ]),
  structure: Object.freeze({
    kind: "quick_answer",
    heading: "Quick answer",
    summaryTemplate: "{{featureName}} helps you {{readerOutcome}}.",
    bulletOrder: Object.freeze(["readerOutcome", "importantLimit"]),
    style: "accent-checks",
  }),
  insert: Object.freeze({
    message: "",
    data: Object.freeze({ featureName: "", readerOutcome: "", importantLimit: "" }),
    focus: '[data-macro-field="featureName"]',
  }),
});

const faqGroupV1 = Object.freeze({
  definition: macroIdentity("faq-group", 1),
  type: "faq-group",
  label: "FAQ group",
  description: "Collect related reader questions in an accessible expandable presentation.",
  preview: "?",
  status: "Experimental · local",
  owner: "Article Forge",
  readiness: "Local section example.",
  intendedUse: "Related short questions that belong in one article section.",
  avoidUse: "Do not hide a required instruction, safety warning, or the primary answer in an expander.",
  fields: Object.freeze([
    Object.freeze({
      key: "entries",
      label: "Questions and answers",
      type: "repeater",
      required: true,
      minItems: 1,
      itemFields: Object.freeze([
        Object.freeze({ key: "question", label: "Question", required: true }),
        Object.freeze({ key: "answer", label: "Answer", required: true }),
      ]),
    }),
  ]),
  lockedPaths: Object.freeze([
    "structure.container",
    "structure.entryOrder",
    "structure.minimumEntries",
    "structure.style",
  ]),
  editablePaths: Object.freeze([
    "patternData.entries.*.question",
    "patternData.entries.*.answer",
  ]),
  validationRules: Object.freeze([
    "at least one entry",
    "every question required",
    "every answer required",
  ]),
  structure: Object.freeze({
    kind: "faq_group",
    container: "accessible-details-list",
    entryOrder: Object.freeze(["question", "answer"]),
    minimumEntries: 1,
    style: "subtle-dividers-and-chevron",
  }),
  mapping: Object.freeze({
    status: "component-verified-fields-unverified",
    componentNames: Object.freeze(["AccordionMenu"]),
    fieldsVerified: false,
    note: "AccordionMenu identity is contract-backed; writable fields remain deliberately unverified.",
  }),
  updatePolicy: macroUpdatePolicy,
  insert: Object.freeze({
    message: "",
    data: Object.freeze({ entries: Object.freeze([Object.freeze({ question: "", answer: "" })]) }),
    focus: '[data-macro-field="entries.0.question"]',
  }),
});

const navigationProcedureV1 = Object.freeze({
  definition: macroIdentity("navigation-procedure", 1),
  type: "navigation-procedure",
  label: "Navigation procedure",
  description: "Turn one product navigation action into a predictable numbered procedure.",
  preview: "1—3",
  status: "Experimental · local",
  owner: "Article Forge",
  readiness: "Experimental browser-local composition using existing procedure presentation.",
  intendedUse: "A short route from a known starting area to one destination and action.",
  avoidUse: "Do not use for branching workflows, multiple destinations, or policy judgment.",
  fields: Object.freeze([
    Object.freeze({ key: "startingArea", label: "Starting area", type: "text", required: true }),
    Object.freeze({ key: "destination", label: "Destination", type: "text", required: true }),
    Object.freeze({ key: "action", label: "Action", type: "textarea", required: true }),
    Object.freeze({ key: "screenshot", label: "Screenshot", type: "asset", required: false }),
    Object.freeze({ key: "relatedArticle", label: "Related article", type: "text", required: false }),
  ]),
  lockedPaths: Object.freeze([
    "structure.heading",
    "structure.steps",
    "structure.screenshotPlacement",
    "structure.relatedArticlePlacement",
    "structure.style",
  ]),
  editablePaths: Object.freeze([
    "patternData.startingArea",
    "patternData.destination",
    "patternData.action",
    "patternData.screenshot",
    "patternData.relatedArticle",
  ]),
  validationRules: Object.freeze([
    "startingArea required",
    "destination required",
    "action required",
    "screenshot optional",
    "relatedArticle optional",
  ]),
  structure: Object.freeze({
    kind: "navigation_procedure",
    heading: "Navigate there",
    steps: Object.freeze(["Open {{startingArea}}", "Choose {{destination}}", "{{action}}"]),
    screenshotPlacement: "after-step-2",
    relatedArticlePlacement: "after-procedure",
    style: "existing-numbered-procedure",
  }),
  mapping: Object.freeze({
    status: "proposed-mixed-contract",
    componentNames: Object.freeze(["SectionTitle", "StepByStepGrid", "ImageField", "BodyText"]),
    fieldsVerified: false,
    note: "The component sequence is proposed; optional assets and writable fields are not inferred.",
  }),
  updatePolicy: macroUpdatePolicy,
  insert: Object.freeze({
    message: "",
    data: Object.freeze({ startingArea: "", destination: "", action: "", screenshot: "", relatedArticle: "" }),
    focus: '[data-macro-field="startingArea"]',
  }),
});

export const MACRO_LIBRARY_PATTERNS = Object.freeze([
  quickAnswerV2,
  faqGroupV1,
  navigationProcedureV1,
]);

export const MACRO_DEFINITION_HISTORY = Object.freeze({
  "quick-answer": Object.freeze({ 1: quickAnswerV1, 2: quickAnswerV2 }),
  "faq-group": Object.freeze({ 1: faqGroupV1 }),
  "navigation-procedure": Object.freeze({ 1: navigationProcedureV1 }),
});

export const PATTERN_TYPE_LABELS = Object.freeze({
  note: "Warning",
  warning: "Warning",
  "summary-card": "Summary card",
  "summary-with-steps": "How-to section",
  "step-by-step": "Expandable steps",
  "expandable-detail": "Expandable detail",
  "quick-answer": "Quick answer / key takeaways",
  "faq-group": "FAQ group",
  "navigation-procedure": "Navigation procedure",
});

export const patternTypeLabel = (type) => PATTERN_TYPE_LABELS[type] || "Section pattern";

// Keep saved note identities intact while resolving their rendering and mapping
// through the single callout contract.
export const canonicalPatternType = (type) => type === "note" ? "warning" : type;

export const SECTION_EDITOR_PATTERNS = Object.freeze([
  {
    definition: definitionIdentity("summary-card"),
    type: "summary-card",
    label: "Summary card",
    description: "Pair a concise summary with an image.",
    preview: "▤",
    status: "Prototype",
    insert: {
      message: "",
      data: { heading: "", body: "", assetId: "" },
      focus: '[data-pattern-inline-field="card-heading"]',
    },
  },
  {
    definition: definitionIdentity("summary-with-steps", HOWTO_PATTERN_DEFINITION_VERSION),
    type: "summary-with-steps",
    label: "How-to section",
    galleryLabel: "Add How-to section",
    description: "Lead with a quick overview, then tuck detailed instructions below.",
    preview: "▤  1—3",
    status: "Experimental · local",
    owner: "Article Forge",
    readiness: "Approved render contract with contributor field names deliberately unverified against Storyblok schema.",
    intendedUse: "One concise summary followed by two to ten detailed procedural steps.",
    avoidUse: "Do not use for warnings, branching procedures, or content that must remain visible without disclosure.",
    fields: Object.freeze([
      Object.freeze({
        key: "summaryCards",
        label: "Summary",
        type: "repeater",
        required: true,
        minItems: 1,
        maxItems: 1,
        itemFields: Object.freeze([
          Object.freeze({ key: "heading", label: "Summary heading", required: true }),
          Object.freeze({ key: "body", label: "Summary body", required: true }),
          Object.freeze({ key: "assetId", label: "Summary image", required: false }),
        ]),
      }),
      Object.freeze({
        key: "steps",
        label: "Detailed steps",
        type: "repeater",
        required: true,
        minItems: 2,
        maxItems: 10,
        itemFields: Object.freeze([
          Object.freeze({ key: "instruction", label: "Instruction", required: true }),
          Object.freeze({ key: "assetId", label: "Step image", required: false }),
        ]),
      }),
    ]),
    lockedPaths: Object.freeze([
      "structure.summary",
      "structure.disclosure",
      "structure.disclosure.behavior",
      "structure.disclosure.colors",
      "structure.disclosure.collapsed",
      "structure.disclosure.expanded",
    ]),
    editablePaths: Object.freeze([
      "patternData.summaryCards.*.heading",
      "patternData.summaryCards.*.body",
      "patternData.summaryCards.*.assetId",
      "patternData.steps.*.instruction",
      "patternData.steps.*.assetId",
    ]),
    validationRules: Object.freeze([
      "summaryHeading required",
      "summaryBody required",
      "summaryImage optional",
      "two to ten steps",
      "every step instruction required",
      "every step image optional",
    ]),
    structure: Object.freeze({
      kind: "how_to_section",
      summary: Object.freeze({
        heading: Object.freeze({ component: "SectionTitle", field: "SectionHeader" }),
        body: Object.freeze({ component: "BodyText", field: "ArticleText" }),
        image: Object.freeze({ component: "ImageField", field: "ImageAsset", optional: true }),
      }),
      disclosure: Object.freeze({
        component: "ExpandingBlockQuote",
        behavior: Object.freeze({
          expandButtonCopy: "Show detailed steps",
          collapseButtonCopy: "Hide detailed steps",
          collapseButtonCopyStatus: "local-copy",
          boldify: true,
          buttonify: true,
          inlineExpandCopy: true,
          removeDefaultText: false,
        }),
        colors: Object.freeze({
          // Single background for both states. Storyblok has no second background field.
          background: "#f6f7f8",
          border: "#008561",
          fontAndBorder: "#008561",
        }),
        collapsed: Object.freeze({ component: null, empty: true }),
        expanded: Object.freeze({
          component: "StepByStepGrid",
          minimumRows: 2,
          maximumRows: 10,
          row: Object.freeze({
            instruction: Object.freeze({ component: "BodyText", field: "ArticleText" }),
            image: Object.freeze({ component: "ImageField", field: "ImageAsset", optional: true }),
            storesStepNumber: false,
          }),
        }),
      }),
    }),
    mapping: Object.freeze({
      status: "approved-render-contract-fields-unverified",
      componentNames: Object.freeze(["SectionTitle", "BodyText", "ImageField", "ExpandingBlockQuote", "StepByStepGrid"]),
      fieldsVerified: false,
      expandingBlockQuoteFields: EXPANDING_BLOCK_QUOTE_PRESENTATION_FIELDS,
      palettes: EXPANDING_BLOCK_QUOTE_PALETTES,
      paletteStorageShape: "unverified",
      note: "Local presentation only.",
    }),
    updatePolicy: macroUpdatePolicy,
    insert: {
      message: "",
      data: {
        summaryCards: [{ heading: "", body: "", assetId: "" }],
        summary: "Show detailed steps",
        steps: [
          { instruction: "", assetId: "" },
          { instruction: "", assetId: "" },
          { instruction: "", assetId: "" },
        ],
      },
      focus: '[data-pattern-inline-field="summary-heading"]',
    },
  },
  {
    definition: definitionIdentity("expandable-detail"),
    type: "expandable-detail",
    label: "Expandable detail",
    description: "Add basic detail or a How & why section.",
    preview: "⌄",
    status: "Prototype",
    insert: {
      message: "",
      data: { variant: "basic", title: "", summary: "", body: "", purpose: "", whatToAdd: "" },
      focus: '[data-pattern-inline-field="detail-title"]',
    },
  },
  {
    definition: definitionIdentity("step-by-step"),
    type: "step-by-step",
    label: "Expandable steps",
    description: "Build a variable-length procedure behind an expand control.",
    preview: "1  2  3",
    status: "Prototype",
    insert: {
      message: "",
      data: {
        summary: "Show detailed steps",
        steps: [
          { instruction: "", assetId: "" },
          { instruction: "", assetId: "" },
          { instruction: "", assetId: "" },
        ],
      },
      focus: '[data-pattern-inline-field="step-instruction"]',
    },
  },
  {
    definition: definitionIdentity("warning"),
    type: "warning",
    label: "Warning",
    galleryLabel: "Add Warning",
    description: "Call out a risk or required action.",
    preview: "!",
    status: "Prototype",
    insert: {
      message: "",
      data: {},
      focus: '[data-pattern-inline-field="message"]',
    },
  },
]);

const RETIRED_CONTRIBUTOR_PATTERN_TYPES = new Set([
  "summary-card",
  "expandable-detail",
  "step-by-step",
]);

export const RETIRED_SECTION_EDITOR_PATTERNS = Object.freeze(
  SECTION_EDITOR_PATTERNS.filter(({ type }) => RETIRED_CONTRIBUTOR_PATTERN_TYPES.has(type)),
);

export const CONTRIBUTOR_SECTION_EDITOR_PATTERNS = Object.freeze(
  SECTION_EDITOR_PATTERNS.filter(({ type }) => !RETIRED_CONTRIBUTOR_PATTERN_TYPES.has(type)),
);

export const WRITER_SECTION_GALLERY_DEFINITIONS = Object.freeze([
  ...CONTRIBUTOR_SECTION_EDITOR_PATTERNS, ...MACRO_LIBRARY_PATTERNS,
]);

const IMPORTED_PATTERN_DEFINITIONS = Object.freeze({
  note: SECTION_EDITOR_PATTERNS.find(({ type }) => type === "warning"),
});

export const patternInsertDefinition = (type) =>
  [...CONTRIBUTOR_SECTION_EDITOR_PATTERNS, ...MACRO_LIBRARY_PATTERNS]
    .find((definition) => definition.type === type)?.insert;

export const patternDefinition = (type) =>
  SECTION_EDITOR_PATTERNS.find((definition) => definition.type === type)
    || MACRO_LIBRARY_PATTERNS.find((definition) => definition.type === type)
    || IMPORTED_PATTERN_DEFINITIONS[type]
    || null;

export const macroDefinitionAtVersion = (type, version) =>
  MACRO_DEFINITION_HISTORY[type]?.[Number(version)] || null;

export const isMacroLibraryPattern = (type) => Boolean(
  MACRO_DEFINITION_HISTORY[String(type || "")],
);

const normalizedText = (value) => String(value ?? "").replace(/\s+/gu, " ").trim();

export const normalizePatternValues = (definition, values = {}) => Object.fromEntries(
  (definition?.fields || []).map((field) => {
    if (field.type === "repeater") {
      const entries = Array.isArray(values[field.key]) ? values[field.key] : [];
      return [field.key, entries.map((entry) => Object.fromEntries(
        field.itemFields.map((item) => [item.key, normalizedText(entry?.[item.key])]),
      ))];
    }
    return [field.key, normalizedText(values[field.key])];
  }),
);

const validatePatternValuesAgainstDefinition = (definition, values = {}) => {
  if (!definition) {
    return { valid: false, values: {}, errors: [{ path: "definitionVersion", message: "Section pattern is unavailable." }] };
  }
  const normalized = normalizePatternValues(definition, values);
  const errors = [];
  definition.fields?.forEach((field) => {
    const value = normalized[field.key];
    if (field.type === "repeater") {
      if (value.length < (field.minItems || 0)) {
        errors.push({ path: field.key, message: `Add at least ${field.minItems} question and answer.` });
      }
      value.forEach((entry, index) => field.itemFields.forEach((item) => {
        if (item.required && !entry[item.key]) {
          errors.push({
            path: `${field.key}.${index}.${item.key}`,
            message: `${item.label} ${index + 1} is required.`,
          });
        }
      }));
      return;
    }
    if (field.required && !value) {
      errors.push({ path: field.key, message: `${field.label} is required.` });
    }
  });
  return { valid: errors.length === 0, values: normalized, errors };
};

export const validatePatternValues = (type, values = {}, version = null) => {
  const definition = version === null
    ? patternDefinition(type)
    : macroDefinitionAtVersion(type, version);
  return validatePatternValuesAgainstDefinition(definition, values);
};

export const resolveEditablePatternPaths = (definition, values = {}) => (
  (definition?.editablePaths || []).flatMap((path) => {
    const wildcard = /^patternData\.([^.]+)\.\*\.(.+)$/u.exec(path);
    if (!wildcard) return [path];
    const entries = Array.isArray(values[wildcard[1]]) ? values[wildcard[1]] : [];
    return entries.map((_entry, index) => `patternData.${wildcard[1]}.${index}.${wildcard[2]}`);
  })
);

export const validateMacroDefinition = (definition) => {
  const errors = [];
  const add = (path, message) => errors.push({ path, message });
  if (!definition || typeof definition !== "object") {
    return [{ path: "definition", message: "Macro must be an object." }];
  }
  const type = String(definition.type || "");
  if (!type) add("type", "Macro type is required.");
  if (definition.definition?.id !== `article-forge.${type}`) {
    add("definition.id", "Macro ID must match the macro type.");
  }
  if (!Number.isInteger(Number(definition.definition?.version)) || Number(definition.definition?.version) < 1) {
    add("definition.version", "Macro version must be a positive integer.");
  }
  if (!definition.structure || typeof definition.structure !== "object") {
    add("structure", "Locked macro structure is required.");
  }
  if (definition.updatePolicy?.mode !== "copy-on-insert" || definition.updatePolicy?.propagation !== "never-automatic") {
    add("updatePolicy", "Macro updates must be copy-on-insert and never automatic.");
  }
  if (!Array.isArray(definition.fields) || !definition.fields.length) {
    add("fields", "At least one contributor field is required.");
  }
  const fieldKeys = new Set();
  const expectedEditablePaths = new Set();
  (definition.fields || []).forEach((field, fieldIndex) => {
    const base = `fields[${fieldIndex}]`;
    if (!field?.key) add(`${base}.key`, "Field key is required.");
    if (fieldKeys.has(field?.key)) add(`${base}.key`, "Field keys must be unique.");
    fieldKeys.add(field?.key);
    if (field.type === "repeater") {
      if (!Number.isInteger(Number(field.minItems)) || Number(field.minItems) < 1) {
        add(`${base}.minItems`, "Repeating fields must retain at least one item.");
      }
      if (field.maxItems !== undefined && (
        !Number.isInteger(Number(field.maxItems))
        || Number(field.maxItems) < Number(field.minItems)
      )) {
        add(`${base}.maxItems`, "Repeating-field maximum must be an integer at or above its minimum.");
      }
      if (!Array.isArray(field.itemFields) || !field.itemFields.length) {
        add(`${base}.itemFields`, "Repeating fields require item fields.");
      }
      const itemKeys = new Set();
      (field.itemFields || []).forEach((item, itemIndex) => {
        if (!item?.key) add(`${base}.itemFields[${itemIndex}].key`, "Repeater item key is required.");
        if (itemKeys.has(item?.key)) add(`${base}.itemFields[${itemIndex}].key`, "Repeater item keys must be unique.");
        itemKeys.add(item?.key);
        expectedEditablePaths.add(`patternData.${field.key}.*.${item.key}`);
      });
    } else {
      if (!["text", "textarea", "asset"].includes(field.type)) {
        add(`${base}.type`, "Field type must be text, textarea, asset, or repeater.");
      }
      expectedEditablePaths.add(`patternData.${field.key}`);
    }
  });
  const lockedPaths = definition.lockedPaths || [];
  const editablePaths = definition.editablePaths || [];
  if (!Array.isArray(lockedPaths) || !lockedPaths.length || lockedPaths.some((path) => !String(path).startsWith("structure."))) {
    add("lockedPaths", "Locked paths must explicitly name structure fields.");
  }
  if (!Array.isArray(editablePaths) || !editablePaths.length || editablePaths.some((path) => !String(path).startsWith("patternData."))) {
    add("editablePaths", "Editable paths must explicitly name contributor values.");
  }
  if (new Set(lockedPaths).size !== lockedPaths.length) add("lockedPaths", "Locked paths must be unique.");
  if (new Set(editablePaths).size !== editablePaths.length) add("editablePaths", "Editable paths must be unique.");
  expectedEditablePaths.forEach((path) => {
    if (!editablePaths.includes(path)) add("editablePaths", `Missing contributor path ${path}.`);
  });
  editablePaths.forEach((path) => {
    if (!expectedEditablePaths.has(path)) add("editablePaths", `Undeclared contributor path ${path}.`);
  });
  if (!Array.isArray(definition.mapping?.componentNames) || !definition.mapping.componentNames.length) {
    add("mapping.componentNames", "At least one proposed or verified component identity is required.");
  }
  if (typeof definition.mapping?.fieldsVerified !== "boolean") {
    add("mapping.fieldsVerified", "Field-mapping verification must be explicit.");
  }
  if (definition.structure?.kind === "how_to_section") {
    const colors = definition.structure.disclosure?.colors || {};
    const behavior = definition.structure.disclosure?.behavior || {};
    const paletteMembership = [
      ["background", "ColorSelect"],
      ["border", "BorderColorSelect"],
      ["fontAndBorder", "FontAndBorderColor"],
    ];
    if ("collapsedBackground" in colors || "expandedBackground" in colors) {
      add("structure.disclosure.colors", "The How-to contract has one background; collapsed and expanded backgrounds are not writable Storyblok fields.");
    }
    paletteMembership.forEach(([colorKey, paletteName]) => {
      const allowed = EXPANDING_BLOCK_QUOTE_PALETTES[paletteName] || [];
      if (!allowed.includes(colors[colorKey])) {
        add(
          `structure.disclosure.colors.${colorKey}`,
          `${colors[colorKey] || "(missing)"} is not a member of the ${paletteName} palette.`,
        );
      }
    });
    if (behavior.expandButtonCopy !== "Show detailed steps") {
      add("structure.disclosure.behavior.expandButtonCopy", "The How-to expand label must remain Show detailed steps.");
    }
    if (behavior.collapseButtonCopy !== "Hide detailed steps") {
      add("structure.disclosure.behavior.collapseButtonCopy", "The approved How-to collapse label is Hide detailed steps.");
    }
    if (behavior.collapseButtonCopyStatus !== "local-copy") {
      add("structure.disclosure.behavior.collapseButtonCopyStatus", "Use the local collapse label.");
    }
  }
  return errors;
};

export const validateMacroLibraryDefinitions = ({
  library = MACRO_LIBRARY_PATTERNS,
  history = MACRO_DEFINITION_HISTORY,
} = {}) => {
  const errors = [];
  const libraryTypes = new Set();
  const libraryIds = new Set();
  library.forEach((definition, index) => {
    validateMacroDefinition(definition).forEach((error) => errors.push({
      ...error,
      path: `library[${index}].${error.path}`,
    }));
    if (libraryTypes.has(definition.type)) errors.push({ path: `library[${index}].type`, message: "Library macro types must be unique." });
    if (libraryIds.has(definition.definition?.id)) errors.push({ path: `library[${index}].definition.id`, message: "Library macro IDs must be unique." });
    libraryTypes.add(definition.type);
    libraryIds.add(definition.definition?.id);
    const versions = Object.values(history[definition.type] || {});
    versions.forEach((historical, versionIndex) => {
      validateMacroDefinition(historical).forEach((error) => errors.push({
        ...error,
        path: `history.${definition.type}[${versionIndex}].${error.path}`,
      }));
      if (historical.type !== definition.type || historical.definition?.id !== definition.definition?.id) {
        errors.push({ path: `history.${definition.type}[${versionIndex}]`, message: "Historical identity must match the current macro." });
      }
    });
    const newest = Math.max(...versions.map((historical) => Number(historical.definition?.version)));
    if (newest !== Number(definition.definition?.version)) {
      errors.push({ path: `library[${index}].definition.version`, message: "The library must expose the newest retained version." });
    }
  });
  Object.keys(history).forEach((type) => {
    if (!libraryTypes.has(type)) errors.push({ path: `history.${type}`, message: "Every retained macro history needs a current library entry." });
  });
  return { valid: errors.length === 0, errors };
};

const canonicalValue = (value) => {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]),
  );
};

const canonical = (value) => JSON.stringify(canonicalValue(value));

export const patternDefinitionDiff = (type, fromVersion, toVersion = null) => {
  const before = macroDefinitionAtVersion(type, fromVersion);
  const after = toVersion === null
    ? patternDefinition(type)
    : macroDefinitionAtVersion(type, toVersion);
  if (!before || !after) return [];
  const changes = [];
  if (before.structure?.heading !== after.structure?.heading) {
    changes.push({
      kind: "structure",
      label: "Preset heading",
      from: before.structure?.heading || "None",
      to: after.structure?.heading || "None",
    });
  }
  if (before.structure?.style !== after.structure?.style) {
    changes.push({
      kind: "style",
      label: "Preset styling",
      from: before.structure?.style || "None",
      to: after.structure?.style || "None",
    });
  }
  const previousFields = new Set((before.fields || []).map(({ key }) => key));
  (after.fields || []).forEach((field) => {
    if (!previousFields.has(field.key)) {
      changes.push({
        kind: "field",
        label: field.label,
        from: "Not present",
        to: field.required ? "Required field" : "Optional field",
      });
    }
  });
  if (!changes.length && canonical(before.structure) !== canonical(after.structure)) {
    changes.push({ kind: "structure", label: "Locked structure", from: `v${fromVersion}`, to: `v${after.definition.version}` });
  }
  return changes;
};

export const patternStaleStatus = ({ patternType, definitionVersion } = {}) => {
  const current = patternDefinition(patternType);
  const inserted = Number(definitionVersion);
  const available = Number(current?.definition?.version);
  const stale = isMacroLibraryPattern(patternType)
    && Number.isInteger(inserted)
    && Number.isInteger(available)
    && inserted < available;
  return {
    stale,
    patternType,
    definitionId: current?.definition?.id || null,
    insertedVersion: Number.isInteger(inserted) ? inserted : null,
    currentVersion: Number.isInteger(available) ? available : null,
    changes: stale ? patternDefinitionDiff(patternType, inserted, available) : [],
  };
};

const fieldKind = (field) => String(field?.type || "text");

export const planPatternDefinitionUpdate = ({ previousDefinition, nextDefinition, patternData } = {}) => {
  const conflicts = [];
  const addConflict = (path, message) => {
    if (!conflicts.some((conflict) => conflict.path === path && conflict.message === message)) {
      conflicts.push({ path, message });
    }
  };
  if (!previousDefinition || !nextDefinition) {
    addConflict("definitionVersion", "Both the inserted and target section patterns must be available before updating.");
    return {
      ok: false,
      definition: nextDefinition || null,
      values: null,
      validation: validatePatternValuesAgainstDefinition(nextDefinition, patternData),
      conflicts,
    };
  }
  const previousVersion = Number(previousDefinition.definition?.version);
  const nextVersion = Number(nextDefinition.definition?.version);
  if (
    previousDefinition.type !== nextDefinition.type
    || previousDefinition.definition?.id !== nextDefinition.definition?.id
  ) {
    addConflict("definition.id", "Section pattern identity cannot change during an instance update.");
  }
  if (!Number.isInteger(previousVersion) || !Number.isInteger(nextVersion) || nextVersion <= previousVersion) {
    addConflict("definition.version", "The target section pattern must have a newer integer version.");
  }
  validateMacroDefinition(nextDefinition).forEach(({ path, message }) => {
    addConflict(`definition.${path}`, message);
  });

  const previousFields = new Map((previousDefinition.fields || []).map((field) => [field.key, field]));
  const nextFields = new Map((nextDefinition.fields || []).map((field) => [field.key, field]));
  previousFields.forEach((previousField, key) => {
    const nextField = nextFields.get(key);
    if (!nextField) {
      addConflict(
        key,
        `${previousField.label || key} is not available in v${nextVersion}; updating would discard its contributor value.`,
      );
      return;
    }
    if (fieldKind(previousField) !== fieldKind(nextField)) {
      addConflict(
        key,
        `${previousField.label || key} changes from ${fieldKind(previousField)} to ${fieldKind(nextField)} in v${nextVersion}; its value cannot be reinterpreted automatically.`,
      );
      return;
    }
    if (fieldKind(previousField) !== "repeater") return;
    const nextItems = new Map((nextField.itemFields || []).map((item) => [item.key, item]));
    (previousField.itemFields || []).forEach((previousItem) => {
      const nextItem = nextItems.get(previousItem.key);
      if (!nextItem) {
        addConflict(
          `${key}.*.${previousItem.key}`,
          `${previousItem.label || previousItem.key} is not available in v${nextVersion}; updating would discard its contributor value.`,
        );
        return;
      }
      if (fieldKind(previousItem) !== fieldKind(nextItem)) {
        addConflict(
          `${key}.*.${previousItem.key}`,
          `${previousItem.label || previousItem.key} changes shape in v${nextVersion}; its value cannot be reinterpreted automatically.`,
        );
      }
    });
  });

  const values = patternData && typeof patternData === "object" ? patternData : {};
  Object.keys(values).forEach((key) => {
    if (!previousFields.has(key) && !nextFields.has(key)) {
      addConflict(key, `${key} is not declared by the inserted section pattern and cannot be discarded automatically.`);
    }
  });
  previousFields.forEach((field, key) => {
    if (fieldKind(field) !== "repeater") return;
    const declaredItems = new Set((field.itemFields || []).map((item) => item.key));
    const entries = Array.isArray(values[key]) ? values[key] : [];
    entries.forEach((entry, index) => {
      Object.keys(entry && typeof entry === "object" ? entry : {}).forEach((itemKey) => {
        if (!declaredItems.has(itemKey)) {
          addConflict(
            `${key}.${index}.${itemKey}`,
            `${itemKey} is not declared by the inserted section pattern and cannot be discarded automatically.`,
          );
        }
      });
    });
  });

  const validation = validatePatternValuesAgainstDefinition(nextDefinition, values);
  validation.errors.forEach(({ path, message }) => addConflict(path, message));
  return {
    ok: validation.valid && conflicts.length === 0,
    definition: nextDefinition,
    values: validation.valid && conflicts.length === 0 ? validation.values : null,
    validation,
    conflicts,
  };
};

export const planExplicitPatternUpdate = ({ patternType, definitionVersion, patternData } = {}) => {
  const stale = patternStaleStatus({ patternType, definitionVersion });
  if (!stale.stale) {
    const futureVersion = stale.insertedVersion !== null
      && stale.currentVersion !== null
      && stale.insertedVersion > stale.currentVersion;
    return {
      ok: false,
      stale,
      conflicts: [],
      error: futureVersion
        ? "Section pattern instance uses a version newer than this library; automatic interpretation is unavailable."
        : "Section pattern instance is already current.",
    };
  }
  return {
    ...planPatternDefinitionUpdate({
      previousDefinition: macroDefinitionAtVersion(patternType, definitionVersion),
      nextDefinition: patternDefinition(patternType),
      patternData,
    }),
    stale,
  };
};

export const macroStructureFingerprint = (type, version = null) => {
  const definition = version === null
    ? patternDefinition(type)
    : macroDefinitionAtVersion(type, version);
  if (!definition) return "{}";
  return JSON.stringify({
    definitionId: definition.definition.id,
    version: definition.definition.version,
    structure: definition.structure,
  });
};

export const patternStructureFingerprint = (type, value) => {
  const data = value && typeof value === "object" ? value : {};
  if (isMacroLibraryPattern(type)) return macroStructureFingerprint(type);
  if (type === "summary-with-steps") {
    return JSON.stringify({
      summaryCards: Math.max(1, Math.min(2, Array.isArray(data.summaryCards) ? data.summaryCards.length : 1)),
      steps: Math.max(1, Array.isArray(data.steps) ? data.steps.length : 1),
    });
  }
  if (type === "step-by-step") {
    return JSON.stringify({ steps: Math.max(1, Array.isArray(data.steps) ? data.steps.length : 1) });
  }
  if (type === "expandable-detail") {
    return JSON.stringify({ variant: data.variant === "how-why" ? "how-why" : "basic" });
  }
  return "{}";
};
