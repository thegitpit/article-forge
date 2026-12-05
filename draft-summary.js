export const DRAFT_SUMMARY_VERSION = "article-forge-draft-summary.v1";
export const DRAFT_SUMMARY_KEY = "af.demo.guides.draft-summary.v1";
const MAX_SERIALIZED_LENGTH = 300000;
const exactKeys = (value, required, optional = []) => value !== null && typeof value === "object"
  && !Array.isArray(value) && required.every((key) => Object.hasOwn(value, key))
  && Object.keys(value).every((key) => [...required, ...optional].includes(key));
const text = (value, max, min = 0) => typeof value === "string" && value.length >= min && value.length <= max;
const count = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 100000;
const identity = (value) => value === null || text(value, 160, 1);
const version = (value) => value === null || text(value, 120, 1) || (Number.isSafeInteger(value) && value > 0);
const guideDocumentId = (value) => typeof value === "string" && ["existing","sections","review"].includes(value);

export const isDraftSummary = (value) => exactKeys(value,
  ["schema_version", "saved_at", "title", "start_kind", "article_health", "preview_state", "review_state", "section_instances"],
  ["source_article_id", "source_article_path", "document_id"])
  && value.schema_version === DRAFT_SUMMARY_VERSION
  && text(value.saved_at, 24) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value.saved_at)
  && Number.isFinite(Date.parse(value.saved_at)) && new Date(value.saved_at).toISOString() === value.saved_at
  && text(value.title, 240) && ["existing", "template", "blank"].includes(value.start_kind)
  && (!Object.hasOwn(value, "document_id") || (value.start_kind === "existing" && guideDocumentId(value.document_id)))
  && (!Object.hasOwn(value, "source_article_id") || text(value.source_article_id, 160, 1))
  && (!Object.hasOwn(value, "source_article_path") || (text(value.source_article_path, 2048, 1) && value.source_article_path.startsWith("/")))
  && exactKeys(value.article_health, ["blockers", "warnings", "coverage"])
  && count(value.article_health.blockers) && count(value.article_health.warnings)
  && ["complete", "partial", "unavailable"].includes(value.article_health.coverage)
  && ["never_built", "fresh", "stale"].includes(value.preview_state)
  && ["draft", "ready"].includes(value.review_state)
  && Array.isArray(value.section_instances) && value.section_instances.length <= 500
  && value.section_instances.every((item) => exactKeys(item, ["definition_id", "definition_version", "instance_id", "validation_state"])
    && identity(item.definition_id) && version(item.definition_version) && identity(item.instance_id)
    && ["valid", "invalid", "unknown"].includes(item.validation_state));

// Only Writer supplies these inputs. Explicit projection keeps content and validation messages out.
export const createDraftSummary = ({ savedAt, title, startKind, documentId, sourceArticleId, sourceArticlePath, health,
  previewState, reviewState, document, patternReceipts = [] }) => {
  const receipts = new Map(patternReceipts.map((receipt) => [receipt.instance_id, receipt]));
  const instances = [];
  const visit = (node) => {
    if (node.type === "patternBlock") {
      const attrs = node.attrs || {};
      const receipt = receipts.get(attrs.instanceId);
      instances.push({
        definition_id: attrs.definitionId || null,
        definition_version: attrs.definitionVersion || null,
        instance_id: attrs.instanceId || null,
        validation_state: receipt?.validation?.valid === true ? "valid" : receipt?.validation?.valid === false ? "invalid" : "unknown",
      });
    }
    (node.content || []).forEach(visit);
  };
  visit(document || {});
  const summary = {
    schema_version: DRAFT_SUMMARY_VERSION, saved_at: savedAt, title: String(title || "").slice(0, 240), start_kind: startKind,
    ...(documentId !== undefined ? { document_id: documentId } : {}),
    ...(sourceArticleId ? { source_article_id: sourceArticleId } : {}),
    ...(sourceArticlePath ? { source_article_path: sourceArticlePath } : {}),
    article_health: {
      blockers: health?.summary?.blocker ?? 0, warnings: health?.summary?.warning ?? 0,
      coverage: !health || health.status === "unavailable" || !health.coverage?.length ? "unavailable"
        : health.coverage.some((item) => item.verdict === "unknown") ? "partial" : "complete",
    },
    preview_state: previewState === "current" ? "fresh" : previewState,
    review_state: reviewState,
    section_instances: instances,
  };
  return isDraftSummary(summary) ? summary : null;
};

export const removeDraftSummary = (storage) => {
  try { storage?.removeItem(DRAFT_SUMMARY_KEY); } catch { /* Unavailable browser storage. */ }
};
export const writeDraftSummary = (storage, summary) => {
  if (!isDraftSummary(summary)) { removeDraftSummary(storage); return false; }
  try {
    if (!storage) return false;
    storage.setItem(DRAFT_SUMMARY_KEY, JSON.stringify(summary));
    return true;
  } catch { removeDraftSummary(storage); return false; }
};
export const readDraftSummaryState = (storage) => {
  let serialized;
  try {
    if (!storage) return { summary: null, state: "unavailable" };
    serialized = storage.getItem(DRAFT_SUMMARY_KEY);
  } catch { return { summary: null, state: "unavailable" }; }
  try {
    if (!serialized || serialized.length > MAX_SERIALIZED_LENGTH) return { summary: null, state: "empty" };
    const value = JSON.parse(serialized);
    return isDraftSummary(value) ? { summary: value, state: "saved" } : { summary: null, state: "empty" };
  } catch { return { summary: null, state: "empty" }; }
};
export const readDraftSummary = (storage) => readDraftSummaryState(storage).summary;

const element = (tag, value, className) => {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
};
export const renderContinue = (root, summary, state = "empty") => {
  if (!root) return;
  const savedSummary = isDraftSummary(summary);
  const draftTarget = savedSummary ? summary.document_id || summary.start_kind : null;
  root.replaceChildren(element("h2", savedSummary ? "Continue writing" : "Start writing"));
  root.dataset.draftSummaryState = savedSummary ? "saved" : state === "unavailable" ? "unavailable" : "empty";
  const tools = root.ownerDocument.querySelector('[data-home-slot="tools"]');
  if (tools) {
    if (savedSummary) tools.dataset.draftTarget = draftTarget;
    else delete tools.dataset.draftTarget;
  }
  const actions = element("div", undefined, "continue-actions");
  const link = (label, path) => { const node = element("a", label); node.href = path; actions.append(node); };
  if (savedSummary) {
    root.append(element("h3", summary.title || "Untitled article"));
    const saved = element("time", `Saved ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(summary.saved_at))}`);
    saved.dateTime = summary.saved_at;
    const { blockers, warnings, coverage } = summary.article_health;
    const health = coverage === "unavailable" ? "Article health not checked yet"
      : `Article health: ${blockers} ${blockers === 1 ? "blocker" : "blockers"} · ${warnings} ${warnings === 1 ? "warning" : "warnings"}${coverage === "partial" ? " (partial check)" : ""}`;
    const preview = { fresh: "up to date", stale: "out of date", never_built: "not built yet" }[summary.preview_state];
    root.append(saved, element("p", `${health} · Preview ${preview} · ${summary.review_state === "ready" ? "Ready for review" : "Draft"}`, "continue-status"));
    const draftPath = `/?draft=${draftTarget}`;
    link("Resume writing", draftPath);
    if (blockers + warnings > 0 || coverage !== "complete") link("Check article health", `${draftPath}&tool=issues`);
    else if (summary.review_state === "draft") link("Review draft", `${draftPath}&tool=review`);
  } else {
    root.append(element("p", state === "unavailable"
      ? "Browser storage is unavailable, so Home can't show a saved draft."
      : "No saved draft in this browser yet.", "continue-status"));
    link("Choose an article", "/?entry=articles");
  }
  root.append(actions);
  root.append(element("p", savedSummary ? "As of your last save in this browser."
    : "Update an existing article, start from the How-to template, or start blank.", "continue-note"));
  root.hidden = false;
};

// Home consumers share the same validated initial snapshot and never read Writer storage.
const homeDraftSummaryState = (() => {
  if (typeof document === "undefined" || !document.querySelector('[data-home-slot="continue"]')) return { summary: null, state: "empty" };
  try { return readDraftSummaryState(window.localStorage); } catch { return { summary: null, state: "unavailable" }; }
})();
export const homeDraftSummary = homeDraftSummaryState.summary;

if (typeof document !== "undefined") {
  renderContinue(document.querySelector('[data-home-slot="continue"]'), homeDraftSummary, homeDraftSummaryState.state);
}
