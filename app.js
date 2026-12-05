import { sectionExamples, guides, guideHTML, earlierRevision, related, catalog } from "./guides.js";
import { createDraftSummary, writeDraftSummary, removeDraftSummary, readDraftSummary, TEMPLATE_DOCUMENT_IDS } from "./draft-summary.js";
import { compileArticleHealth, EDITORIAL_HEALTH_CHECK_IDS } from "./article-health.js";
import { compileAssetHealth, ASSET_HEALTH_SEVERITIES } from "./asset-health.js";
import { ARTICLE_HEALTH_LINK_AUTHORITY } from "./article-health-link-authority.js";
import {
  backfillWriterDefinitionReceipts,
  createWriterEditor,
  insertWriterAsset,
  insertWriterPattern,
  reviewCanvasToWriterHTML,
  selectWriterNode,
  selectedWriterNode,
  updateSelectedWriterNode,
  writerDocumentStats,
  writerHTMLToReviewFragment,
  focusWriterTopLevel,
} from "./writer-engine.js";
import {
  compileArticlePackage,
  contentFingerprint,
} from "./article-package.js";
import { compileArticleForgeImageHandoff } from "./image-handoff.js";
import {
  ARTICLE_FORGE_PROTOTYPE_VERSION,
} from "./version.js";
import {
  compileLocalReviewData, localReviewChecks, localReviewDataFilename, serializeLocalReviewJSON,
  compileReviewBundle, renderReviewBundle, reviewBundleFilename, reviewBundleImageEntries, sectionKindsFromContent,
  projectReviewTruth, reviewAttentionLabel, reviewFindingsLabel, reviewHandoffStatus,
} from "./review-bundle.js";
import {
  ARTICLE_FORGE_REVISION_COMPARE_VERSION,
  REVISION_COMPARE_CATEGORY_IDS,
  compileRevisionComparison,
} from "./revision-compare.js";
import { compileRelatedLinkFinder } from "./related-link-finder.js";
import {
  CONTRIBUTOR_SECTION_EDITOR_PATTERNS,
  WRITER_SECTION_GALLERY_DEFINITIONS,
  MACRO_LIBRARY_PATTERNS,
  canonicalPatternType,
  isMacroLibraryPattern,
  macroDefinitionAtVersion,
  macroStructureFingerprint,
  planExplicitPatternUpdate,
  patternInsertDefinition,
  patternDefinition,
  patternStaleStatus,
  patternTypeLabel as patternLabel,
  patternStructureFingerprint,
  validatePatternValues,
  WRITER_PATTERN_INSERTION_ORIGINS,
} from "./section-editor/pattern-definitions.js";
import {
  WRITER_LOCAL_ASSET_DRAG_TYPE,
  getWriterLocalImageBytes,
  inspectWriterLocalImageFile,
  persistableWriterDocumentJSON,
  putWriterLocalImageBytes,
  writerLocalAssetDragActive,
  writerLocalAssetDragId,
  writerLocalImageAssetFromStage,
  writerLocalImageContentHash,
  writerLocalImageDragHasFiles,
} from "./local-image-drop.js";
import { closeHistory, undoDepth } from "@tiptap/pm/history";
import {
  IMPORTED_DRAFT_MAX_BYTES,
  articleMarkdownFilename,
  compileArticleMarkdown,
  parseImportedDraftJSON,
} from "./draft-portability.js";
import {
  WRITER_RUNTIME_MODES,
  createDemoStorage,
  demoStorageKey,
  writerRuntimeMode,
} from "./runtime-boundary.js";

(() => {
  "use strict";

  const launchQuery = new URLSearchParams(window.location.search);
  const appBasePath = (() => {
    const scriptSrc = document.querySelector('script[src$="app.js"]')?.src;
    return new URL("./", scriptSrc || document.baseURI).pathname.replace(/\/+$/u, "");
  })();
  const appRoute = (path) => `${appBasePath}${path.startsWith("/") ? path : `/${path}`}`;
  const stripAppBase = (pathname) => {
    const normalized = String(pathname || "/").replace(/\.html$/u, "").replace(/\/+$/u, "") || "/";
    if (appBasePath && normalized === appBasePath) return "/";
    if (appBasePath && normalized.startsWith(`${appBasePath}/`)) {
      return normalized.slice(appBasePath.length) || "/";
    }
    return normalized;
  };
  const sectionBuilderMode = launchQuery.get("tool") === "section-editor";
  const runtimeMode = writerRuntimeMode(window.location.search);
  let demoStorage = null;
  let draftSummaryStorage = null;
  if (runtimeMode === WRITER_RUNTIME_MODES.demo) {
    try {
      demoStorage = createDemoStorage(window.localStorage);
      draftSummaryStorage = window.localStorage;
    } catch {
      demoStorage = null;
    }
  }
  const storageKey = (documentId) => demoStorageKey(documentId, "html");
  const workflowStorageKey = (documentId) => demoStorageKey(documentId, "workflow");
  const writerStorageKey = (documentId) => demoStorageKey(documentId, "tiptap-v1");
  const titleStorageKey = (documentId) => demoStorageKey(documentId, "title");
  const revisionBaselineStorageKey = (documentId) => demoStorageKey(documentId, "revision-baseline");
  const revisionCheckpointStorageKey = (documentId) => demoStorageKey(documentId, "revision-checkpoint");
  const readStoredWriterDocument = (documentId, serialized) => {
    const normalized = backfillWriterDefinitionReceipts(JSON.parse(serialized));
    const persisted = JSON.stringify(persistableWriterDocumentJSON(normalized));
    if (persisted !== serialized) {
      try {
        demoStorage?.setItem(writerStorageKey(documentId), persisted);
      } catch {
        // Keep the successfully read draft even when the best-effort migration rewrite fails.
      }
    }
    return normalized;
  };
  const canvas = document.querySelector("[data-article-canvas]");
  const newArticleTemplate = document.querySelector('[data-article-template="new"]');
  const scratchArticleTemplate = document.querySelector('[data-article-template="scratch"]');
  const pageFrame = document.querySelector("[data-page-frame]");
  const previewEmpty = document.querySelector("[data-preview-empty]");
  const previewStaleMark = document.querySelector("[data-preview-stale-mark]");
  const writerSurface = document.querySelector("[data-writer-surface]");
  const writerMount = document.querySelector("[data-writer-editor]");
  const writerToolbar = document.querySelector("[data-writer-toolbar]");
  const writerStyle = document.querySelector("[data-writer-style]");
  const writerStats = document.querySelector("[data-writer-stats]");
  const writerOutlineLinks = document.querySelector("[data-writer-outline-links]");
  const mappingReceipt = document.querySelector("[data-mapping-receipt]");
  const mappingIcon = document.querySelector("[data-mapping-icon]");
  const mappingTitle = document.querySelector("[data-mapping-title]");
  const mappingSummary = document.querySelector("[data-mapping-summary]");
  const previewSupportLegend = document.querySelector("[data-preview-support-legend]");
  const previewSupportSummary = document.querySelector("[data-preview-support-summary]");
  const previewSupportCounts = document.querySelector("[data-preview-support-counts]");
  const previewSupportItems = document.querySelector("[data-preview-support-items]");
  const selectionToolbar = document.querySelector("[data-selection-toolbar]");
  const linkEditor = document.querySelector("[data-link-editor]");
  const linkEditorTitle = document.querySelector("[data-link-editor-title]");
  const linkSelection = document.querySelector("[data-link-selection]");
  const linkDestination = document.querySelector("[data-link-destination]");
  const linkError = document.querySelector("[data-link-error]");
  const linkOpen = document.querySelector("[data-link-open]");
  const linkRemove = document.querySelector('[data-link-action="remove"]');
  const imageToolbar = document.querySelector("[data-image-toolbar]");
  const saveState = document.querySelector("[data-save-state]");
  const reviewButton = document.querySelector('[data-surface="review"]');
  const changelogButton = document.querySelector('[data-action="toggle-changelog"]');
  const changelogPopover = document.querySelector("[data-changelog-popover]");
  const changelogList = document.querySelector("[data-changelog-list]");
  const changelogBuildIdentity = document.querySelector("[data-changelog-build-identity]");
  const changelogReleaseEyebrow = document.querySelector("[data-changelog-release-eyebrow]");
  const changelogReleaseState = document.querySelector("[data-changelog-release-state]");
  const changelogReleaseSummary = document.querySelector("[data-changelog-release-summary]");
  const mobileHeaderDisclosure = document.querySelector("[data-mobile-header-disclosure]");
  const mobileHeaderPanel = document.querySelector("[data-mobile-header-panel]");
  const mobileHeaderTrigger = document.querySelector('[data-action="toggle-mobile-header"]');
  const mobileHeaderMedia = window.matchMedia("(max-width: 820px)");
  const jumpLinks = document.querySelector("[data-jump-links]");
  const jumpCurator = document.querySelector("[data-jump-curator]");
  const jumpCuratorRows = document.querySelector("[data-jump-curator-rows]");
  const drawer = document.querySelector("[data-drawer]");
  const drawerEyebrow = document.querySelector("[data-drawer-eyebrow]");
  const drawerTitle = document.querySelector("[data-drawer-title]");
  const drawerBody = document.querySelector("[data-drawer-body]");
  const managedDialog = document.querySelector("[data-managed-dialog]");
  const managedNote = document.querySelector("[data-managed-note]");
  const articlesDialog = document.querySelector("[data-articles-dialog]");
  const articlesResetConfirmation = document.querySelector("[data-reset-confirmation]");
  const articlesResetSaveState = document.querySelector("[data-reset-save-state]");
  const articlesImportInput = document.querySelector("[data-import-draft-input]");
  const articlesImportFeedback = document.querySelector("[data-import-feedback]");
  const reviewDialog = document.querySelector("[data-review-dialog]");
  const assetInspector = document.querySelector("[data-asset-inspector]");
  const assetInspectorImage = document.querySelector("[data-asset-inspector-image]");
  const assetInspectorTitle = document.querySelector("[data-asset-inspector-title]");
  const assetInspectorMeta = document.querySelector("[data-asset-inspector-meta]");
  const assetInspectorAlt = document.querySelector("[data-asset-inspector-alt]");
  const assetInspectorSourceAlt = document.querySelector("[data-asset-inspector-source-alt]");
  const assetInspectorTags = document.querySelector("[data-asset-inspector-tags]");
  const assetInspectorBoundary = document.querySelector("[data-asset-inspector-boundary]");
  const assetInspectorOriginal = document.querySelector("[data-asset-inspector-original]");
  const assetInspectorUse = document.querySelector("[data-asset-inspector-use]");
  const assetAltProposal = document.querySelector("[data-asset-alt-proposal]");
  const toast = document.querySelector("[data-toast]");
  const articleBreadcrumb = document.querySelector("[data-article-breadcrumb]");
  const articleKicker = document.querySelector("[data-article-kicker]");
  const articleTitle = document.querySelector("[data-article-title]");
  const articleMeta = document.querySelector("[data-article-meta]");
  const writerBreadcrumb = document.querySelector("[data-writer-breadcrumb]");
  const writerKicker = document.querySelector("[data-writer-kicker]");
  const writerTitle = document.querySelector("[data-writer-title]");
  const renameTitleButton = document.querySelector('[data-action="rename-title"]');
  const writerMeta = document.querySelector("[data-writer-meta]");
  const articleSettings = document.querySelector("[data-article-settings]");
  const articleSettingsButton = document.querySelector('[data-action="derived-details"]');
  const changelogUpdates = [{
    version: ARTICLE_FORGE_PROTOTYPE_VERSION, title: "Writing standards, article goals & Markdown",
    summary: "See all six editorial standards in Review, switch Revision Compare views, start from five new article goals, export Markdown, and import draft JSON.",
    label: "Release",
  }, {
    version: "0.34.3", title: "Security updates & workspace polish",
    summary: "Updated Tiptap and ProseMirror to patched versions, moved the local-storage notice to a dismissible top bar, and added subpath support for the live demo.",
    label: "Release",
  }, {
    version: "0.34.2", title: "Local review exports",
    summary: "Download draft content and review checks as JSON, or bundle them with an HTML report and images.",
    label: "Review",
  }, {
    version: "0.34.1", title: "Local image alt-text proposals",
    summary: "Copied alt-text proposals include the image details and a prompt for the new description. The demo includes the MIT license.",
    label: "Writer",
  }, {
    version: "0.34.0", title: "Learn Article Forge in Writer",
    summary: "Three linked guides let you try local saving, reusable sections, Preview and review downloads. Compare the first guide with its earlier revision.",
    label: "Help Center",
  }];

  if (!canvas || !pageFrame || !writerSurface || !writerMount) return;
  writerSurface.dataset.writerRuntimeMode = runtimeMode;
  writerSurface.dataset.writerLocalImageDrop = runtimeMode === WRITER_RUNTIME_MODES.demo ? "true" : "false";

  const defaultWorkflow = (documentId = "existing") => ({
    comments: [],
    activity: [],
    suggestion: { status: documentId === "existing" ? "open" : "dismissed" },
    reviewStatus: "draft",
    readyMarkedAt: null,
  });
  const normalizeWorkflow = (value) => {
    const input = value && typeof value === "object" ? value : {};
    const suggestionStatus = ["open", "accepted", "dismissed"].includes(input.suggestion?.status)
      ? input.suggestion.status
      : "open";
    return {
      comments: Array.isArray(input.comments)
        ? input.comments
          .filter((comment) => comment && typeof comment === "object")
          .map((comment, index) => ({
            id: String(comment.id || `comment-${index + 1}`),
            quote: String(comment.quote || "").slice(0, 240),
            body: String(comment.body || "").slice(0, 1000),
            location: String(comment.location || "Article").slice(0, 160),
            status: comment.status === "resolved" ? "resolved" : "open",
          }))
        : [],
      activity: Array.isArray(input.activity)
        ? input.activity
          .filter((entry) => entry && typeof entry === "object")
          .slice(-50)
          .map((entry, index) => ({
            id: String(entry.id || `activity-${index + 1}`),
            kind: ["decision", "change", "status"].includes(entry.kind) ? entry.kind : "decision",
            title: String(entry.title || "Decision note").slice(0, 160),
            body: String(entry.body || "").slice(0, 1200),
            createdAt: Number.isFinite(Date.parse(entry.createdAt)) ? entry.createdAt : new Date(0).toISOString(),
          }))
        : [],
      suggestion: { status: suggestionStatus },
      reviewStatus: input.reviewStatus === "ready" ? "ready" : "draft",
      readyMarkedAt: input.reviewStatus === "ready" && Number.isFinite(Date.parse(input.readyMarkedAt))
        ? input.readyMarkedAt
        : null,
    };
  };

  const articleConfigs = {
    new: {
      articleId: "",
      canonicalPath: "",
      category: "",
      breadcrumb: "Article Forge › Draft article",
      kicker: "How-to article template",
      title: "Untitled how-to article",
      titlePlaceholder: "Untitled article",
      meta: "Draft",
      source: {
        kind: "prototype-template-draft",
        storyblok_article_uid: null,
        has_storyblok_envelope: false,
      },
      baseHTML: newArticleTemplate?.innerHTML.trim() || "",
    },
    scratch: {
      articleId: "",
      canonicalPath: "",
      category: "",
      breadcrumb: "Article Forge › Draft article",
      kicker: "Draft article",
      title: "",
      titlePlaceholder: "Untitled article",
      meta: "Draft",
      source: {
        kind: "prototype-scratch-draft",
        storyblok_article_uid: null,
        has_storyblok_envelope: false,
      },
      baseHTML: scratchArticleTemplate?.innerHTML.trim() || "<p></p>",
    },
  };
  for (const [id, title, kicker, sectionCount] of [
    ["fix-a-problem", "Fix a problem", "Problem and fix", 4],
    ["explain-an-idea", "Explain an idea", "Idea explainer", 4],
    ["lay-out-the-details", "Lay out the details", "Reference details", 3],
    ["get-someone-started", "Get someone started", "First session", 4],
    ["announce-a-change", "Announce a change", "Change notice", 4],
  ]) {
    const template = document.querySelector(`[data-article-template="${id}"]`);
    articleConfigs[id] = {
      articleId: "",
      canonicalPath: "",
      category: "",
      breadcrumb: "Article Forge › Draft article",
      kicker,
      title,
      titlePlaceholder: "Untitled article",
      meta: "Draft",
      sectionCount,
      source: {
        kind: "prototype-template-draft",
        storyblok_article_uid: null,
        has_storyblok_envelope: false,
      },
      baseHTML: template?.innerHTML.trim() || "",
    };
  }
  for (const guide of guides) {
    articleConfigs[guide.id] = {
      articleId: guide.id, canonicalPath: guide.path, category: "guides",
      breadcrumb: "Article Forge › Help Center", kicker: "Article Forge Help Center",
      title: guide.title, titlePlaceholder: "Untitled article", meta: "Local guide",
      source: {kind: "local-guide", has_storyblok_envelope: false},
      baseHTML: guideHTML(guide),
    };
    if (guide.id === "existing") continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "review-button";
    button.textContent = guide.title;
    button.onclick = () => switchDocument(guide.id, {hydrateWriter:true});
    document.querySelector("[data-guide-choices]").append(button);
  }
  canvas.innerHTML = articleConfigs.existing.baseHTML;
  const documentStates = new Map();
  let currentDocumentId = "existing";
  let currentTitle = articleConfigs.existing.title;
  let initialTitle = currentTitle;
  let savedTitle = currentTitle;
  let hasSavedTitle = false;
  let initialHTML = canvas.innerHTML;
  let savedHTML = initialHTML;
  let workflow = defaultWorkflow(currentDocumentId);
  let savedWorkflowJSON = JSON.stringify(workflow);
  let initialWorkflowJSON = savedWorkflowJSON;
  let hasSavedDraft = false;
  let history = [];
  let historyIndex = -1;
  let historyTimer = 0;
  let autoSaveTimer = 0;
  const savedTimes = new Map();
  let toastTimer = 0;
  let headingCounter = 1;
  let listGroupCounter = 1;
  let selectedImage = null;
  let lastFocusedEditable = null;
  let lastManagedElement = null;
  let savedSelectionRange = null;
  let draggedSection = null;
  let drawerMode = null;
  let replacingImage = null;
  let patternAssetTarget = null;
  let handleLocalImageDrop = async () => {};
  let localImageDropBusy = false;
  let inspectedAssetId = null;
  let editingPattern = null;
  let activePatternType = null;
  let commentCounter = 1;
  let activityCounter = 1;
  let composeComment = false;
  let pendingCommentContext = null;
  let resizeSession = null;
  let currentSurface = "write";
  let writerEditor = null;
  let writerInitialContent = "";
  let writerInitialJSON = "";
  let writerSavedJSON = "";
  let writerHasSavedDraft = false;
  let writerUpdateSuppressed = false;
  let lastMappedReviewHTML = "";
  let lastPreviewFingerprint = "";
  let lastPreviewStats = "";
  let lastPreviewTitle = "";
  let selectedImageSurface = "write";
  let inspectedArticlePackage = null;
  let titleRenameActive = false;
  let titleRenameStart = "";
  let activeLinkContext = null;
  let drawerReturnFocus = null;
  let drawerWriterContext = null;
  let drawerReviewAction = null;
  let relatedLinkSearchQuery = "";
  const drawerReviewBack = drawer.querySelector('[data-action="back-to-review"]');
  let revisionBaselineSelection = "baseline";
  const revisionStorageUnavailable = new Set();

  const escapeHTML = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const relatedArticlesBridge = related;
  const assetCatalog = catalog, fallbackAssetSnapshot = catalog;

  const assets = [...assetCatalog.assets];
  const localImageObjectUrls = new Map();

  const assetById = (id) => assets.find((asset) => asset.id === id);

  const objectUrlForLocalImageBytes = (contentHash, bytes, contentType) => {
    const cached = localImageObjectUrls.get(contentHash);
    if (cached) return cached;
    const blob = new Blob([bytes], { type: contentType || "application/octet-stream" });
    const objectUrl = URL.createObjectURL(blob);
    localImageObjectUrls.set(contentHash, objectUrl);
    return objectUrl;
  };

  const rememberLocalAsset = (asset) => {
    const index = assets.findIndex((candidate) => candidate.id === asset.id);
    if (index >= 0) assets[index] = { ...assets[index], ...asset };
    else assets.push(asset);
  };

  const hydrateLocalWriterDocument = async (documentJSON) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo) return documentJSON;
    if (!documentJSON) return documentJSON;
    const visit = async (node) => {
      if (node?.type === "assetBlock" && node.attrs?.localStaged && node.attrs?.contentHash) {
        if (node.attrs.src?.startsWith("blob:")) {
          rememberLocalAsset({
            id: node.attrs.assetId,
            filename: node.attrs.title || "image",
            title: node.attrs.title || "image",
            alt: node.attrs.alt || "",
            src: node.attrs.src,
            localStaged: true,
            contentHash: node.attrs.contentHash,
          });
        } else {
          try {
            const record = await getWriterLocalImageBytes(node.attrs.contentHash);
            if (record?.bytes) {
              const objectUrl = objectUrlForLocalImageBytes(
                node.attrs.contentHash,
                record.bytes,
                record.contentType || "image/png",
              );
              node.attrs.src = objectUrl;
              rememberLocalAsset(writerLocalImageAssetFromStage({
                contentHash: node.attrs.contentHash,
                filename: record.filename || node.attrs.title || "image",
                contentType: record.contentType || "image/png",
                byteLength: record.byteLength || 0,
                mediaKind: record.contentType === "image/gif" ? "gif" : "image",
                objectUrl,
              }));
            }
          } catch {
            showToast("A locally staged image could not be restored from this browser.");
          }
        }
      }
      for (const child of node?.content || []) await visit(child);
    };
    await visit(documentJSON);
    return documentJSON;
  };

  const showToast = (message, action = null) => {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quiet-button";
      button.textContent = action.label;
      button.addEventListener("click", action.run, { once: true });
      toast.append(" ", button);
    }
    toast.hidden = false;
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, action ? 12000 : 3600);
  };

  const renderChangelog = () => {
    const count = changelogUpdates.length;
    const releaseCounter = String(count);
    if (changelogBuildIdentity) changelogBuildIdentity.textContent = `v${changelogUpdates[0].version}`;
    if (changelogReleaseEyebrow) changelogReleaseEyebrow.textContent = "Article Forge";
    if (changelogReleaseState) changelogReleaseState.textContent = "Local demo";
    if (changelogReleaseSummary) changelogReleaseSummary.textContent = "Browser-local edition";
    document.querySelectorAll("[data-changelog-count]").forEach((badge) => {
      badge.textContent = releaseCounter;
      badge.setAttribute("aria-label", `${count} ${count === 1 ? "update" : "updates"}`);
    });
    if (!changelogList) return;
    changelogList.setAttribute("aria-label", `Updates included in v${changelogUpdates[0].version}`);
    const items = changelogUpdates.map((update, index) => {
      const item = document.createElement("li");
      item.className = "changelog-update";
      item.dataset.updateVersion = update.version;
      if (index === 0) item.setAttribute("aria-current", "true");

      const version = document.createElement("span");
      version.className = "changelog-update__version";
      version.textContent = `v${update.version}`;

      const content = document.createElement("div");
      content.className = "changelog-update__content";
      const meta = document.createElement("div");
      meta.className = "changelog-update__meta";
      const title = document.createElement("strong");
      title.textContent = update.title;
      const label = document.createElement("span");
      label.textContent = update.label;
      meta.append(title, label);
      const summary = document.createElement("p");
      summary.textContent = update.summary;
      content.append(meta, summary);
      item.append(version, content);
      return item;
    });
    const earlierItems = items.slice(3);
    changelogList.replaceChildren(...items.slice(0, 3));
    document.querySelector("[data-changelog-earlier-list]")?.replaceChildren(...earlierItems);
    const earlierSection = document.querySelector("[data-changelog-earlier]");
    if (earlierSection) earlierSection.hidden = earlierItems.length === 0;
    const earlierLabel = document.querySelector("[data-changelog-earlier-label]");
    if (earlierLabel) earlierLabel.textContent = `Earlier updates (${earlierItems.length})`;
  };

  const closeChangelog = ({ restoreFocus = false } = {}) => {
    if (!changelogPopover || changelogPopover.hidden) return;
    changelogPopover.hidden = true;
    changelogButton?.setAttribute("aria-expanded", "false");
    if (restoreFocus) changelogButton?.focus();
  };

  const toggleChangelog = () => {
    if (!changelogPopover) return;
    if (!changelogPopover.hidden) {
      closeChangelog({ restoreFocus: true });
      return;
    }
    if (mobileHeaderMedia.matches && mobileHeaderPanel?.hidden) setMobileHeaderDisclosure(true);
    renderChangelog();
    changelogPopover.hidden = false;
    changelogButton?.setAttribute("aria-expanded", "true");
    closeLinkEditor({ restore: false });
    hideSelectionToolbar();
    hideImageToolbar();
    window.setTimeout(() => changelogPopover.querySelector("button")?.focus(), 0);
  };

  const normalizeArticleTitle = (value) => String(value || "").replace(/\s+/gu, " ").trim();

  const recordActivity = ({ kind = "decision", title, body = "" }) => {
    workflow.activity.push({
      id: `activity-${activityCounter++}`,
      kind,
      title: String(title || "Decision note").slice(0, 160),
      body: String(body || "").slice(0, 1200),
      createdAt: new Date().toISOString(),
    });
    if (workflow.activity.length > 50) workflow.activity = workflow.activity.slice(-50);
  };

  const configureTitleEditing = () => {
    const protectedTitle = currentDocumentId === "existing";
    const editable = !protectedTitle || titleRenameActive;
    writerTitle.contentEditable = String(editable);
    writerTitle.setAttribute("aria-readonly", String(!editable));
    writerTitle.dataset.titleMode = protectedTitle ? "protected" : "editable";
    if (!renameTitleButton) return;
    renameTitleButton.hidden = !protectedTitle;
    renameTitleButton.textContent = titleRenameActive ? "Done" : "Rename";
    renameTitleButton.setAttribute("aria-pressed", String(titleRenameActive));
    renameTitleButton.setAttribute("aria-label", titleRenameActive ? "Finish renaming article" : "Rename article title");
  };

  const finishTitleRename = ({ moveToBody = false } = {}) => {
    if (currentDocumentId !== "existing" || !titleRenameActive) return;
    const previousTitle = normalizeArticleTitle(titleRenameStart);
    const nextTitle = normalizeArticleTitle(writerTitle.textContent.replaceAll("\u00a0", " "));
    if (!nextTitle) {
      currentTitle = previousTitle;
      showToast("The existing article title cannot be blank.");
    } else {
      currentTitle = nextTitle;
      if (nextTitle !== previousTitle) {
        recordActivity({
          kind: "change",
          title: "Renamed article",
          body: `“${previousTitle}” → “${nextTitle}”`,
        });
        markDraft();
        showToast("Article title renamed");
      }
    }
    titleRenameActive = false;
    titleRenameStart = "";
    syncTitleChrome({ includeWriter: true });
    configureTitleEditing();
    updateIssues();
    scheduleAutoSave();
    updatePreviewStaleness();
    captureDocumentState();
    if (drawerMode === "activity") renderActivityDrawer();
    if (moveToBody) writerEditor?.commands.focus("start");
  };

  const toggleTitleRename = () => {
    if (currentDocumentId !== "existing") return;
    if (titleRenameActive) {
      finishTitleRename();
      return;
    }
    titleRenameStart = currentTitle;
    titleRenameActive = true;
    configureTitleEditing();
    writerTitle.focus();
    const range = document.createRange();
    range.selectNodeContents(writerTitle);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const cancelTitleRename = () => {
    if (currentDocumentId !== "existing" || !titleRenameActive) return;
    currentTitle = titleRenameStart;
    titleRenameActive = false;
    titleRenameStart = "";
    syncTitleChrome({ includeWriter: true });
    configureTitleEditing();
    writerTitle.blur();
    showToast("Rename canceled");
  };

  const syncTitleChrome = ({ includeWriter = false, includePreview = false } = {}) => {
    const config = articleConfigs[currentDocumentId];
    const displayTitle = normalizeArticleTitle(currentTitle) || config.titlePlaceholder;
    if (includeWriter) writerTitle.textContent = currentTitle;
    writerTitle.dataset.placeholder = config.titlePlaceholder;
    if (includePreview) {
      articleTitle.textContent = displayTitle;
    } else if (lastPreviewTitle) {
      articleTitle.textContent = lastPreviewTitle;
    }
    const managedArticle = managedDialog.querySelector("dl dd");
    if (managedArticle) managedArticle.textContent = displayTitle;
  };

  const writerDocumentJSON = () => {
    if (!writerEditor) return null;
    const documentJSON = JSON.parse(JSON.stringify(writerEditor.getJSON()));
    const drafts = new Map(
      [...writerMount.querySelectorAll("[data-af-pattern][data-instance-id]")]
        .filter((block) => block.querySelector("[data-pattern-inline-field]"))
        .map((block) => [block.dataset.instanceId, {
          patternType: block.dataset.patternType || block.dataset.pattern || "warning",
          ...readInlinePatternDraft(block),
        }]),
    );
    const overlay = (node) => {
      if (node?.type === "patternBlock" && drafts.has(node.attrs?.instanceId)) {
        const draft = drafts.get(node.attrs.instanceId);
        node.attrs = {
          ...node.attrs,
          patternType: draft.patternType,
          message: draft.message || "",
          patternData: JSON.stringify(draft.data || {}),
        };
      }
      node?.content?.forEach(overlay);
    };
    overlay(documentJSON);
    return documentJSON;
  };

  const writerJSON = (documentJSON = writerDocumentJSON()) => JSON.stringify(persistableWriterDocumentJSON(documentJSON));
  const previewFingerprint = () => (writerEditor ? `${writerJSON()}\n${currentTitle}` : "");
  const writerSnapshot = () => {
    if (!writerEditor) return { documentJSON: null, serialized: null, fingerprint: "" };
    const documentJSON = writerDocumentJSON();
    const serialized = writerJSON(documentJSON);
    return { documentJSON, serialized, fingerprint: `${serialized}\n${currentTitle}` };
  };

  const templateDocument = (documentId) => TEMPLATE_DOCUMENT_IDS.includes(documentId);
  const revisionEntryMode = (documentId) => templateDocument(documentId) ? "template" : documentId;
  const revisionSourceKind = (documentId) => templateDocument(documentId)
    ? "template_initial"
    : "imported_source";
  const revisionReferenceLabel = (selection = revisionBaselineSelection) => selection === "checkpoint" || currentDocumentId === "scratch"
    ? "Since your checkpoint"
    : templateDocument(currentDocumentId) ? "Since the initial template" : currentDocumentId === "existing" ? "Since the earlier guide" : "Since the starting guide";
  const revisionSourceLabel = (documentId) => templateDocument(documentId)
    ? "Initial template"
    : documentId === "existing" ? "Earlier guide" : "Starting guide";
  const normalizedRevisionDocument = (documentValue) =>
    persistableWriterDocumentJSON(documentValue);

  // Imported JSON omits attributes that TipTap supplies on mount. Compare both
  // projections through the active schema without rewriting immutable snapshots
  // or their raw protected source. The stored fingerprint still checks integrity.
  const revisionProjectionFingerprint = (documentValue) => {
    const projected = writerEditor.schema.nodeFromJSON(documentValue);
    projected.check();
    return contentFingerprint(normalizedRevisionDocument(projected.toJSON()));
  };

  const revisionFixtureDocument = (documentId) => {
    if (documentId === "existing" && writerInitialJSON) return earlierRevision(JSON.parse(writerInitialJSON));
    const state = documentStates.get(documentId);
    const candidate = state?.writerInitialContent
      || (documentId === currentDocumentId ? writerInitialContent : null);
    if (!candidate) return null;
    try {
      return normalizedRevisionDocument(
        typeof candidate === "string" ? JSON.parse(candidate) : candidate,
      );
    } catch {
      return null;
    }
  };

  const revisionSnapshotRecord = ({ documentId, documentValue, title, checkpoint = false }) => {
    const document = normalizedRevisionDocument(documentValue);
    return {
      schema_version: ARTICLE_FORGE_REVISION_COMPARE_VERSION,
      source_kind: checkpoint ? "checkpoint" : revisionSourceKind(documentId),
      captured_at: new Date().toISOString(),
      prototype_version: ARTICLE_FORGE_PROTOTYPE_VERSION,
      fixture_fingerprint: checkpoint ? null : contentFingerprint(document),
      title,
      document,
    };
  };

  const revisionBaselineCache = new Map();
  const invalidateRevisionBaselineCache = (documentId) => {
    if (documentId) revisionBaselineCache.delete(documentId);
    else revisionBaselineCache.clear();
  };
  // The stored baseline is immutable. Identity avoids serializing that document on every health pass.
  const revisionSnapshotIdentity = (read) => {
    const record = read?.record;
    if (!record) return `unavailable:${read?.reason || "unknown"}:${read?.recordedVersion || ""}`;
    return [
      record.source_id || "",
      record.captured_at || "",
      record.source_kind || "",
      record.immutable === true,
      record.source_drift === true,
      record.fixture_fingerprint || "",
      record.title || "",
      record.label || "",
    ].join("\0");
  };
  const revisionBaselinePackageKey = (documentId, read) => {
    const cached = revisionBaselineCache.get(documentId);
    if (cached?.result === read) return cached.packageKey;
    if (!read?.record) return `unavailable:${read?.reason || "unknown"}:${read?.recordedVersion || ""}`;
    return contentFingerprint({
      immutable: read.record.immutable,
      document: read.record.document,
    });
  };

  const ensureRevisionBaseline = (documentId, documentValue, title) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo || documentId === "scratch" || !documentValue) {
      return false;
    }
    try {
      if (!demoStorage) throw new Error("Demo storage is unavailable.");
      const key = revisionBaselineStorageKey(documentId);
      if (demoStorage.getItem(key) !== null) return true;
      demoStorage.setItem(key, JSON.stringify(revisionSnapshotRecord({
        documentId,
        documentValue: documentId === "existing" ? earlierRevision(documentValue) : documentValue,
        title,
      })));
      invalidateRevisionBaselineCache(documentId);
      revisionStorageUnavailable.delete(documentId);
      return true;
    } catch {
      revisionStorageUnavailable.add(documentId);
      return false;
    }
  };

  const readRevisionSnapshot = (documentId, selection) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo) {
      return { record: null, reason: "not_available_in_production" };
    }
    if (!writerEditor) return { record: null, reason: "editor_unavailable" };
    const checkpoint = selection === "checkpoint";
    if (!checkpoint) {
      const cached = revisionBaselineCache.get(documentId);
      if (cached) return cached.result;
    }
    const key = checkpoint
      ? revisionCheckpointStorageKey(documentId)
      : revisionBaselineStorageKey(documentId);
    let serialized = null;
    try {
      if (!demoStorage) throw new Error("Demo storage is unavailable.");
      serialized = demoStorage.getItem(key);
    } catch {
      revisionStorageUnavailable.add(documentId);
      return { record: null, reason: "storage_unavailable" };
    }
    if (!serialized) {
      return {
        record: null,
        reason: revisionStorageUnavailable.has(documentId)
          ? "storage_unavailable"
          : "no_checkpoint",
      };
    }
    let stored = null;
    try {
      stored = JSON.parse(serialized);
    } catch {
      return { record: null, reason: "corrupt_snapshot" };
    }
    if (stored?.schema_version !== ARTICLE_FORGE_REVISION_COMPARE_VERSION) {
      return {
        record: null,
        reason: "unsupported_snapshot_version",
        recordedVersion: stored?.schema_version || "unversioned",
      };
    }
    if (stored.document?.type !== "doc" || !Array.isArray(stored.document.content)) {
      return { record: null, reason: "corrupt_snapshot" };
    }
    if (!checkpoint && stored.fixture_fingerprint !== contentFingerprint(stored.document)) {
      return { record: null, reason: "corrupt_snapshot" };
    }
    const fixtureDocument = checkpoint ? null : revisionFixtureDocument(documentId);
    let fixtureFingerprint = null;
    let baselineProjectionFingerprint = null;
    try {
      if (fixtureDocument) {
        fixtureFingerprint = revisionProjectionFingerprint(fixtureDocument);
        baselineProjectionFingerprint = revisionProjectionFingerprint(stored.document);
      }
    } catch {
      return { record: null, reason: "corrupt_snapshot" };
    }
    const result = {
      record: {
        ...stored,
        source_id: key,
        label: checkpoint ? "Checkpoint" : revisionSourceLabel(documentId),
        immutable: !checkpoint,
        source_drift: Boolean(
          !checkpoint
            && fixtureFingerprint
            && baselineProjectionFingerprint !== fixtureFingerprint
        ),
      },
      reason: null,
    };
    if (!checkpoint) {
      revisionBaselineCache.set(documentId, {
        result,
        packageKey: contentFingerprint({
          immutable: result.record.immutable,
          document: result.record.document,
        }),
      });
    }
    return result;
  };

  const revisionComparison = (selection = revisionBaselineSelection, context = {}) => {
    const baselineRead = context.baselineRead
      ?? (selection === "baseline" ? context.immutableBaseline : null)
      ?? readRevisionSnapshot(currentDocumentId, selection);
    const protectedSourceBaseline = selection === "baseline"
      ? baselineRead
      : (context.immutableBaseline ?? readRevisionSnapshot(currentDocumentId, "baseline"));
    const currentDocument = Object.hasOwn(context, "documentJSON")
      ? context.documentJSON
      : writerDocumentJSON();
    const config = articleConfigs[currentDocumentId];
    const result = compileRevisionComparison({
      baseline: baselineRead.record,
      protectedSourceBaseline: protectedSourceBaseline.record,
      current: currentDocument ? {
        source_kind: "current_draft",
        title: currentTitle,
        document: normalizedRevisionDocument(currentDocument),
      } : null,
      generatedFrom: {
        local_document_id: currentDocumentId,
        entry_mode: revisionEntryMode(currentDocumentId),
        prototype_version: ARTICLE_FORGE_PROTOTYPE_VERSION,
      },
      baselineMetadata: config,
      currentMetadata: config,
      unavailableReason: baselineRead.reason,
    });
    return { result, baselineRead };
  };

  const saveRevisionCheckpoint = () => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo || !writerEditor) return false;
    const key = revisionCheckpointStorageKey(currentDocumentId);
    let existing = null;
    try {
      if (!demoStorage) throw new Error("Demo storage is unavailable.");
      existing = demoStorage.getItem(key);
      if (existing && !window.confirm("Replace your current revision checkpoint?")) return false;
      demoStorage.setItem(key, JSON.stringify(revisionSnapshotRecord({
        documentId: currentDocumentId,
        documentValue: writerDocumentJSON(),
        title: currentTitle,
        checkpoint: true,
      })));
      invalidateRevisionBaselineCache(currentDocumentId);
      revisionStorageUnavailable.delete(currentDocumentId);
      revisionBaselineSelection = "checkpoint";
      showToast(existing ? "Checkpoint replaced" : "Checkpoint saved");
      return true;
    } catch {
      revisionStorageUnavailable.add(currentDocumentId);
      showToast("Browser-local storage is unavailable in this context.");
      return false;
    }
  };

  const lockPreviewSubtree = (root) => {
    if (!root) return;
    root.querySelectorAll("[contenteditable]").forEach((element) => {
      element.removeAttribute("contenteditable");
    });
    root.querySelectorAll(".drag-handle, .section-move-buttons, .section-drop-zone, [data-edit-pattern], [data-resize-handle], .image-resize-handle").forEach((element) => {
      element.remove();
    });
    root.querySelectorAll("[draggable]").forEach((element) => {
      element.removeAttribute("draggable");
    });
    if (root === canvas || canvas.contains(root)) {
      canvas.setAttribute("aria-label", "Article preview");
    }
  };

  const previewBuildState = (fingerprint = previewFingerprint()) => {
    if (!lastPreviewFingerprint) return "never_built";
    return lastPreviewFingerprint === fingerprint ? "current" : "stale";
  };

  const previewSupportNames = {
    "quick-answer": "Quick answer",
    "faq-group": "FAQ group",
    "navigation-procedure": "Navigation procedure",
    "expandable-answer": "Expandable answer",
    warning: "Warning",
    note: "Note",
  };

  const previewSupportIdentity = (node) => {
    if (node.matches("[data-image-block]")) {
      const title = node.querySelector("[data-preview-caption='asset']")?.textContent?.split("·")[0]?.trim();
      return title ? `Wrapped image: ${title}` : "Wrapped image";
    }
    if (node.dataset.patternType) {
      return previewSupportNames[node.dataset.patternType]
        || node.dataset.patternType.replaceAll("-", " ");
    }
    if (node.dataset.previewLimitation === "table") return "Pasted table";
    if (node.dataset.previewLimitation) return `${node.dataset.previewLimitation} content`;
    return "Preview limitation";
  };

  const updatePreviewSupportLegend = () => {
    if (!previewSupportLegend || !canvas) return;
    const counts = { supported: 0, "browser-local": 0, limitation: 0 };
    const unshown = [];
    canvas.querySelectorAll("[data-preview-support]").forEach((node) => {
      const support = node.dataset.previewSupport;
      if (!(support in counts)) return;
      counts[support] += 1;
      if (support !== "supported") unshown.push({ support, label: previewSupportIdentity(node) });
    });
    const seen = new Map();
    unshown.forEach((item) => {
      const next = (seen.get(item.label) || 0) + 1;
      seen.set(item.label, next);
      item.label = next === 1 ? item.label : `${item.label} ${next}`;
    });
    const hidden = previewBuildState() === "never_built" || unshown.length === 0;
    previewSupportLegend.hidden = hidden;
    if (hidden) return;
    if (previewSupportSummary) {
      const noun = unshown.length === 1 ? "thing" : "things";
      previewSupportSummary.textContent = `${unshown.length} ${noun} this preview cannot show`;
    }
    if (previewSupportCounts) {
      const explanations = {
        supported: "shown with an approved Help Center form",
        "browser-local": "rendered from Article Forge's own proposed composition, not an approved Help Center form",
        limitation: "kept in the draft, but Preview cannot show an approved Help Center form",
      };
      previewSupportCounts.replaceChildren(...Object.entries(counts).map(([support, count]) => {
        const item = document.createElement("li");
        item.dataset.previewSupportCount = support;
        item.dataset.count = String(count);
        item.textContent = `${support} · ${count} · ${explanations[support]}`;
        return item;
      }));
    }
    if (previewSupportItems) {
      previewSupportItems.replaceChildren(...unshown.map((entry) => {
        const item = document.createElement("li");
        item.dataset.previewSupportItem = entry.support;
        item.textContent = `${entry.label} · ${entry.support}`;
        return item;
      }));
    }
  };

  const updatePreviewStaleness = () => {
    const state = previewBuildState();
    const previewButton = document.querySelector('[data-surface="preview"]');
    if (previewButton) {
      previewButton.dataset.previewState = state;
      const actionLabel = "Preview";
      previewButton.querySelector("[data-preview-action-label]").textContent = actionLabel;
      previewButton.setAttribute("aria-label", state === "stale" ? "Preview (stale)" : actionLabel);
    }
    if (pageFrame) pageFrame.dataset.previewState = state;
    if (previewStaleMark) previewStaleMark.hidden = state !== "stale";
    if (previewEmpty) previewEmpty.hidden = currentSurface !== "preview" || state !== "never_built";
    if (mappingIcon) {
      const attention = state === "stale";
      mappingIcon.textContent = attention ? "!" : "✓";
      mappingIcon.dataset.mark = attention ? "attention" : "success";
    }
    if (mappingReceipt && currentSurface === "preview") {
      if (state === "never_built") {
        mappingReceipt.hidden = true;
      } else if (state === "stale") {
        mappingReceipt.hidden = false;
        mappingReceipt.dataset.previewState = "stale";
        if (mappingTitle) mappingTitle.textContent = "Preview is stale";
        if (mappingSummary) mappingSummary.textContent = "Refresh preview to update this rendering.";
      } else {
        mappingReceipt.hidden = false;
        mappingReceipt.dataset.previewState = "current";
        if (mappingTitle) mappingTitle.textContent = "Preview updated";
        if (mappingSummary) mappingSummary.textContent = lastPreviewStats || "Article preview is current.";
      }
    } else if (mappingReceipt && currentSurface !== "preview") {
      mappingReceipt.hidden = true;
    }
    updatePreviewSupportLegend();
  };

  const writerCommentContext = () => {
    if (!writerEditor || currentSurface !== "write") return null;
    const { from, to, empty } = writerEditor.state.selection;
    if (empty || from === to) return null;
    const quote = writerEditor.state.doc.textBetween(from, to, " ").replace(/\s+/gu, " ").trim();
    if (!quote) return null;
    let location = "Opening answer";
    writerEditor.state.doc.nodesBetween(0, from, (node) => {
      if (node.type.name !== "heading") return;
      const text = node.textContent.trim();
      if (text) location = text.slice(0, 160);
    });
    return { quote: quote.slice(0, 240), location };
  };

  const updateWriterToolbar = () => {
    if (!writerEditor || !writerToolbar) return;
    const style = writerEditor.isActive("heading", { level: 2 })
      ? "heading-2"
      : writerEditor.isActive("heading", { level: 3 })
        ? "heading-3"
        : "paragraph";
    if (writerStyle) writerStyle.value = style;
    const activeCommands = {
      bold: writerEditor.isActive("bold"),
      italic: writerEditor.isActive("italic"),
      underline: writerEditor.isActive("underline"),
      link: writerEditor.isActive("link"),
      "bullet-list": writerEditor.isActive("bulletList"),
      "ordered-list": writerEditor.isActive("orderedList"),
    };
    writerToolbar.querySelectorAll("[data-writer-command]").forEach((button) => {
      const command = button.dataset.writerCommand;
      if (!(command in activeCommands)) return;
      const active = Boolean(activeCommands[command]);
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const commentButton = writerToolbar.querySelector('[data-writer-command="comment"]');
    if (commentButton) {
      const available = Boolean(writerCommentContext());
      commentButton.disabled = !available;
      commentButton.title = available
        ? "Comment on the selected words"
        : "Select words in the article before adding a comment.";
    }
  };

  const currentWriterHeadingIndex = () => {
    const selectionFrom = writerEditor.state.selection.from;
    let headingIndex = 0;
    let currentIndex = -1;
    writerEditor.state.doc.descendants((node, pos) => {
      if (node.type.name !== "heading" || (node.attrs.level !== 2 && node.attrs.level !== 3)) return;
      if (pos <= selectionFrom) currentIndex = headingIndex;
      headingIndex += 1;
    });
    return currentIndex;
  };

  const markWriterOutlineSelection = () => {
    if (!writerOutlineLinks || !writerEditor) return;
    const buttons = writerOutlineLinks.querySelectorAll("[data-writer-heading-index]");
    if (!buttons.length) return;
    const currentIndex = currentWriterHeadingIndex();
    buttons.forEach((button, index) => {
      const current = index === currentIndex;
      button.dataset.state = current ? "current" : "idle";
      if (current) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
  };

  const updateWriterStats = () => {
    if (!writerStats || !writerEditor) return;
    const stats = writerDocumentStats(writerEditor);
    const insertables = stats.assets + stats.patterns + stats.managed;
    writerStats.textContent = `${stats.words.toLocaleString()} words · ${stats.headings} headings · ${insertables} typed insertables`;
    const emptyPrompt = document.querySelector("[data-writer-empty-prompt]");
    if (emptyPrompt) {
      const bodyEmpty = stats.words === 0 && stats.headings === 0 && stats.assets === 0
        && stats.patterns === 0 && stats.managed === 0 && stats.tables === 0;
      emptyPrompt.hidden = !bodyEmpty;
      emptyPrompt.dataset.state = bodyEmpty ? "empty" : "filled";
    }
    if (!writerOutlineLinks) return;
    writerOutlineLinks.replaceChildren();
    const headings = [...writerMount.querySelectorAll(".ProseMirror h2, .ProseMirror h3")];
    if (!headings.length) {
      const empty = document.createElement("p");
      empty.className = "writer-outline__empty";
      empty.dataset.state = "empty";
      empty.textContent = "No sections yet.";
      writerOutlineLinks.append(empty);
      return;
    }
    const currentIndex = currentWriterHeadingIndex();
    headings.forEach((heading, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.writerHeadingIndex = String(index);
      button.dataset.level = heading.tagName === "H3" ? "3" : "2";
      button.dataset.state = index === currentIndex ? "current" : "idle";
      if (index === currentIndex) button.setAttribute("aria-current", "true");
      button.textContent = heading.textContent.trim() || "Untitled section";
      writerOutlineLinks.append(button);
    });
  };

  const mountWriter = (content) => {
    cancelHealthCheck();
    writerEditor?.destroy();
    writerMount.replaceChildren();
    writerUpdateSuppressed = true;
    const normalizedContent = typeof content === "object"
      ? backfillWriterDefinitionReceipts(content)
      : content;
    writerEditor = createWriterEditor({
      element: writerMount,
      content: normalizedContent || "<p></p>",
      assetById,
      onUpdate: () => {
        if (writerUpdateSuppressed) return;
        markDraft();
        updateWriterToolbar();
        updateWriterStats();
        updateIssues();
        scheduleAutoSave();
        updateHistoryButtons();
        updatePreviewStaleness();
      },
      onSelectionUpdate: () => {
        updateWriterToolbar();
        markWriterOutlineSelection();
        updateHistoryButtons();
      },
      onProtectedAttempt: () => showToast("This managed element is protected. Keep writing around it or copy a note about the change."),
      onPatternStructureAttempt: () => showToast("This section pattern is editor-owned. You can edit its text and images."),
      onNormalizedPaste: () => showToast("Formatting removed on paste"),
      onLocalImageDrop: (event, editor) => handleLocalImageDrop(event, editor),
      allowPatternStructureEditing: sectionBuilderMode,
    });
    writerUpdateSuppressed = false;
    writerMount.articleForgeWriter = {
      json: () => writerDocumentJSON(),
      undoDepth: () => undoDepth(writerEditor.state),
      insertContent: (value) => writerEditor.chain().focus().insertContent(value).run(),
    };
    updateWriterToolbar();
    updateWriterStats();
    return writerEditor;
  };

  const cleanHTML = () => {
    const clone = canvas.cloneNode(true);
    clone.classList.remove("is-drag-active");
    clone.querySelectorAll(".is-selected, .is-dragging, .is-drop-target").forEach((element) => {
      element.classList.remove("is-selected", "is-dragging", "is-drop-target");
    });
    clone.querySelectorAll(".section-drag-summary").forEach((element) => {
      element.hidden = true;
    });
    clone.querySelectorAll('[style=""]').forEach((element) => element.removeAttribute("style"));
    return clone.innerHTML;
  };

  const currentHTML = () => cleanHTML();
  const workflowJSON = () => JSON.stringify(workflow);
  const snapshot = () => ({
    html: currentHTML(),
    workflow: normalizeWorkflow(JSON.parse(workflowJSON())),
    title: currentTitle,
  });
  const snapshotKey = (state) => JSON.stringify(state);

  const markDraft = () => {
    if (workflow.reviewStatus !== "ready" && !workflow.readyMarkedAt) return;
    workflow.reviewStatus = "draft";
    workflow.readyMarkedAt = null;
    updateReviewUI();
  };

  const updateSaveClock = () => {
    const savedDraftExists = writerHasSavedDraft || hasSavedDraft || hasSavedTitle;
    const summary = runtimeMode === WRITER_RUNTIME_MODES.demo ? readDraftSummary(draftSummaryStorage) : null;
    const summaryDocumentId = summary?.document_id || { existing: "existing", template: "new", blank: "scratch" }[summary?.start_kind];
    const savedAt = savedDraftExists ? savedTimes.get(currentDocumentId) || (summaryDocumentId === currentDocumentId ? summary?.saved_at : null) : null;
    const known = savedAt && Number.isFinite(Date.parse(savedAt));
    const shortTime = known ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(savedAt)) : null;
    const fullTime = known ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(savedAt)) : null;
    document.querySelectorAll("[data-last-saved]").forEach((node) => {
      const value = runtimeMode !== WRITER_RUNTIME_MODES.demo ? "unavailable" : known ? (node.closest("[data-review-dialog]") ? fullTime : shortTime) : savedDraftExists ? "time unavailable" : "never";
      node.textContent = `Last saved: ${value}`;
      node.title = known ? `Last saved in this browser: ${fullTime} (${savedAt})` : node.textContent;
      if (known) node.dateTime = savedAt;
      else node.removeAttribute("datetime");
    });
  };

  const updateSaveState = (known = {}) => {
    updateSaveClock();
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo) {
      saveState.textContent = "Server save not connected";
      saveState.dataset.mobileLabel = "Server";
      saveState.dataset.state = "server-boundary";
      document.querySelectorAll(`[data-draft-state="${currentDocumentId}"]`).forEach((element) => {
        element.textContent = saveState.textContent;
      });
      return;
    }
    const workflowSerialized = Object.hasOwn(known, "workflowSerialized") ? known.workflowSerialized : workflowJSON();
    const workflowMatches = workflowSerialized === savedWorkflowJSON;
    const isWriter = Boolean(writerEditor);
    const current = isWriter
      ? (Object.hasOwn(known, "writerSerialized") ? known.writerSerialized : writerJSON())
      : currentHTML();
    const saved = isWriter ? writerSavedJSON : savedHTML;
    const initial = isWriter ? writerInitialJSON : initialHTML;
    const savedDraftExists = (isWriter ? writerHasSavedDraft : hasSavedDraft) || hasSavedTitle;
    if (savedDraftExists && current === saved && workflowMatches && currentTitle === savedTitle) {
      saveState.textContent = "Saved in this browser";
      saveState.dataset.mobileLabel = "Saved";
      saveState.dataset.state = "saved";
    } else if (!savedDraftExists && current === initial && workflowSerialized === initialWorkflowJSON && currentTitle === initialTitle) {
      saveState.textContent = "Not saved";
      saveState.dataset.mobileLabel = "Not saved";
      saveState.dataset.state = "clean";
    } else {
      saveState.textContent = "Unsaved changes";
      saveState.dataset.mobileLabel = "Unsaved";
      saveState.dataset.state = "dirty";
    }
    document.querySelectorAll(`[data-draft-state="${currentDocumentId}"]`).forEach((element) => {
      element.textContent = saveState.textContent;
    });
  };

  const setSavingState = () => {
    saveState.textContent = "Unsaved · saving…";
    saveState.dataset.mobileLabel = "Unsaved";
    saveState.dataset.state = "saving";
    document.querySelectorAll(`[data-draft-state="${currentDocumentId}"]`).forEach((element) => {
      element.textContent = saveState.textContent;
    });
  };

  const scheduleAutoSave = () => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo) {
      saveState.textContent = "Server save not connected";
      saveState.dataset.mobileLabel = "Server";
      saveState.dataset.state = "server-boundary";
      return;
    }
    window.clearTimeout(autoSaveTimer);
    setSavingState();
    autoSaveTimer = window.setTimeout(() => saveLocal({ announce: false }), 520);
  };

  const flushAutoSave = () => {
    if (!autoSaveTimer) return;
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = 0;
    saveLocal({ announce: false });
  };

  const pushHistory = ({ preserveReview = false } = {}) => {
    if (!preserveReview) markDraft();
    const state = snapshot();
    if (history[historyIndex] && snapshotKey(history[historyIndex]) === snapshotKey(state)) {
      updateSaveState();
      return;
    }
    history = history.slice(0, historyIndex + 1);
    history.push(state);
    historyIndex = history.length - 1;
    updateSaveState();
    scheduleAutoSave();
    updateHistoryButtons();
  };

  const scheduleHistory = () => {
    markDraft();
    window.clearTimeout(historyTimer);
    historyTimer = window.setTimeout(pushHistory, 360);
    scheduleAutoSave();
  };

  const updateHistoryButtons = () => {
    const undo = document.querySelector('[data-action="undo"]');
    const redo = document.querySelector('[data-action="redo"]');
    if (currentSurface === "write" && writerEditor) {
      if (undo) undo.disabled = !writerEditor.can().undo();
      if (redo) redo.disabled = !writerEditor.can().redo();
      return;
    }
    if (undo) undo.disabled = historyIndex <= 0;
    if (redo) redo.disabled = historyIndex >= history.length - 1;
  };

  const clearListAttributes = (element) => {
    element.removeAttribute("data-list-kind");
    element.removeAttribute("data-list-group");
    element.removeAttribute("data-list-level");
    element.removeAttribute("data-list-label");
  };

  const nextListGroup = () => {
    let candidate = "";
    do {
      candidate = `writer-list-${listGroupCounter++}`;
    } while (canvas.querySelector(`[data-list-group="${CSS.escape(candidate)}"]`));
    return candidate;
  };

  const legacyNumberMatch = (paragraph) =>
    paragraph.textContent.match(/^\s*(\d+(?:\.\d+)*)[.)]\s+/);

  const stripLegacyNumber = (paragraph) => {
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const firstText = walker.nextNode();
    if (!firstText) return;
    firstText.data = firstText.data.replace(/^\s*\d+(?:\.\d+)*[.)]\s+/, "");
  };

  const migrateNativeLists = () => {
    const nativeLists = [...canvas.querySelectorAll("ol, ul")]
      .filter((list) => !list.parentElement?.closest("ol, ul"));
    nativeLists.forEach((list) => {
      const kind = list.tagName === "OL" ? "ordered" : "unordered";
      const group = nextListGroup();
      const containingParagraph = list.closest('p[contenteditable="true"]');
      const precedingParagraph = !containingParagraph
        && list.previousElementSibling?.matches?.('p[contenteditable="true"]')
        && !list.previousElementSibling.textContent.trim()
        ? list.previousElementSibling
        : null;
      const classSource = containingParagraph || precedingParagraph;
      const migratedItems = [];

      const collectItems = (sourceList, level = 1) => {
        [...sourceList.children].filter((child) => child.matches("li")).forEach((listItem) => {
          const paragraph = document.createElement("p");
          paragraph.className = classSource?.className || "editable-copy";
          if (migratedItems.length) paragraph.classList.remove("lead-copy");
          paragraph.contentEditable = "true";
          paragraph.dataset.listKind = kind;
          paragraph.dataset.listGroup = group;
          paragraph.dataset.listLevel = String(Math.min(3, level));

          const content = listItem.cloneNode(true);
          content.querySelectorAll(":scope > ol, :scope > ul").forEach((nested) => nested.remove());
          while (content.firstChild) paragraph.append(content.firstChild);
          if (!paragraph.hasChildNodes()) paragraph.append(document.createElement("br"));
          migratedItems.push(paragraph);

          [...listItem.children]
            .filter((child) => child.matches("ol, ul"))
            .forEach((nested) => collectItems(nested, level + 1));
        });
      };

      collectItems(list);
      if (!migratedItems.length) return;
      if (containingParagraph) {
        containingParagraph.replaceWith(...migratedItems);
      } else {
        list.replaceWith(...migratedItems);
        precedingParagraph?.remove();
      }
    });
  };

  const migrateLegacyNumberedSteps = () => {
    canvas.querySelectorAll(".section-content").forEach((container) => {
      const paragraphs = [...container.querySelectorAll("p.editable-copy:not([data-list-kind])")];
      const numbered = paragraphs
        .map((paragraph) => ({ paragraph, match: legacyNumberMatch(paragraph) }))
        .filter(({ match }) => Boolean(match));
      if (numbered.length < 2) return;
      const group = nextListGroup();
      numbered.forEach(({ paragraph, match }) => {
        stripLegacyNumber(paragraph);
        paragraph.dataset.listKind = "ordered";
        paragraph.dataset.listGroup = group;
        paragraph.dataset.listLevel = String(Math.min(3, match[1].split(".").length));
      });
    });
  };

  const normalizeListItems = () => {
    canvas.querySelectorAll("[data-list-kind]").forEach((element) => {
      if (!element.matches("p") || !["ordered", "unordered"].includes(element.dataset.listKind)) {
        clearListAttributes(element);
      }
    });

    const groupStates = new Map();
    canvas.querySelectorAll("p[data-list-kind]").forEach((item) => {
      if (!item.dataset.listGroup) item.dataset.listGroup = nextListGroup();
      const kind = item.dataset.listKind;
      const groupKey = `${kind}:${item.dataset.listGroup}`;
      const state = groupStates.get(groupKey) || { counters: [0, 0, 0], previousLevel: 0 };
      let level = Math.max(1, Math.min(3, Number.parseInt(item.dataset.listLevel || "1", 10) || 1));
      level = state.previousLevel ? Math.min(level, state.previousLevel + 1) : 1;
      item.dataset.listLevel = String(level);

      state.counters[level - 1] += 1;
      for (let index = level; index < state.counters.length; index += 1) state.counters[index] = 0;
      item.dataset.listLabel = kind === "ordered"
        ? `${state.counters.slice(0, level).join(".")}.`
        : ["•", "◦", "▪"][level - 1];
      state.previousLevel = level;
      groupStates.set(groupKey, state);
    });
  };

  const listSequenceFor = (item) => {
    const container = item.closest(".article-section") || canvas;
    return [...container.querySelectorAll('[contenteditable="true"]')];
  };

  const previousListItem = (item) => {
    const sequence = listSequenceFor(item);
    const index = sequence.indexOf(item);
    if (index <= 0) return null;
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const candidate = sequence[cursor];
      if (candidate.matches("h2, h3")) return null;
      if (candidate.matches("p[data-list-kind]")) {
        return candidate.dataset.listKind === item.dataset.listKind
          && candidate.dataset.listGroup === item.dataset.listGroup
          ? candidate
          : null;
      }
    }
    return null;
  };

  const canIncreaseListLevel = (item) => {
    if (!item?.matches('p[data-list-kind]')) return false;
    const previous = previousListItem(item);
    const level = Number.parseInt(item.dataset.listLevel || "1", 10);
    const previousLevel = Number.parseInt(previous?.dataset.listLevel || "0", 10);
    return Boolean(previous && level < 3 && level <= previousLevel);
  };

  const restoreState = (state) => {
    selectedImage = null;
    hideSelectionToolbar();
    hideImageToolbar();
    canvas.innerHTML = state.html;
    workflow = normalizeWorkflow(state.workflow);
    if (typeof state.title === "string") {
      currentTitle = state.title;
      syncTitleChrome({ includeWriter: true });
    }
    migrateNativeLists();
    migrateLegacyNumberedSteps();
    normalizeListItems();
    hydrateAssets();
    assignStableAnchors();
    lockPreviewSubtree(canvas);
    updateJumpLinks();
    updateIssues();
    updateReviewUI();
    if (drawerMode === "comments") renderCommentsDrawer();
    if (drawerMode === "activity") renderActivityDrawer();
    updateSaveState();
  };

  const undo = () => {
    if (currentSurface === "preview") return;
    if (currentSurface === "write" && writerEditor) {
      if (writerEditor.commands.undo()) showToast("Undid the last writing change.");
      updateHistoryButtons();
      updatePreviewStaleness();
      return;
    }
    if (historyIndex <= 0) return;
    historyIndex -= 1;
    restoreState(history[historyIndex]);
    scheduleAutoSave();
    updateHistoryButtons();
    showToast("Undid the last local change.");
  };

  const redo = () => {
    if (currentSurface === "preview") return;
    if (currentSurface === "write" && writerEditor) {
      if (writerEditor.commands.redo()) showToast("Redid the last writing change.");
      updateHistoryButtons();
      updatePreviewStaleness();
      return;
    }
    if (historyIndex >= history.length - 1) return;
    historyIndex += 1;
    restoreState(history[historyIndex]);
    scheduleAutoSave();
    updateHistoryButtons();
    showToast("Redid the local change.");
  };

  const saveLocal = ({ announce = false } = {}) => {
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = 0;
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo) {
      saveState.textContent = "Server save not connected";
      saveState.dataset.mobileLabel = "Server";
      saveState.dataset.state = "server-boundary";
      return;
    }
    const snapshot = writerEditor ? writerSnapshot() : null;
    const workflowSerialized = workflowJSON();
    try {
      if (!demoStorage) throw new Error("Demo storage is unavailable.");
      if (snapshot) {
        demoStorage.setItem(writerStorageKey(currentDocumentId), snapshot.serialized);
        writerSavedJSON = snapshot.serialized;
        writerHasSavedDraft = true;
      } else {
        const html = currentHTML();
        demoStorage.setItem(storageKey(currentDocumentId), html);
        savedHTML = html;
        hasSavedDraft = true;
      }
      demoStorage.setItem(titleStorageKey(currentDocumentId), currentTitle);
      savedTitle = currentTitle;
      hasSavedTitle = true;
      demoStorage.setItem(workflowStorageKey(currentDocumentId), workflowSerialized);
      savedWorkflowJSON = workflowSerialized;
      const savedAt = new Date().toISOString();
      savedTimes.set(currentDocumentId, savedAt);
      updateSaveState({ writerSerialized: snapshot?.serialized, workflowSerialized });
      captureDocumentState();
      try {
        // Reuse only a completed check for this document; never flush pending health work.
        const health = !healthReportDirty && snapshot && healthPackageMemo?.key?.startsWith(`${currentDocumentId}\n${snapshot.fingerprint}\n`)
          ? articleHealthReport(snapshot) : null;
        const config = articleConfigs[currentDocumentId];
        writeDraftSummary(draftSummaryStorage, createDraftSummary({
          savedAt, title: currentTitle,
          startKind: templateDocument(currentDocumentId) ? "template" : currentDocumentId === "scratch" ? "blank" : "existing",
          ...(templateDocument(currentDocumentId) || guides.some(g => g.id === currentDocumentId) ? { documentId: currentDocumentId } : {}),
          sourceArticleId: config.articleId, sourceArticlePath: config.canonicalPath,
          health, previewState: previewBuildState(snapshot?.fingerprint), reviewState: workflow.reviewStatus,
          document: snapshot ? snapshot.documentJSON : writerDocumentJSON(),
          patternReceipts: !health || health.status === "unavailable" ? [] : healthPackageMemo?.value?.local_change_receipt?.pattern_instances || [],
        }));
      } catch { removeDraftSummary(draftSummaryStorage); }
      if (announce) showToast("Saved in this browser");
    } catch {
      saveState.textContent = "Unsaved · save unavailable";
      saveState.dataset.mobileLabel = "Save error";
      saveState.dataset.state = "error";
      showToast("Browser-local save is unavailable in this context.");
    }
    updateIssues();
  };

  const resetLocal = () => {
    if (!window.confirm("Discard edits and the checkpoint for this draft?")) return;
    const resetFromArticlesDialog = articlesDialog.open;
    removeDraftSummary(draftSummaryStorage);
    savedTimes.delete(currentDocumentId);
    window.clearTimeout(autoSaveTimer);
    autoSaveTimer = 0;
    try {
      demoStorage?.removeItem(storageKey(currentDocumentId));
      demoStorage?.removeItem(workflowStorageKey(currentDocumentId));
      demoStorage?.removeItem(writerStorageKey(currentDocumentId));
      demoStorage?.removeItem(titleStorageKey(currentDocumentId));
      demoStorage?.removeItem(revisionCheckpointStorageKey(currentDocumentId));

    } catch {
      // The reset still restores the in-memory fixture.
    }
    revisionBaselineSelection = currentDocumentId === "scratch" ? "checkpoint" : "baseline";
    invalidateRevisionBaselineCache(currentDocumentId);
    hasSavedDraft = false;
    writerHasSavedDraft = false;
    hasSavedTitle = false;
    currentTitle = initialTitle;
    savedTitle = initialTitle;
    savedHTML = initialHTML;
    writerSavedJSON = writerInitialJSON;
    workflow = defaultWorkflow(currentDocumentId);
    savedWorkflowJSON = initialWorkflowJSON;
    restoreState({ html: initialHTML, workflow, title: initialTitle });
    if (writerInitialJSON) mountWriter(JSON.parse(writerInitialJSON));

    history = [snapshot()];
    historyIndex = 0;
    updateWriterStats();
    updateIssues();
    updateSaveState();
    updateHistoryButtons();
    if (resetFromArticlesDialog && articlesResetConfirmation) {
      if (articlesResetSaveState) articlesResetSaveState.textContent = `Current save state: ${saveState.textContent}.`;
      articlesResetConfirmation.hidden = false;
    }
    showToast("Draft reset");
  };

  const hydrateAssets = () => {
    canvas.querySelectorAll("[data-image-block]").forEach((figure) => {
      const asset = assetById(figure.dataset.assetId);
      const image = figure.querySelector("[data-asset-image]");
      const caption = figure.querySelector("figcaption");
      if (!asset || !image || !caption) return;
      image.src = asset.src;
      if (!figure.hasAttribute("data-local-staged-image")) image.alt = asset.alt;
      const assetCaption = image.alt
        ? `${asset.title} · asset-owned alt text`
        : `${asset.title} · missing asset alt text`;
      const appendCaption = (kind, text) => {
        const line = document.createElement("span");
        line.dataset.previewCaption = kind;
        line.textContent = text;
        caption.append(line);
      };
      caption.replaceChildren();
      appendCaption("asset", assetCaption);
      figure.dataset.missingAlt = image.alt ? "false" : "true";
      if (!figure.dataset.imageWidth) figure.dataset.imageWidth = "50";
      if (!figure.dataset.crop) figure.dataset.crop = "original";
      if (!figure.dataset.focal) figure.dataset.focal = "center";
      const hasUnrenderedLayout = figure.classList.contains("is-wrap-left")
        || figure.classList.contains("is-wrap-right");
      figure.dataset.previewSupport = hasUnrenderedLayout ? "limitation" : "supported";
      if (hasUnrenderedLayout) {
        figure.dataset.previewLayoutNote = "";
        appendCaption(
          "approximation",
          "Preview approximation · At publication, nearby text will wrap beside this image. Preview keeps the image placement but cannot show the final text flow.",
        );
      } else {
        delete figure.dataset.previewLayoutNote;
      }
      if (!figure.querySelector("[data-resize-handle]")) {
        const handle = document.createElement("button");
        handle.type = "button";
        handle.className = "image-resize-handle";
        handle.dataset.resizeHandle = "";
        handle.setAttribute("aria-label", "Resize image. Use left and right arrow keys or drag.");
        handle.title = "Drag to resize · arrow keys snap between sizes";
        figure.append(handle);
      }
    });
  };

  const slug = (value) =>
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `section-${headingCounter++}`;

  const assignStableAnchors = () => {
    canvas.querySelectorAll("h2, h3").forEach((heading) => {
      if (!heading.dataset.stableAnchor) {
        const candidate = slug(heading.textContent || "section");
        let anchor = candidate;
        while (canvas.querySelector(`[data-stable-anchor="${CSS.escape(anchor)}"]`)) {
          anchor = `${candidate}-${headingCounter++}`;
        }
        heading.dataset.stableAnchor = anchor;
      }
      heading.id = heading.dataset.stableAnchor;
      if (!heading.dataset.jumpInclude) heading.dataset.jumpInclude = "true";
    });
  };

  const headings = () => [...canvas.querySelectorAll("h2[data-stable-anchor], h3[data-stable-anchor]")];

  const updateJumpLinks = () => {
    assignStableAnchors();
    jumpLinks.replaceChildren();
    headings().forEach((heading) => {
      if (heading.dataset.jumpInclude === "false") return;
      const link = document.createElement("a");
      link.href = `#${heading.dataset.stableAnchor}`;
      link.dataset.level = heading.tagName === "H3" ? "3" : "2";
      link.textContent = heading.dataset.jumpLabel?.trim() || heading.textContent.trim() || "Untitled section";
      jumpLinks.append(link);
    });
  };

  const renderJumpCurator = () => {
    jumpCuratorRows.replaceChildren();
    headings().forEach((heading) => {
      const row = document.createElement("label");
      row.className = "jump-curator__row";
      row.dataset.anchor = heading.dataset.stableAnchor;
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = heading.dataset.jumpInclude !== "false";
      checkbox.setAttribute("aria-label", `Include ${heading.textContent.trim()} in Jump to`);
      const label = document.createElement("input");
      label.type = "text";
      label.value = heading.dataset.jumpLabel || "";
      label.placeholder = heading.textContent.trim() || "Display label";
      label.setAttribute("aria-label", `Jump to label for ${heading.textContent.trim()}`);
      row.append(checkbox, label);
      jumpCuratorRows.append(row);
    });
  };

  let healthPackageMemo = null;
  let healthReportMemo = null;
  let healthCheckTimer = 0;
  let healthReportDirty = true;
  let healthCompileKey = null;
  let healthCompileCount = 0;
  let healthMemoHits = 0;
  drawer.dataset.healthCompiles = "0";
  drawer.dataset.healthMemoHits = "0";
  const resetHealthCompileCount = (key) => {
    if (healthCompileKey === key) return;
    healthCompileKey = key;
    healthCompileCount = 0;
    drawer.dataset.healthCompiles = "0";
  };
  const revisionSignalsFrom = (revision, articlePackage) => ({
    baseline_available: revision.status !== "unavailable",
    unavailable_reason: revision.unavailable_reason,
    protected_source_drift: revision.baseline?.source_drift === true,
    protected_source_present: Boolean(articlePackage?.local_change_receipt?.source_blocks_preserved?.length),
  });
  const articleHealthReport = (prepared = null) => {
    if (!writerEditor) return compileArticleHealth({ unavailableReason: "editor_unavailable" });
    try {
      const { documentJSON, fingerprint } = prepared?.documentJSON ? prepared : writerSnapshot();
      const immutableBaseline = readRevisionSnapshot(currentDocumentId, "baseline");
      const immutableBaselineKey = revisionBaselinePackageKey(currentDocumentId, immutableBaseline);
      const healthCountKey = `${currentDocumentId}\n${fingerprint}`;
      const packageKey = `${healthCountKey}\n${immutableBaselineKey}`;
      resetHealthCompileCount(healthCountKey);
      if (healthPackageMemo?.key !== packageKey) {
        healthCompileCount++;
        healthPackageMemo = {
          key: packageKey,
          value: compileCurrentArticlePackage(documentJSON, immutableBaseline),
          revision: null,
          baselineKey: null,
        };
      } else healthMemoHits++;
      const baseline = revisionBaselineSelection === "baseline"
        ? immutableBaseline
        : readRevisionSnapshot(currentDocumentId, revisionBaselineSelection);
      const baselineKey = revisionBaselineSelection === "baseline"
        ? revisionSnapshotIdentity(baseline)
        : JSON.stringify(baseline);
      if (healthPackageMemo.baselineKey !== baselineKey || !healthPackageMemo.revision) {
        const revision = revisionComparison(revisionBaselineSelection, {
          documentJSON,
          immutableBaseline,
          baselineRead: baseline,
        });
        healthPackageMemo.baselineKey = baselineKey;
        healthPackageMemo.revision = revision;
      }
      const revision = healthPackageMemo.revision.result;
      const signals = {
        previewState: { state: previewBuildState(fingerprint), built_fingerprint: lastPreviewFingerprint, current_fingerprint: fingerprint },
        draftState: { save_state: saveState.dataset.state, has_unsaved_changes: ["dirty", "saving", "error"].includes(saveState.dataset.state), storage_available: Boolean(demoStorage) && saveState.dataset.state !== "error", review_status: workflow.reviewStatus, prototype_version: ARTICLE_FORGE_PROTOTYPE_VERSION },
        revisionSignals: revisionSignalsFrom(revision, healthPackageMemo.value),
      };
      const key = `${packageKey}\n${JSON.stringify(signals)}`;
      if (healthReportMemo?.key !== key) healthReportMemo = { key, value: compileArticleHealth({
        articlePackage: healthPackageMemo.value, ...signals, linkAuthority: ARTICLE_HEALTH_LINK_AUTHORITY,
        assetIndex: Object.fromEntries((window.ARTICLE_FORGE_ASSET_SNAPSHOT?.assets || []).map((asset) => [asset.id, asset])),
      }) };
      drawer.dataset.healthCompiles = String(healthCompileCount);
      drawer.dataset.healthMemoHits = String(healthMemoHits);
      return healthReportMemo.value;
    } catch (error) {
      console.warn("Article Health:", error instanceof TypeError ? "TypeError" : "Error");
      const unavailable = compileArticleHealth({ unavailableReason: "compile_failed" });
      healthReportMemo = { key: null, value: unavailable };
      return unavailable;
    }
  };

  const issueDetails = () => articleHealthReport().findings
    .filter((finding) => finding.severity === "blocker")
    .map(({ title, detail }) => ({ title, detail }));

  const cancelHealthCheck = () => {
    window.clearTimeout(healthCheckTimer);
    healthCheckTimer = 0;
  };

  const flushIssues = () => {
    cancelHealthCheck();
    if (!healthReportDirty && healthReportMemo?.value) return articleHealthReport();
    const report = articleHealthReport();
    healthReportDirty = false;
    updateReviewUI(report);
    if (drawerMode === "issues") renderArticleHealth(report);
    return report;
  };

  const updateIssues = () => {
    healthReportDirty = true;
    cancelHealthCheck();
    healthCheckTimer = window.setTimeout(flushIssues, 300);
  };

  const hideSelectionToolbar = () => {
    selectionToolbar.hidden = true;
  };

  const placeFloatingToolbar = (toolbar, rect) => {
    toolbar.hidden = false;
    const width = toolbar.offsetWidth;
    const height = toolbar.offsetHeight;
    const left = Math.min(window.innerWidth - width - 10, Math.max(10, rect.left + rect.width / 2 - width / 2));
    const top = rect.top - height - 10 > 8 ? rect.top - height - 10 : rect.bottom + 10;
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${Math.max(8, top)}px`;
  };

  const updateSelectionToolbar = () => {
    if (document.activeElement && selectionToolbar.contains(document.activeElement)) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      hideSelectionToolbar();
      return;
    }
    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
    const editable = node?.closest?.('[contenteditable="true"]');
    if (!editable || !canvas.contains(editable)) {
      hideSelectionToolbar();
      return;
    }
    lastFocusedEditable = editable;
    savedSelectionRange = range.cloneRange();
    const rect = range.getBoundingClientRect();
    const fallback = editable.getBoundingClientRect();
    placeFloatingToolbar(selectionToolbar, rect.width || rect.height ? rect : fallback);
    const select = selectionToolbar.querySelector("[data-format-block]");
    const tag = editable.tagName.toLowerCase();
    select.value = tag === "h2" || tag === "h3" ? tag : "p";
    const listKind = editable.matches("p") ? editable.dataset.listKind || "" : "";
    selectionToolbar.querySelectorAll("[data-list-kind-control]").forEach((button) => {
      const active = button.dataset.listKindControl === listKind;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const levelControls = selectionToolbar.querySelector("[data-list-level-controls]");
    levelControls.hidden = !listKind;
    if (listKind) {
      const level = Number.parseInt(editable.dataset.listLevel || "1", 10);
      levelControls.querySelector('[data-list-action="outdent"]').disabled = level <= 1;
      levelControls.querySelector('[data-list-action="indent"]').disabled = !canIncreaseListLevel(editable);
    }
  };

  const restoreSelection = () => {
    if (!savedSelectionRange) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(savedSelectionRange);
  };

  const normalizeLinkDestination = (rawValue) => {
    let href = String(rawValue || "").trim();
    if (!href) return { error: "Add a destination or choose Remove." };
    if (/\s/u.test(href)) return { error: "Link destinations cannot contain spaces." };
    if (href.startsWith("//")) return { error: "Use a complete https:// destination." };
    if (href.startsWith("#")) return href.length > 1 ? { href } : { error: "Add the section name after #." };
    if (href.startsWith("/")) return { href };
    if (/^(?:mailto|tel):/iu.test(href)) {
      return href.split(":", 2)[1] ? { href } : { error: "Complete the email address or phone number." };
    }
    if (/^https?:\/\//iu.test(href)) {
      try {
        const parsed = new URL(href);
        return parsed.hostname ? { href: parsed.href } : { error: "Enter a complete web address." };
      } catch {
        return { error: "Enter a complete web address." };
      }
    }
    if (/^[a-z][a-z0-9+.-]*:/iu.test(href)) return { error: "Use https, an internal path, email, or phone destination." };
    if (/^[^/]+\.[^/]+(?:\/.*)?$/u.test(href)) {
      try {
        const parsed = new URL(`https://${href}`);
        return { href: parsed.href };
      } catch {
        return { error: "Enter a complete web address." };
      }
    }
    href = `/${href.replace(/^\.\//u, "")}`;
    return { href };
  };

  const placeLinkEditor = (rect) => {
    if (!linkEditor || !rect) return;
    const width = linkEditor.offsetWidth;
    const height = linkEditor.offsetHeight;
    const left = Math.min(window.innerWidth - width - 10, Math.max(10, rect.left + rect.width / 2 - width / 2));
    const below = rect.bottom + 9;
    const top = below + height <= window.innerHeight - 10
      ? below
      : Math.max(10, rect.top - height - 9);
    linkEditor.style.left = `${left}px`;
    linkEditor.style.top = `${top}px`;
  };

  const restoreLinkContext = (context) => {
    if (!context) return;
    if (context.surface === "write" && writerEditor) {
      writerEditor.chain().focus().setTextSelection({ from: context.from, to: context.to }).run();
      return;
    }
    if (context.surface === "review" && context.editable && canvas.contains(context.editable)) {
      context.editable.focus({ preventScroll: true });
      savedSelectionRange = context.range.cloneRange();
      lastFocusedEditable = context.editable;
      restoreSelection();
    }
  };

  const closeLinkEditor = ({ restore = true } = {}) => {
    if (!linkEditor) return;
    const context = activeLinkContext;
    linkEditor.hidden = true;
    linkEditor.removeAttribute("data-mode");
    linkError.hidden = true;
    linkError.textContent = "";
    linkDestination.removeAttribute("aria-invalid");
    activeLinkContext = null;
    if (restore) restoreLinkContext(context);
  };

  const showLinkError = (message) => {
    linkError.textContent = message;
    linkError.hidden = false;
    linkDestination.setAttribute("aria-invalid", "true");
    linkDestination.focus();
  };

  const showLinkEditor = (context, rect) => {
    if (!linkEditor || !context) return;
    activeLinkContext = context;
    const label = context.selectedText.replace(/\s+/gu, " ").trim();
    linkEditorTitle.textContent = context.existing ? "Edit link" : "Add link";
    linkSelection.textContent = label ? `“${label.slice(0, 90)}${label.length > 90 ? "…" : ""}”` : "Current link";
    linkDestination.value = context.href || "";
    linkError.hidden = true;
    linkError.textContent = "";
    linkDestination.removeAttribute("aria-invalid");
    linkRemove.hidden = !context.existing;
    const normalized = normalizeLinkDestination(context.href || "");
    linkOpen.hidden = !context.existing || !normalized.href;
    if (normalized.href) linkOpen.href = normalized.href;
    else linkOpen.removeAttribute("href");
    linkEditor.dataset.mode = context.existing ? "edit" : "add";
    linkEditor.hidden = false;
    hideSelectionToolbar();
    hideImageToolbar();
    window.requestAnimationFrame(() => {
      placeLinkEditor(rect);
      linkDestination.focus();
      linkDestination.select();
    });
  };

  const openWriterLinkEditor = () => {
    if (!writerEditor) return;
    const existing = writerEditor.isActive("link");
    if (existing) writerEditor.chain().focus().extendMarkRange("link").run();
    const { from, to, empty } = writerEditor.state.selection;
    if (empty && !existing) {
      showToast("Select text to add a link.");
      return;
    }
    const href = existing ? String(writerEditor.getAttributes("link").href || "") : "";
    const selectedText = writerEditor.state.doc.textBetween(from, to, " ");
    const start = writerEditor.view.coordsAtPos(from);
    const end = writerEditor.view.coordsAtPos(to);
    const rect = {
      left: Math.min(start.left, end.left),
      right: Math.max(start.right, end.right),
      top: Math.min(start.top, end.top),
      bottom: Math.max(start.bottom, end.bottom),
      width: Math.max(1, Math.max(start.right, end.right) - Math.min(start.left, end.left)),
      height: Math.max(start.bottom, end.bottom) - Math.min(start.top, end.top),
    };
    showLinkEditor({ surface: "write", from, to, href, existing, selectedText }, rect);
  };

  const linkAtRange = (range) => {
    const candidate = range.startContainer.nodeType === Node.ELEMENT_NODE
      ? range.startContainer
      : range.startContainer.parentElement;
    const link = candidate?.closest?.("a");
    return link && canvas.contains(link) ? link : null;
  };

  const openReviewLinkEditor = () => {
    const selection = window.getSelection();
    const sourceRange = selection?.rangeCount ? selection.getRangeAt(0) : savedSelectionRange;
    if (!sourceRange) {
      showToast("Select text to add a link.");
      return;
    }
    const range = sourceRange.cloneRange();
    const candidate = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
    const editable = candidate?.closest?.('[contenteditable="true"]') || lastFocusedEditable;
    if (!editable || !canvas.contains(editable)) {
      showToast("Select article text to add a link.");
      return;
    }
    const existingLink = linkAtRange(range);
    if (existingLink) range.selectNodeContents(existingLink);
    if (range.collapsed && !existingLink) {
      showToast("Select text to add a link.");
      return;
    }
    savedSelectionRange = range.cloneRange();
    lastFocusedEditable = editable;
    const rect = range.getBoundingClientRect();
    const fallback = editable.getBoundingClientRect();
    showLinkEditor({
      surface: "review",
      range: range.cloneRange(),
      editable,
      href: existingLink?.getAttribute("href") || "",
      existing: Boolean(existingLink),
      selectedText: range.toString(),
    }, rect.width || rect.height ? rect : fallback);
  };

  const applyLinkChange = ({ remove = false } = {}) => {
    const context = activeLinkContext;
    if (!context) return;
    const normalized = remove ? { href: "" } : normalizeLinkDestination(linkDestination.value);
    if (!remove && !normalized.href) {
      showLinkError(normalized.error || "Enter a valid destination.");
      return;
    }
    if (context.surface === "write" && writerEditor) {
      const chain = writerEditor.chain().focus().setTextSelection({ from: context.from, to: context.to });
      if (remove) chain.unsetLink().run();
      else chain.setLink({ href: normalized.href }).run();
      closeLinkEditor({ restore: false });
      updateWriterToolbar();
      showToast(remove ? "Link removed" : context.existing ? "Link updated" : "Link added");
      return;
    }
    if (context.surface === "review") {
      restoreLinkContext(context);
      document.execCommand(remove ? "unlink" : "createLink", false, remove ? undefined : normalized.href);
      assignStableAnchors();
      updateJumpLinks();
      updateIssues();
      pushHistory();
      closeLinkEditor({ restore: false });
      showToast(remove ? "Link removed" : context.existing ? "Link updated" : "Link added");
    }
  };

  const textOffsetWithin = (root, container, offset) => {
    if (!container || (container !== root && !root.contains(container))) return null;
    const range = document.createRange();
    range.selectNodeContents(root);
    try {
      range.setEnd(container, offset);
    } catch {
      return null;
    }
    return range.toString().length;
  };

  const pointAtTextOffset = (root, requestedOffset) => {
    let remaining = Math.max(0, requestedOffset);
    let lastTextNode = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      lastTextNode = node;
      if (remaining <= node.data.length) return { node, offset: remaining };
      remaining -= node.data.length;
      node = walker.nextNode();
    }
    return lastTextNode
      ? { node: lastTextNode, offset: lastTextNode.data.length }
      : { node: root, offset: 0 };
  };

  const selectedEditableRoot = () => {
    const range = savedSelectionRange;
    if (range) {
      const container = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
      const editable = container?.closest?.('[contenteditable="true"]');
      if (editable && canvas.contains(editable)) return editable;
    }
    return lastFocusedEditable && canvas.contains(lastFocusedEditable) ? lastFocusedEditable : null;
  };

  const neighboringListGroup = (item, kind) => {
    const sequence = listSequenceFor(item);
    const index = sequence.indexOf(item);
    const directions = [-1, 1];
    const stopped = new Set();
    for (let distance = 1; stopped.size < directions.length; distance += 1) {
      for (const direction of directions) {
        if (stopped.has(direction)) continue;
        const candidate = sequence[index + distance * direction];
        if (!candidate || candidate.matches("h2, h3")) {
          stopped.add(direction);
          continue;
        }
        if (!candidate.matches("p[data-list-kind]")) continue;
        stopped.add(direction);
        if (candidate.dataset.listKind === kind) return candidate.dataset.listGroup;
      }
    }
    return nextListGroup();
  };

  const toggleList = (kind) => {
    restoreSelection();
    const item = selectedEditableRoot();
    if (!item?.matches("p")) {
      showToast("Lists apply to paragraphs. Change this heading to Paragraph first.");
      return;
    }

    if (item.dataset.listKind === kind) {
      clearListAttributes(item);
    } else {
      item.dataset.listKind = kind;
      item.dataset.listGroup = neighboringListGroup(item, kind);
      item.dataset.listLevel = "1";
    }
    normalizeListItems();
    pushHistory();
    updateSelectionToolbar();
  };

  const adjustListLevel = (item, direction) => {
    if (!item?.matches('p[data-list-kind]')) return;
    const level = Number.parseInt(item.dataset.listLevel || "1", 10);
    if (direction > 0 && !canIncreaseListLevel(item)) {
      showToast("A sub-number needs a preceding item in the same list.");
      updateSelectionToolbar();
      return;
    }
    const nextLevel = Math.max(1, Math.min(3, level + direction));
    if (nextLevel === level) return;
    item.dataset.listLevel = String(nextLevel);
    normalizeListItems();
    pushHistory();
    updateSelectionToolbar();
    showToast(direction > 0
      ? `Created sub-number ${item.dataset.listLabel} Tab and Shift+Tab also change the level.`
      : `Moved item to ${item.dataset.listLabel}`);
  };

  const selectTextOffset = (editable, offset = 0) => {
    editable.focus({ preventScroll: true });
    const point = pointAtTextOffset(editable, offset);
    const range = document.createRange();
    range.setStart(point.node, point.offset);
    range.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    savedSelectionRange = range.cloneRange();
    lastFocusedEditable = editable;
  };

  const splitListItem = (item, sourceRange) => {
    if (!item.textContent.trim()) {
      clearListAttributes(item);
      normalizeListItems();
      pushHistory();
      updateSelectionToolbar();
      showToast("Exited the list. This is now a paragraph.");
      return;
    }

    const range = sourceRange.cloneRange();
    if (!range.collapsed) range.deleteContents();
    const tailRange = document.createRange();
    tailRange.setStart(range.startContainer, range.startOffset);
    tailRange.setEnd(item, item.childNodes.length);
    const tail = tailRange.extractContents();
    const nextItem = item.cloneNode(false);
    nextItem.classList.remove("lead-copy");
    nextItem.append(tail);
    if (!nextItem.hasChildNodes()) nextItem.append(document.createElement("br"));
    item.insertAdjacentElement("afterend", nextItem);
    normalizeListItems();
    selectTextOffset(nextItem);
    pushHistory();
    updateIssues();
    updateSelectionToolbar();
  };

  const convertEditableBlock = (requestedTag) => {
    const targetTag = ["p", "h2", "h3"].includes(requestedTag) ? requestedTag : null;
    if (!targetTag) return;
    restoreSelection();
    const source = selectedEditableRoot();
    if (!source?.matches("p, h2, h3")) return;

    if (source.tagName.toLowerCase() === targetTag) {
      updateSelectionToolbar();
      return;
    }

    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : savedSelectionRange;
    const startOffset = range ? textOffsetWithin(source, range.startContainer, range.startOffset) : null;
    const endOffset = range ? textOffsetWithin(source, range.endContainer, range.endOffset) : null;
    const replacement = document.createElement(targetTag);
    [...source.attributes].forEach(({ name, value }) => replacement.setAttribute(name, value));
    while (source.firstChild) replacement.append(source.firstChild);
    replacement.classList.toggle("editable-copy", targetTag === "p");
    replacement.classList.toggle("editable-heading", targetTag !== "p");
    if (targetTag !== "p") clearListAttributes(replacement);
    source.replaceWith(replacement);

    lastFocusedEditable = replacement;
    replacement.focus({ preventScroll: true });
    const restoredRange = document.createRange();
    if (startOffset !== null && endOffset !== null) {
      const start = pointAtTextOffset(replacement, startOffset);
      const end = pointAtTextOffset(replacement, endOffset);
      restoredRange.setStart(start.node, start.offset);
      restoredRange.setEnd(end.node, end.offset);
    } else {
      restoredRange.selectNodeContents(replacement);
      restoredRange.collapse(false);
    }
    selection?.removeAllRanges();
    selection?.addRange(restoredRange);
    savedSelectionRange = restoredRange.cloneRange();

    normalizeListItems();
    assignStableAnchors();
    updateJumpLinks();
    renderJumpCurator();
    updateIssues();
    pushHistory();
    updateSelectionToolbar();
  };

  const executeTextCommand = (command) => {
    if (command === "insertOrderedList") {
      toggleList("ordered");
      return;
    }
    if (command === "insertUnorderedList") {
      toggleList("unordered");
      return;
    }
    restoreSelection();
    if (command === "createLink") {
      openReviewLinkEditor();
      return;
    } else {
      document.execCommand(command, false);
    }
    assignStableAnchors();
    updateJumpLinks();
    updateIssues();
    pushHistory();
    updateSelectionToolbar();
  };

  const hideImageToolbar = () => {
    imageToolbar.hidden = true;
    canvas.querySelectorAll("[data-image-block].is-selected").forEach((figure) => figure.classList.remove("is-selected"));
    writerMount.querySelectorAll("[data-image-block].is-selected").forEach((figure) => figure.classList.remove("is-selected"));
    selectedImage = null;
  };

  const selectImage = (figure) => {
    closeLinkEditor({ restore: false });
    hideSelectionToolbar();
    canvas.querySelectorAll("[data-image-block].is-selected").forEach((item) => item.classList.remove("is-selected"));
    writerMount.querySelectorAll("[data-image-block].is-selected").forEach((item) => item.classList.remove("is-selected"));
    selectedImageSurface = writerMount.contains(figure) ? "write" : "preview";
    if (selectedImageSurface !== "write") return;
    if (!selectWriterNode(writerEditor, figure, "assetBlock")) return;
    selectedImage = figure;
    figure.classList.add("is-selected");
    imageToolbar.querySelector('[data-image-action="alt"]').hidden = selectedWriterNode(writerEditor)?.attrs?.localStaged !== true;
    const rect = figure.getBoundingClientRect();
    placeFloatingToolbar(imageToolbar, rect);
    imageToolbar.querySelectorAll("button").forEach((button) => button.classList.remove("is-active"));
    const width = figure.dataset.imageWidth || "50";
    const wrap = figure.classList.contains("is-wrap-left") || figure.dataset.wrap === "left"
      ? "left"
      : figure.classList.contains("is-wrap-right") || figure.dataset.wrap === "right"
        ? "right"
        : "none";
    const placement = wrap === "left" ? "wrap-left" : wrap === "right" ? "wrap-right" : width === "100" ? "wide" : "standard";
    const layoutButton = imageToolbar.querySelector('[data-image-action="layout"]');
    const placementLabels = {
      standard: "Inline",
      wide: "Full width",
      "wrap-left": "Image left",
      "wrap-right": "Image right",
    };
    if (layoutButton) {
      layoutButton.textContent = placement === "standard" ? "Layout" : `Layout · ${placementLabels[placement]}`;
      layoutButton.setAttribute("aria-label", `Image layout. Current placement: ${placementLabels[placement]}.`);
      layoutButton.classList.toggle("is-active", placement !== "standard" || width !== "50");
    }
  };

  const imageWidths = [25, 50, 75, 100];
  const nearestImageWidth = (value) => imageWidths.reduce((nearest, candidate) =>
    Math.abs(candidate - value) < Math.abs(nearest - value) ? candidate : nearest, imageWidths[0]);

  const setImageWidth = (figure, requestedWidth, { commit = true } = {}) => {
    if (!figure) return;
    const width = nearestImageWidth(Number(requestedWidth));
    if (writerMount.contains(figure)) {
      const instanceId = figure.dataset.instanceId;
      if (!selectWriterNode(writerEditor, figure, "assetBlock")) return;
      const selected = selectedWriterNode(writerEditor);
      const wrap = width === 100 ? "none" : selected?.attrs.wrap || "none";
      updateSelectedWriterNode(writerEditor, "assetBlock", { width: String(width), wrap });
      window.requestAnimationFrame(() => {
        const updated = writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
        if (updated) selectImage(updated);
      });
      return;
    }
    figure.dataset.imageWidth = String(width);
    if (width === 100) figure.classList.remove("is-wrap-left", "is-wrap-right");
    if (commit) {
      pushHistory();
      selectImage(figure);
    }
  };

  const currentImagePlacement = (figure) => {
    const width = String(figure?.dataset.imageWidth || "50");
    if (figure?.classList.contains("is-wrap-left") || figure?.dataset.wrap === "left") return "wrap-left";
    if (figure?.classList.contains("is-wrap-right") || figure?.dataset.wrap === "right") return "wrap-right";
    return width === "100" ? "wide" : "standard";
  };

  const applyImageLayout = (figure, placement, requestedWidth) => {
    if (!figure) return;
    const wrap = placement === "wrap-left" ? "left" : placement === "wrap-right" ? "right" : "none";
    const width = placement === "wide"
      ? "100"
      : String((wrap !== "none" && Number(requestedWidth) > 50) ? 50 : nearestImageWidth(Number(requestedWidth)));
    if (writerMount.contains(figure)) {
      const instanceId = figure.dataset.instanceId;
      selectWriterNode(writerEditor, figure, "assetBlock");
      updateSelectedWriterNode(writerEditor, "assetBlock", { width, wrap });
      closeDrawer();
      window.requestAnimationFrame(() => {
        const updated = writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
        if (updated) selectImage(updated);
      });
      showToast("Image layout updated");
      return;
    }
    figure.dataset.imageWidth = width;
    figure.classList.remove("is-wrap-left", "is-wrap-right");
    if (wrap === "left") figure.classList.add("is-wrap-left");
    if (wrap === "right") figure.classList.add("is-wrap-right");
    closeDrawer();
    pushHistory();
    selectImage(figure);
    showToast("Image layout updated");
  };

  const imageFigure = (asset) => {
    const figure = document.createElement("figure");
    figure.className = "article-image";
    figure.dataset.imageBlock = "";
    figure.dataset.assetId = asset.id;
    figure.dataset.imageWidth = "50";
    figure.dataset.crop = "original";
    figure.dataset.focal = "center";
    const image = document.createElement("img");
    image.dataset.assetImage = "";
    image.src = asset.src;
    image.alt = asset.alt;
    const caption = document.createElement("figcaption");
    caption.textContent = asset.alt
      ? `${asset.title} · asset-owned alt text`
      : `${asset.title} · missing asset alt text`;
    figure.append(image, caption);
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "image-resize-handle";
    handle.dataset.resizeHandle = "";
    handle.setAttribute("aria-label", "Resize image. Use left and right arrow keys or drag.");
    handle.title = "Drag to resize · arrow keys snap between sizes";
    figure.append(handle);
    return figure;
  };

  const insertionContainer = () => {
    const target = lastFocusedEditable && canvas.contains(lastFocusedEditable) ? lastFocusedEditable : null;
    return target?.closest(".section-content") || canvas.querySelector(".section-content") || canvas;
  };

  const insertAfterTarget = (element) => {
    if (lastFocusedEditable && canvas.contains(lastFocusedEditable)) {
      const nearestBlock = lastFocusedEditable.closest("p, h2, h3, li, .pattern-block, .managed-content");
      if (nearestBlock?.matches("h2")) {
        const sectionContent = nearestBlock.closest(".article-section")?.querySelector(".section-content");
        if (sectionContent) {
          sectionContent.prepend(element);
          return;
        }
      }
      if (nearestBlock?.matches("li")) {
        const list = nearestBlock.closest("ol, ul");
        if (list?.parentElement) {
          list.insertAdjacentElement("afterend", element);
          return;
        }
      }
      if (nearestBlock?.parentElement) {
        nearestBlock.insertAdjacentElement("afterend", element);
        return;
      }
    }
    insertionContainer().append(element);
  };

  const updateDrawerTriggerState = () => {
    const imageOpen = drawerMode === "assets";
    const patternOpen = ["patterns", "pattern-editor", "summary-pattern-editor", "step-pattern-editor", "expandable-pattern-editor"].includes(drawerMode);
    const relatedLinksOpen = drawerMode === "related-link-finder";
    const imageButton = writerToolbar?.querySelector('[data-action="insert-image"]');
    const patternButton = writerToolbar?.querySelector('[data-action="insert-pattern"]');
    const relatedLinksButton = writerToolbar?.querySelector('[data-action="find-related-links"]');
    imageButton?.setAttribute("aria-expanded", String(imageOpen));
    patternButton?.setAttribute("aria-expanded", String(patternOpen));
    relatedLinksButton?.setAttribute("aria-expanded", String(relatedLinksOpen));
    imageButton?.classList.toggle("is-open", imageOpen);
    patternButton?.classList.toggle("is-open", patternOpen);
    relatedLinksButton?.classList.toggle("is-open", relatedLinksOpen);
  };

  const openDrawer = (eyebrow, title, mode, { initialFocus = null } = {}) => {
    if (mode !== drawerMode) {
      drawerReviewAction = null;
      drawerReviewBack.hidden = true;
    }
    drawerReturnFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    drawerWriterContext = currentSurface === "write" && writerEditor
      ? { document: writerEditor.state.doc, selection: writerEditor.state.selection }
      : null;
    drawerEyebrow.textContent = eyebrow;
    drawerTitle.textContent = title;
    drawerMode = mode;
    drawer.hidden = false;
    updateDrawerTriggerState();
    closeLinkEditor({ restore: false });
    hideSelectionToolbar();
    hideImageToolbar();
    window.setTimeout(() => {
      if (!drawer.hidden && drawerMode === mode) {
        if (initialFocus) drawer.scrollTop = 0;
        drawer.querySelector(initialFocus || "button:not([hidden]), input, textarea")?.focus({ preventScroll: Boolean(initialFocus) });
      }
    }, 0);
  };

  const closeDrawer = () => {
    const wasOpen = !drawer.hidden;
    const returnFocus = drawerReturnFocus;
    const writerContext = drawerWriterContext;
    drawer.hidden = true;
    drawerBody.replaceChildren();
    drawerMode = null;
    updateDrawerTriggerState();
    replacingImage = null;
    patternAssetTarget = null;
    editingPattern = null;
    activePatternType = null;
    inspectedArticlePackage = null;
    drawerReturnFocus = null;
    drawerWriterContext = null;
    drawerReviewAction = null;
    drawerReviewBack.hidden = true;
    updateHistoryButtons();
    if (wasOpen) (returnFocus || lastFocusedEditable)?.focus?.();
    if (wasOpen && writerContext && writerEditor?.state.doc === writerContext.document) {
      writerEditor.view.dispatch(writerEditor.state.tr.setSelection(writerContext.selection));
      if (writerMount.contains(returnFocus)) writerEditor.view.focus();
    }
  };

  const compileCurrentArticlePackage = (documentJSON = undefined, immutableBaseline = undefined) => {
    const config = articleConfigs[currentDocumentId];
    const baseline = immutableBaseline ?? readRevisionSnapshot(currentDocumentId, "baseline");
    return compileArticlePackage({
      documentId: currentDocumentId,
      entryMode: templateDocument(currentDocumentId) ? "template" : currentDocumentId,
      title: currentTitle,
      breadcrumb: config.breadcrumb,
      kicker: config.kicker,
      meta: config.meta,
      editorJSON: documentJSON === undefined ? writerDocumentJSON() : documentJSON,
      source: config.source,
      protectedSourceBaseline: baseline.record,
    });
  };


  const currentRelatedArticle = () => {
    const config = articleConfigs[currentDocumentId];
    return {
      id: config.articleId,
      path: config.canonicalPath,
      title: currentTitle,
      category: config.category,
    };
  };

  const compileCurrentRelatedLinks = () => compileRelatedLinkFinder({
    bridge: relatedArticlesBridge,
    currentArticle: currentRelatedArticle(),
    document: writerDocumentJSON(),
    redirects: relatedArticlesBridge?.redirects || {},
    limit: null,
    now: new Date().toISOString(),
  });

  const relatedLinkElement = (tagName, text, className) => {
    const element = document.createElement(tagName);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };

  const formatRelatedLinkDate = (value) => {
    const parsed = new Date(String(value || ""));
    if (!Number.isFinite(parsed.getTime())) return "Date unavailable";
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(parsed);
  };

  const relatedLinkMatchesQuery = (suggestion, query) => {
    if (!query) return true;
    const searchable = [
      suggestion.title,
      suggestion.path,
      suggestion.category,
      ...suggestion.matchedTopics,
      ...suggestion.evidenceReasons.map(({ value }) => value),
    ].join(" ").toLowerCase();
    return searchable.includes(query);
  };

  const renderRelatedLinkFinder = ({ announcement = "" } = {}) => {
    const report = compileCurrentRelatedLinks();
    const source = relatedLinkElement("section", undefined, "related-link-finder__source");
    source.dataset.relatedLinkProvenance = "";
    source.dataset.sourceCount = String(report.coverage.sourceCount);
    source.dataset.bundledCount = String(report.coverage.bundledCount);
    source.append(relatedLinkElement("strong", "Article Forge Help Center"));
    for (const guide of guides.filter(g => g.id !== currentDocumentId)) {
      const link = relatedLinkElement("a", guide.title);
      link.href = appRoute(guide.path);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const row = document.createElement("p");
      row.append(link);
      source.append(row);
    }
    const searchLabel = relatedLinkElement("label", undefined, "related-link-finder__search");
    const searchText = relatedLinkElement("span", "Search eligible articles");
    const search = relatedLinkElement("input");
    search.type = "search";
    search.dataset.relatedLinkSearch = "";
    search.placeholder = "Draft, section, review…";
    search.value = relatedLinkSearchQuery;
    search.disabled = report.availableCount === 0;
    searchLabel.append(searchText, search);
    const resultCount = relatedLinkElement("p", undefined, "related-link-finder__result-count");
    resultCount.dataset.relatedLinkResultCount = "";
    const ordering = relatedLinkElement(
      "p",
      "Best evidence first; equally relevant articles are ordered by most recently updated.",
      "related-link-finder__ordering",
    );
    const live = relatedLinkElement("p", announcement, "related-link-finder__announcement");
    live.dataset.relatedLinkAnnouncement = "";
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    live.hidden = !announcement;
    const list = relatedLinkElement("ol", undefined, "related-link-finder__list");
    list.dataset.relatedLinkSuggestions = "";
    const empty = relatedLinkElement("p", undefined, "drawer-note");
    empty.dataset.relatedLinkEmpty = "";

    const renderSuggestions = () => {
      const query = relatedLinkSearchQuery.trim().toLowerCase();
      const matches = report.suggestions.filter((suggestion) => relatedLinkMatchesQuery(suggestion, query));
      const visibleSuggestions = query ? matches : matches.slice(0, 6);
      resultCount.dataset.visibleCount = String(visibleSuggestions.length);
      resultCount.dataset.eligibleCount = String(report.eligibleCount);
      resultCount.dataset.availableCount = String(report.availableCount);
      resultCount.textContent = query
        ? `${matches.length} of ${report.availableCount} unused suggestions match “${relatedLinkSearchQuery.trim()}” (${report.eligibleCount} eligible articles before excluding links already in this draft).`
        : report.availableCount > 0
          ? `Showing ${visibleSuggestions.length} of ${report.availableCount} unused suggestions from ${report.eligibleCount} eligible articles. Search to reach all ${report.availableCount} unused suggestions.`
          : report.eligibleCount > 0
            ? `0 unused suggestions from ${report.eligibleCount} eligible articles; every match is already linked in this draft.`
            : "0 eligible articles.";
      list.replaceChildren();
      visibleSuggestions.forEach((suggestion) => {
        const item = relatedLinkElement("li", undefined, "related-link-finder__suggestion");
        item.dataset.relatedLinkSuggestion = suggestion.id;
        item.dataset.relatedLinkUpdatedAt = suggestion.updatedAt;
        const heading = relatedLinkElement("h3", suggestion.title);
        const path = relatedLinkElement("code", suggestion.path, "related-link-finder__path");
        const date = relatedLinkElement("p", undefined, "related-link-finder__date");
        const dateLabel = relatedLinkElement("span", "Updated ");
        const dateTime = relatedLinkElement("time", formatRelatedLinkDate(suggestion.updatedAt));
        dateTime.dateTime = suggestion.updatedAt;
        date.append(dateLabel, dateTime);
        const relevance = relatedLinkElement("span", suggestion.relevanceStatement, "related-link-finder__relevance");
        relevance.dataset.relatedLinkScore = String(suggestion.score);
        const reasons = relatedLinkElement("ul", undefined, "related-link-finder__reasons");
        suggestion.evidenceReasons.forEach((reason) => {
          const row = relatedLinkElement("li", reason.label);
          row.dataset.relatedLinkReason = reason.component;
          row.dataset.relatedLinkReasonSource = reason.source;
          row.dataset.relatedLinkTopic = reason.value;
          row.dataset.titleFrequency = String(reason.titleFrequency);
          row.dataset.candidateCount = String(reason.candidateCount);
          reasons.append(row);
        });
        const insert = relatedLinkElement("button", "Insert link", "review-button");
        insert.type = "button";
        insert.dataset.relatedLinkInsert = suggestion.id;
        insert.setAttribute("aria-label", `Insert link to ${suggestion.title}`);
        item.append(heading, path, date, relevance);
        if (suggestion.evidenceReasons.length > 0) item.append(reasons);
        item.append(insert);
        list.append(item);
      });
      empty.textContent = !currentRelatedArticle().category
        ? "Open a guide above or copy its local link into your draft."
        : query
          ? `No eligible articles match “${relatedLinkSearchQuery.trim()}”.`
          : "No additional matches. You can open the guides above.";
      empty.hidden = visibleSuggestions.length > 0;
    };
    search.addEventListener("input", () => {
      relatedLinkSearchQuery = search.value;
      renderSuggestions();
    });

    drawerBody.replaceChildren(source, searchLabel, resultCount, ordering, live, list, empty);
    renderSuggestions();
  };

  const showRelatedLinkFinder = () => {
    relatedLinkSearchQuery = "";
    openDrawer("Discover", "Related links", "related-link-finder", { initialFocus: "[data-related-link-search]" });
    renderRelatedLinkFinder();
  };

  const insertRelatedLink = (suggestionId) => {
    if (!writerEditor || drawerMode !== "related-link-finder") return;
    const suggestion = compileCurrentRelatedLinks().suggestions.find(({ id }) => id === suggestionId);
    if (!suggestion) {
      renderRelatedLinkFinder({ announcement: "That suggestion is no longer available in this draft." });
      return;
    }
    const inserted = writerEditor.chain().focus().insertContent({
      type: "paragraph",
      content: [{
        type: "text",
        text: suggestion.title,
        marks: [{ type: "link", attrs: { href: suggestion.href, target: "_blank", rel: "noopener noreferrer", class: null } }],
      }],
    }).run();
    if (!inserted) return;
    renderRelatedLinkFinder({ announcement: `${suggestion.title} inserted. Undo removes this one link.` });
    showToast("Related link inserted. Undo is available.");
  };

  const exportSummaryCard = (value, label) => {
    const card = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = String(value);
    const span = document.createElement("span");
    span.textContent = label;
    card.append(strong, span);
    return card;
  };

  const zipEncoder = new TextEncoder();
  const zipCrcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }
    return value >>> 0;
  });
  const zipBytes = (value) => {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return zipEncoder.encode(String(value));
  };
  const zipCrc32 = (bytes) => {
    let value = 0xffffffff;
    for (const byte of bytes) value = zipCrcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
    return (value ^ 0xffffffff) >>> 0;
  };
  const joinBytes = (parts) => {
    const output = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.byteLength;
    }
    return output;
  };
  const storeOnlyZip = (entries) => {
    const localParts = [];
    const centralParts = [];
    const names = new Set();
    let localOffset = 0;
    for (const entry of entries) {
      const name = String(entry.name || "");
      if (!name || name.startsWith("/") || name.includes("../") || names.has(name)) {
        throw new Error("Image handoff archive contains an invalid or duplicate entry.");
      }
      names.add(name);
      const nameBytes = zipEncoder.encode(name);
      const payload = zipBytes(entry.bytes);
      const crc = zipCrc32(payload);
      const localHeader = new Uint8Array(30 + nameBytes.byteLength);
      const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, 0, true);
      localView.setUint16(12, 33, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, payload.byteLength, true);
      localView.setUint32(22, payload.byteLength, true);
      localView.setUint16(26, nameBytes.byteLength, true);
      localView.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);
      localParts.push(localHeader, payload);

      const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
      const centralView = new DataView(centralHeader.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, 0, true);
      centralView.setUint16(14, 33, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, payload.byteLength, true);
      centralView.setUint32(24, payload.byteLength, true);
      centralView.setUint16(28, nameBytes.byteLength, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, localOffset, true);
      centralHeader.set(nameBytes, 46);
      centralParts.push(centralHeader);
      localOffset += localHeader.byteLength + payload.byteLength;
    }
    const centralDirectory = joinBytes(centralParts);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(4, 0, true);
    endView.setUint16(6, 0, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralDirectory.byteLength, true);
    endView.setUint32(16, localOffset, true);
    endView.setUint16(20, 0, true);
    return joinBytes([...localParts, centralDirectory, end]);
  };

  const stagedRecordDimensions = async (record) => {
    const width = Number(record?.width);
    const height = Number(record?.height);
    if (Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0) {
      return { width, height };
    }
    const blob = new Blob([record.bytes], { type: record.contentType || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error("Unable to read staged image dimensions."));
        image.src = url;
      });
      return { width: image.naturalWidth, height: image.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const handoffContentHashes = (manifest) => [...new Set([
    ...(manifest.items || []),
    ...(manifest.unresolved || []),
  ].map((entry) => entry?.image?.content_hash).filter(Boolean))];

  const imageHandoffPackage = (articlePackage) => {
    return {
      ...articlePackage,
      article: {
        ...articlePackage.article,
        id: articleConfigs[currentDocumentId].articleId || articlePackage.article.local_document_id,
      },
      image_handoff_source: {
        af_commit_sha: __SOURCE_REVISION__,
        catalog_mode: assetCatalog.mode,
        bridge_revision: ARTICLE_FORGE_PROTOTYPE_VERSION,
        bridge_sha256: __CATALOG_DIGEST__,
        bridge_captured_at: assetCatalog.capturedAt,
      },
    };
  };

  const imageHandoffComparison = (comparison, candidateManifest) => {
    const paths = new Set((candidateManifest.unresolved || [])
      .map((entry) => entry?.placement?.path).filter(Boolean));
    const instances = new Set((candidateManifest.unresolved || [])
      .map((entry) => entry?.placement?.instance_id).filter(Boolean));
    return {
      ...comparison,
      changes: (comparison.changes || []).filter((change) =>
        change?.category !== "images_layout"
        || paths.has(change.current_path)
        || instances.has(change.identity?.value)).map((change) =>
        change?.category === "images_layout" && change.kind === "added"
          ? { ...change, unit: "image" }
          : change),
    };
  };

  const noStagedImagesNote = () => ({
    intent: "unknown",
    reason: "no_staged_images",
    note: "No staged images are present in this draft.",
    placement: {
      path: "doc",
      instance_id: "not_applicable",
      layout_mode: "none",
      width_percent: 100,
      crop: "original",
      focal: "center",
    },
    evidence: { comparison_change_id: null, asset_health_finding_codes: [] },
  });

  const showExportPackage = () => {
    const health = flushIssues();
    const reviewTruth = projectReviewTruth({ articleHealth: health, openComments: openCommentCount() });
    inspectedArticlePackage = compileCurrentArticlePackage();
    const articlePackage = inspectedArticlePackage;
    const reviewData = compileLocalReviewData(articlePackage);
    const receipt = articlePackage.mapping_receipt.summary;
    const blockers = articlePackage.review.blockers;
    const downloadBlocked = health.summary.review_readiness.gate !== "clear";
    const handoffVerdict = reviewHandoffStatus(reviewTruth, { downloadBlocked });
    const needsAttention = handoffVerdict.needs_attention;
    openDrawer("Review", "Export review files", "export-package");

    const status = document.createElement("section");
    status.className = `package-status ${needsAttention ? "package-status--attention" : "package-status--ready"}`;
    status.dataset.packageStatus = articlePackage.review.status;
    const statusCopy = document.createElement("div");
    const statusLabel = document.createElement("strong");
    statusLabel.textContent = handoffVerdict.label;
    const statusDetail = document.createElement("p");
    statusDetail.dataset.packageAttention = String(reviewTruth.attention_count);
    statusDetail.textContent = reviewTruth.attention_count
      ? `${reviewTruth.attention_count} item${reviewTruth.attention_count === 1 ? "" : "s"} need${reviewTruth.attention_count === 1 ? "s" : ""} attention · ${reviewTruth.blocking_issues} blocking issues · ${reviewTruth.open_comments} open comments. ${reviewFindingsLabel(reviewTruth)}.${blockers.length ? ` Package checks: ${blockers.length} issue${blockers.length === 1 ? "" : "s"} must be resolved before download.` : downloadBlocked ? " Article Health blocks download until its checks are clear." : ""}`
      : downloadBlocked
        ? health.status === "unavailable"
          ? "Article Health could not run. Open Article Health to check again before downloading."
          : "Article Health has blocking findings. Open Article Health for details before downloading."
        : `All article content can be included in the review file. ${reviewFindingsLabel(reviewTruth)}.`;
    statusCopy.append(statusLabel, statusDetail);
    const statusMark = document.createElement("span");
    statusMark.setAttribute("aria-hidden", "true");
    statusMark.textContent = needsAttention ? "!" : "✓";
    status.append(statusMark, statusCopy);

    const boundary = document.createElement("p");
    boundary.className = "drawer-note package-boundary";
    boundary.textContent = "Download draft data as JSON, or get a ZIP with the JSON, an HTML review report, and available images.";

    const summary = document.createElement("div");
    summary.className = "package-summary";
    summary.append(
      exportSummaryCard(receipt.mapped_units, "ready"),
      exportSummaryCard(receipt.preserved_units, "protected"),
      exportSummaryCard(receipt.needs_attention_units, "need attention"),
    );

    const mapping = document.createElement("section");
    mapping.className = "package-section";
    const mappingTitle = document.createElement("h3");
    mappingTitle.textContent = "Article contents";
    const componentList = document.createElement("dl");
    componentList.className = "package-component-list";
    const componentLabels = {
      BodyText: "Body text",
      SectionTitle: "Section headings",
      H3SubSectionTitle: "Subheadings",
      StepByStepGrid: "Numbered procedures",
      ImageField: "Images",
      BlockQuote: "Callouts",
    };
    Object.entries(receipt.target_components).forEach(([component, count]) => {
      const row = document.createElement("div");
      row.dataset.packageComponent = component;
      const term = document.createElement("dt");
      term.textContent = componentLabels[component] || component.replace(/([a-z])([A-Z])/gu, "$1 $2");
      const description = document.createElement("dd");
      description.textContent = String(count);
      row.append(term, description);
      componentList.append(row);
    });
    if (receipt.preserved_units) {
      const row = document.createElement("div");
      row.dataset.packageComponent = "Managed content";
      const term = document.createElement("dt");
      term.textContent = "Protected content";
      const description = document.createElement("dd");
      description.textContent = String(receipt.preserved_units);
      row.append(term, description);
      componentList.append(row);
    }
    mapping.append(mappingTitle, componentList);

    const issueSection = document.createElement("section");
    issueSection.className = "package-section";
    issueSection.dataset.packageBlockerCount = String(blockers.length);
    const issueTitle = document.createElement("h3");
    issueTitle.textContent = blockers.length ? "Needs attention" : "Checks";
    const issueList = document.createElement("div");
    issueList.className = "package-issue-list";
    if (blockers.length) {
      blockers.forEach((issue) => {
        const item = document.createElement("article");
        const title = document.createElement("strong");
        title.textContent = issue.message;
        const path = document.createElement("code");
        path.textContent = issue.path;
        item.append(title, path);
        issueList.append(item);
      });
    } else {
      const item = document.createElement("article");
      const title = document.createElement("strong");
      title.textContent = "Article content is accounted for, and protected-source integrity checks are clear.";
      item.append(title);
      issueList.append(item);
    }
    issueSection.append(issueTitle, issueList);

    const localReceipt = reviewData.checks;
    const localReceiptSection = document.createElement("section");
    localReceiptSection.className = "package-section local-change-receipt";
    localReceiptSection.dataset.localChangeReceipt = "";
    const localReceiptTitle = document.createElement("h3");
    localReceiptTitle.textContent = "Section and content checks";
    const instanceList = document.createElement("ul");
    instanceList.className = "local-change-receipt__instances";
    localReceipt.pattern_instances.forEach((instance) => {
      const item = document.createElement("li");
      item.dataset.receiptPatternInstance = instance.instance_id || "missing";
      item.textContent = `${instance.definition_id} · v${instance.definition_version} · ${instance.instance_id || "missing instance ID"} · validation ${instance.validation.valid ? "valid" : "needs attention"}`;
      instanceList.append(item);
    });
    const preservationList = document.createElement("ul");
    preservationList.className = "local-change-receipt__preservation";
    localReceipt.source_blocks_preserved.forEach((sourceBlock) => {
      const item = document.createElement("li");
      item.dataset.preservedSourceBlock = sourceBlock.managed_id || "missing";
      const integrity = sourceBlock.byte_identical === true ? "Matches saved source"
        : sourceBlock.byte_identical === false ? "Changed" : "Could not verify";
      item.textContent = `${sourceBlock.managed_id || "Protected content"} · ${integrity}`;
      preservationList.append(item);
    });
    const staleSummary = document.createElement("p");
    staleSummary.textContent = `${localReceipt.stale_pattern_warnings.length} outdated section pattern warning${localReceipt.stale_pattern_warnings.length === 1 ? "" : "s"}; ${localReceipt.blocks_added.length} browser-local block${localReceipt.blocks_added.length === 1 ? "" : "s"} added.`;
    const receiptInspector = document.createElement("details");
    receiptInspector.className = "package-inspector local-change-receipt__json";
    receiptInspector.append(macroElement("summary", "Inspect checks JSON"));
    const receiptJSON = document.createElement("pre");
    receiptJSON.dataset.receiptJson = "";
    receiptJSON.textContent = serializeLocalReviewJSON(localReceipt);
    receiptInspector.append(receiptJSON);
    const receiptDownload = document.createElement("button");
    receiptDownload.type = "button";
    receiptDownload.className = "quiet-button";
    receiptDownload.dataset.localReceiptDownload = "";
    receiptDownload.textContent = "Download checks (JSON)";
    localReceiptSection.append(
      localReceiptTitle,
      staleSummary,
      instanceList,
      preservationList,
      receiptInspector,
      receiptDownload,
    );

    const technical = document.createElement("details");
    technical.className = "package-inspector";
    const technicalSummary = document.createElement("summary");
    technicalSummary.textContent = "Inspect review JSON";
    const metadata = document.createElement("dl");
    metadata.className = "package-metadata";
    [
      ["File", localReviewDataFilename(articlePackage)],
      ["Schema", reviewData.schema_version],
      ["Fingerprint", reviewData.content_fingerprint.value],
    ].forEach(([termText, descriptionText]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      term.textContent = termText;
      const description = document.createElement("dd");
      description.textContent = descriptionText;
      if (termText === "Fingerprint") description.dataset.packageFingerprint = "";
      row.append(term, description);
      metadata.append(row);
    });
    const json = document.createElement("pre");
    json.dataset.packageJson = "";
    json.textContent = serializeLocalReviewJSON(reviewData);
    technical.append(technicalSummary, metadata, json);

    const actions = document.createElement("div");
    actions.className = "drawer-actions package-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "quiet-button";
    cancel.dataset.drawerCancel = "";
    cancel.textContent = "Close";
    const download = document.createElement("button");
    download.type = "button";
    download.className = "quiet-button";
    download.dataset.packageDownload = "";
    download.disabled = downloadBlocked;
    download.textContent = "Download review data (JSON)";
    const handoff = document.createElement("button");
    handoff.type = "button";
    handoff.className = "review-button";
    handoff.dataset.imageHandoffDownload = "";
    handoff.textContent = "Download review file with images (.zip)";
    if (runtimeMode === WRITER_RUNTIME_MODES.demo) actions.append(handoff);
    actions.append(cancel);
    if (downloadBlocked && !blockers.length) {
      const explainHealth = document.createElement("button");
      explainHealth.type = "button";
      explainHealth.className = "quiet-button";
      explainHealth.dataset.action = "issues";
      explainHealth.textContent = "Open Article Health";
      actions.append(explainHealth);
    }
    actions.append(download);

    const handoffStatus = document.createElement("p");
    handoffStatus.className = "drawer-note image-handoff-status";
    handoffStatus.dataset.imageHandoffStatus = "";
    handoffStatus.setAttribute("role", "status");
    handoffStatus.setAttribute("aria-live", "polite");
    handoffStatus.hidden = true;

    const downloadSection = document.createElement("section");
    downloadSection.className = "package-section";
    const downloadTitle = document.createElement("h3");
    downloadTitle.textContent = "Review file";
    downloadSection.append(downloadTitle, actions, handoffStatus);
    const evidence = document.createElement("details");
    evidence.className = "package-inspector";
    evidence.dataset.packageEvidence = "";
    evidence.append(macroElement("summary", "Evidence"), summary, mapping, issueSection, localReceiptSection, technical);
    drawerBody.replaceChildren(status, downloadSection, boundary, evidence);
  };

  const downloadArticlePackage = () => {
    const health = flushIssues();
    if (!inspectedArticlePackage) return;
    if (health.summary.review_readiness.gate !== "clear") { showIssuesDrawer(); return; }
    inspectedArticlePackage = compileCurrentArticlePackage();
    const filename = localReviewDataFilename(inspectedArticlePackage);
    const data = compileLocalReviewData(inspectedArticlePackage);
    const blob = new Blob([serializeLocalReviewJSON(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast(`Downloaded ${filename}`);
  };

  const prepareImageHandoff = async (button) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo || button?.disabled) return;
    const status = drawerBody.querySelector("[data-image-handoff-status]");
    const originalLabel = button?.textContent || "Download review file with images (.zip)";
    if (button) {
      button.disabled = true;
      button.textContent = "Preparing…";
    }
    try {
      const articlePackage = compileCurrentArticlePackage();
      inspectedArticlePackage = articlePackage;
      const comparison = revisionComparison().result;
      const assetHealth = assetHealthReport();
      const compilerPackage = imageHandoffPackage(articlePackage);
      const candidateManifest = await compileArticleForgeImageHandoff(
        compilerPackage,
        comparison,
        assetHealth,
        [],
      );
      const compilerComparison = imageHandoffComparison(comparison, candidateManifest);
      const stagedRecords = new Map();
      const unavailableHashes = new Set();
      const candidateHashes = [...new Set([
        ...handoffContentHashes(candidateManifest),
        ...compileReviewBundle({ articlePackage, imageAssets: assets }).images.map((image) => image.content_hash).filter(Boolean),
      ])];
      for (const contentHash of candidateHashes) {
        try {
          const record = await getWriterLocalImageBytes(contentHash);
          if (!record?.bytes) {
            unavailableHashes.add(contentHash);
            continue;
          }
          const dimensions = await stagedRecordDimensions(record);
          stagedRecords.set(contentHash, { ...record, ...dimensions, contentHash });
        } catch {
          unavailableHashes.add(contentHash);
        }
      }
      const manifest = await compileArticleForgeImageHandoff(
        compilerPackage,
        compilerComparison,
        assetHealth,
        stagedRecords,
      );
      manifest.unresolved = manifest.unresolved.map((entry) => {
        if (!unavailableHashes.has(entry?.image?.content_hash)) return entry;
        const { missing_fields: _missingFields, ...rest } = entry;
        return { ...rest, reason: "bytes_unavailable" };
      });
      if (candidateHashes.length === 0) manifest.unresolved.push(noStagedImagesNote());

      const readable = await readableReviewFile(articlePackage, stagedRecords);
      const reviewFilename = localReviewDataFilename(articlePackage);
      const reviewJSON = serializeLocalReviewJSON(compileLocalReviewData(articlePackage));
      const entries = [
        { name: "manifest.json", bytes: `${JSON.stringify(manifest, null, 2)}\n` },
        { name: reviewFilename, bytes: reviewJSON },
        { name: readable.filename, bytes: readable.html },
      ];
      for (const item of [...manifest.items, ...manifest.unresolved]) {
        const record = stagedRecords.get(item.image?.content_hash);
        if (!record?.bytes || !item.image?.file || entries.some((entry) => entry.name === item.image.file)) continue;
        entries.push({ name: item.image.file, bytes: record.bytes });
      }
      for (const entry of readable.imageFiles) {
        if (!entries.some((existing) => existing.name === entry.name)) entries.push(entry);
      }
      const filename = `article-forge-${articlePackage.article.local_document_id}-review-bundle-${manifest.submission_id}.zip`;
      const blob = new Blob([storeOnlyZip(entries)], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);

      const missingCount = unavailableHashes.size;
      const message = candidateHashes.length === 0
        ? `Downloaded ${filename}. No staged images were present, so manifest.json records an empty items list.`
        : missingCount
          ? `Downloaded ${filename}. ${missingCount} staged image${missingCount === 1 ? "" : "s"} could not be read (bytes_unavailable); see the review file and manifest.json.`
          : `Downloaded ${filename} with ${readable.imageFiles.length} image${readable.imageFiles.length === 1 ? "" : "s"}, the readable HTML file, manifest.json, and ${reviewFilename}.`;
      if (status) {
        status.hidden = false;
        status.textContent = message;
      }
      showToast(`Downloaded ${filename}`);
    } catch {
      const message = "The image handoff could not be prepared. Your draft and staged images are unchanged.";
      if (status) {
        status.hidden = false;
        status.textContent = message;
      }
      showToast(message);
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    }
  };

  const downloadLocalReceipt = () => {
    const articlePackage = compileCurrentArticlePackage();
    const checks = localReviewChecks(articlePackage);
    const filename = `article-forge-${articlePackage.article.local_document_id}-review-checks-v1.json`;
    const blob = new Blob([serializeLocalReviewJSON(checks)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast(`Downloaded ${filename}`);
  };

  const readableReviewFile = async (articlePackage = null, stagedRecords = null, refreshHealth = true) => {
    if (refreshHealth) flushIssues();
    // Read the selected draft at click time, not the last inspected package. Each
    // report keeps its existing owner and inputs; missing evidence stays missing.
    const readReport = (compile) => {
      try { return compile(); } catch { return null; }
    };
    const bundle = compileReviewBundle({
      title: currentTitle,
      articlePackage: articlePackage || readReport(compileCurrentArticlePackage),
      imageAssets: assets,
      articleHealth: readReport(articleHealthReport),
      openComments: openCommentCount(),
      assetHealth: readReport(assetHealthReport),
      comparison: readReport(() => revisionComparison().result),
      sectionKinds: sectionKindsFromContent(writerDocumentJSON()?.content),
      previewState: readReport(() => ({ state: previewBuildState() })),
      catalog: {
        capturedAt: assetCatalog.capturedAt,
        sourceLabel: assetCatalog.sourceLabel,
      },
      generatedAt: Date.now(),
    });
    const stagedImages = new Map(stagedRecords || []);
    if (runtimeMode === WRITER_RUNTIME_MODES.demo) {
      for (const image of bundle.images) {
        if (!image.content_hash || stagedImages.has(image.content_hash)) continue;
        try {
          const record = await getWriterLocalImageBytes(image.content_hash);
          if (record) stagedImages.set(image.content_hash, record);
        } catch { /* Keep missing bytes explicit in the readable file. */ }
      }
    }
    if (bundle.images.some(image => image.asset_id === "toolbar")) {
      stagedImages.set("guide:toolbar", {contentType:"image/png", filename:"toolbar.png",
        bytes:Uint8Array.from(atob(__TOOLBAR_PNG__), c => c.charCodeAt(0))});
    }
    const html = renderReviewBundle(bundle, { mode: runtimeMode, stagedImages });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    return { html, blob, filename: reviewBundleFilename(bundle), imageCount: bundle.images.length, imageFiles: reviewBundleImageEntries(bundle, { mode: runtimeMode, stagedImages }) };
  };

  const downloadReadableReviewBundle = async () => {
    const { filename, blob } = await readableReviewFile();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast(`Downloaded ${filename}. Local review evidence only.`);
  };

  const currentArticleMarkdown = () => compileArticleMarkdown({
    title: currentTitle,
    document: writerEditor?.getJSON() || null,
    assets,
  });

  const copyMarkdownDraft = async () => {
    const markdown = currentArticleMarkdown();
    if (!markdown.trim()) {
      showToast("Add content before copying Markdown.");
      return;
    }
    const copied = await clipboardWrite(markdown);
    showToast(
      copied
        ? "Copied Markdown to clipboard."
        : "Could not copy Markdown in this browser.",
    );
  };

  const downloadMarkdownDraft = () => {
    const markdown = currentArticleMarkdown();
    const filename = articleMarkdownFilename(currentTitle, currentDocumentId);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast(`Downloaded ${filename}`);
  };

  const reviewBundleControl = document.createElement("button");
  reviewBundleControl.type = "button";
  reviewBundleControl.className = "quiet-button review-dialog__download";
  reviewBundleControl.dataset.reviewBundleDownload = "";
  const reviewBundleLabel = document.createElement("strong");
  reviewBundleLabel.textContent = "Download review file";
  const reviewBundleHint = document.createElement("small");
  reviewBundleHint.textContent = "Preparing review file…";
  const reviewBundleCopy = document.createElement("span");
  reviewBundleCopy.append(reviewBundleLabel, reviewBundleHint);
  reviewBundleControl.append(reviewBundleCopy);
  reviewBundleControl.addEventListener("click", downloadReadableReviewBundle);
  const markdownActions = document.createElement("div");
  markdownActions.className = "review-dialog__markdown-actions";
  const copyMarkdownControl = document.createElement("button");
  copyMarkdownControl.type = "button";
  copyMarkdownControl.className = "quiet-button";
  copyMarkdownControl.dataset.markdownCopy = "";
  copyMarkdownControl.textContent = "Copy Markdown";
  copyMarkdownControl.addEventListener("click", copyMarkdownDraft);
  const downloadMarkdownControl = document.createElement("button");
  downloadMarkdownControl.type = "button";
  downloadMarkdownControl.className = "quiet-button";
  downloadMarkdownControl.dataset.markdownDownload = "";
  downloadMarkdownControl.textContent = "Download Markdown (.md)";
  downloadMarkdownControl.addEventListener("click", downloadMarkdownDraft);
  markdownActions.append(copyMarkdownControl, downloadMarkdownControl);
  reviewDialog.querySelector("[data-review-downloads]").append(reviewBundleControl, markdownActions);
  let reviewFilePreparation = 0;
  const prepareReviewFileControl = async () => {
    const request = ++reviewFilePreparation;
    reviewBundleControl.disabled = true;
    reviewBundleHint.textContent = "Preparing review file…";
    try {
      // Size preparation follows the existing trailing health check; opening
      // Review must not force pending health work or change its last-known count.
      if (healthReportDirty) await new Promise((resolve) => window.setTimeout(resolve, 300));
      if (request !== reviewFilePreparation || !reviewDialog.open) return;
      const { blob, imageCount } = await readableReviewFile(null, null, false);
      if (request !== reviewFilePreparation) return;
      reviewBundleHint.textContent = `For the reviewer: what changed, ${imageCount} ${imageCount === 1 ? "image" : "images"}, blockers and unknowns · ${(blob.size / 1024).toFixed(1)} KB (${blob.size.toLocaleString()} bytes)`;
    } catch {
      if (request !== reviewFilePreparation) return;
      reviewBundleHint.textContent = "The review file could not be prepared. Reopen Review to try again.";
      return;
    }
    reviewBundleControl.disabled = false;
  };

  const openCommentCount = () => workflow.comments.filter((comment) => comment.status === "open").length;

  const updateReviewUI = (health = healthReportMemo?.value) => {
    const counted = (count, noun, plural = `${noun}s`) => `${count} ${count === 1 ? noun : plural}`;
    const comments = openCommentCount();
    const truth = projectReviewTruth({ articleHealth: health, openComments: comments });
    const decisions = workflow.activity.filter((entry) => entry.kind === "decision").length;
    reviewButton.textContent = "Review";
    reviewButton.dataset.status = workflow.reviewStatus;
    reviewButton.dataset.attention = String(truth.attention_count);
    const reviewName = health ? reviewAttentionLabel(truth) : "Review article · checks pending";
    reviewButton.title = reviewName;
    reviewButton.setAttribute("aria-label", reviewName);
    if (reviewDialog) {
      reviewDialog.querySelector("[data-review-issues]").textContent = !health ? "Checking" : reviewFindingsLabel(truth);
      const secondary = reviewDialog.querySelector("[data-review-health-secondary]");
      secondary.textContent = !health ? "Article health is checking this draft." : !truth.health_available ? "Article health unavailable; handoff blocked." : `${counted(truth.measured_blockers, "blocker")} · ${counted(truth.measured_warnings, "warning")} · ${counted(truth.measured_suggestions, "suggestion")} · ${counted(truth.unavailable_checks, "check")} unavailable`;
      reviewDialog.querySelector("[data-review-comments]").textContent = workflow.suggestion.status === "open"
        ? `${counted(comments, "open comment")} · Example suggestion`
        : counted(comments, "open comment");
      reviewDialog.querySelector("[data-review-activity]").textContent = counted(workflow.activity.length, "activity entry", "activity entries");
      const readyTime = workflow.reviewStatus === "ready" && workflow.readyMarkedAt
        ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(workflow.readyMarkedAt))
        : null;
      const readyLine = workflow.reviewStatus === "ready"
        ? `Marked ready at ${readyTime || "time unavailable"} — this clears when you edit again`
        : `Records in this browser that you think the draft is ready for review, with ${counted(comments, "open comment")} and ${counted(decisions, "decision note")}. It sends, assigns and publishes nothing, and clears on the next edit.`;
      reviewDialog.querySelector("[data-review-ready-note]").textContent = readyLine;
      const readyMark = document.querySelector("[data-review-ready-mark]");
      if (readyMark) {
        readyMark.hidden = workflow.reviewStatus !== "ready";
        readyMark.dataset.state = workflow.reviewStatus === "ready" ? "ready" : "draft";
        readyMark.textContent = workflow.reviewStatus === "ready" ? readyLine : "";
      }
      reviewDialog.querySelector("[data-review-save-state]").textContent = saveState.textContent;
      updateSaveClock();
      reviewDialog.querySelector("[data-review-revision-reference]").textContent = revisionReferenceLabel();
      const markReady = reviewDialog.querySelector('[data-action="mark-ready"]');
      const alreadyReady = workflow.reviewStatus === "ready";
      markReady.textContent = alreadyReady ? "Marked ready" : "Ready for review";
      markReady.disabled = alreadyReady;
      markReady.dataset.status = alreadyReady ? "ready" : "draft";
    }
  };

  const selectionCommentContext = () => {
    const range = savedSelectionRange;
    if (!range || range.collapsed || !canvas.contains(range.commonAncestorContainer)) return null;
    const quote = range.toString().replace(/\s+/g, " ").trim();
    if (!quote) return null;
    const container = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
    const editable = container?.closest?.('[contenteditable="true"]');
    if (!editable || !canvas.contains(editable)) return null;
    const section = editable.closest(".article-section");
    const location = section?.querySelector("h2")?.textContent?.trim() || "Opening answer";
    return { quote: quote.slice(0, 240), location };
  };

  const commentCard = (comment) => {
    const card = document.createElement("article");
    card.className = "comment-card";
    card.dataset.status = comment.status;
    const header = document.createElement("div");
    header.className = "comment-card__header";
    const title = document.createElement("strong");
    title.textContent = comment.location;
    const status = document.createElement("span");
    status.textContent = comment.status === "resolved" ? "Resolved" : "Open";
    header.append(title, status);
    const quote = document.createElement("p");
    quote.className = "comment-quote";
    quote.textContent = `“${comment.quote}”`;
    const body = document.createElement("p");
    body.textContent = comment.body;
    card.append(header, quote, body);
    const statusAction = document.createElement("button");
    statusAction.type = "button";
    if (comment.status === "open") statusAction.dataset.commentResolve = comment.id;
    else statusAction.dataset.commentReopen = comment.id;
    statusAction.textContent = comment.status === "open" ? "Resolve" : "Reopen";
    card.append(statusAction);
    return card;
  };

  const renderCommentsDrawer = () => {
    if (drawerMode !== "comments") return;
    const openComments = openCommentCount();
    const summary = document.createElement("div");
    summary.className = "review-summary";
    const commentSummary = document.createElement("div");
    const commentValue = document.createElement("strong");
    commentValue.textContent = String(openComments);
    const commentLabel = document.createElement("span");
    commentLabel.textContent = "open comments";
    commentSummary.append(commentValue, commentLabel);
    const suggestionSummary = document.createElement("div");
    suggestionSummary.textContent = "Example suggestion · outside feedback totals";
    summary.append(commentSummary, suggestionSummary);

    const content = [summary];
    if (composeComment && pendingCommentContext) {
      const composer = document.createElement("div");
      composer.className = "comment-composer";
      const quote = document.createElement("p");
      quote.className = "comment-quote";
      quote.textContent = `“${pendingCommentContext.quote}”`;
      const label = document.createElement("label");
      label.textContent = "Comment";
      const textarea = document.createElement("textarea");
      textarea.rows = 3;
      textarea.dataset.commentInput = "";
      textarea.placeholder = "What should the writer consider?";
      label.append(textarea);
      const actions = document.createElement("div");
      actions.className = "comment-composer__actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.dataset.commentCancel = "";
      cancel.textContent = "Cancel";
      const add = document.createElement("button");
      add.type = "button";
      add.dataset.commentAdd = "";
      add.textContent = "Add comment";
      actions.append(cancel, add);
      composer.append(quote, label, actions);
      content.push(composer);
    }

    const suggestion = document.createElement("article");
    suggestion.className = "suggestion-card";
    const suggestionHeader = document.createElement("div");
    suggestionHeader.className = "suggestion-card__header";
    const suggestionTitle = document.createElement("strong");
    suggestionTitle.textContent = "Example · sample editor suggestion";
    const suggestionStatus = document.createElement("span");
    suggestionStatus.textContent = workflow.suggestion.status;
    suggestionHeader.append(suggestionTitle, suggestionStatus);
    const suggestionNote = document.createElement("p");
    suggestionNote.textContent = "Use plainer wording in the opening answer.";
    const change = document.createElement("div");
    change.className = "suggestion-change";
    const before = document.createElement("del");
    before.textContent = "Make a change in the opening paragraph";
    const arrow = document.createElement("span");
    arrow.textContent = "→";
    const after = document.createElement("ins");
    after.textContent = "Edit the first paragraph";
    change.append(before, arrow, after);
    suggestion.append(suggestionHeader, suggestionNote, change);
    if (workflow.suggestion.status === "open") {
      const actions = document.createElement("div");
      actions.className = "suggestion-card__actions";
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.dataset.suggestionAction = "dismiss";
      dismiss.textContent = "Dismiss";
      const accept = document.createElement("button");
      accept.type = "button";
      accept.dataset.suggestionAction = "accept";
      accept.textContent = "Accept";
      actions.append(dismiss, accept);
      suggestion.append(actions);
    }
    content.push(suggestion);

    const list = document.createElement("div");
    list.className = "comment-list";
    workflow.comments.forEach((comment) => list.append(commentCard(comment)));
    if (workflow.comments.length) content.push(list);
    drawerBody.replaceChildren(...content);
    if (composeComment) window.setTimeout(() => drawerBody.querySelector("[data-comment-input]")?.focus(), 0);
    updateReviewUI();
  };

  const openCommentsDrawer = ({ compose = false } = {}) => {
    const writerContext = compose ? writerCommentContext() : null;
    pendingCommentContext = writerContext
      ? { quote: writerContext.quote, location: writerContext.location }
      : compose ? selectionCommentContext() : null;
    composeComment = Boolean(compose && pendingCommentContext);
    openDrawer("Article review", "Comments & suggestions", "comments", composeComment ? { initialFocus: "[data-comment-input]" } : {});
    renderCommentsDrawer();
    if (compose && !pendingCommentContext) showToast("Select words in the article before adding a comment.");
  };

  const addComment = () => {
    const input = drawerBody.querySelector("[data-comment-input]");
    const body = input?.value.trim();
    if (!body || !pendingCommentContext) {
      showToast("Add a comment before saving it locally.");
      input?.focus();
      return;
    }
    workflow.comments.push({
      id: `comment-${commentCounter++}`,
      quote: pendingCommentContext.quote,
      location: pendingCommentContext.location,
      body,
      status: "open",
    });
    composeComment = false;
    pendingCommentContext = null;
    pushHistory();
    renderCommentsDrawer();
    showToast("Comment added");
  };

  const setCommentStatus = (id, status) => {
    const comment = workflow.comments.find((item) => item.id === id);
    if (!comment || !["open", "resolved"].includes(status)) return;
    comment.status = status;
    pushHistory();
    renderCommentsDrawer();
    showToast(status === "resolved" ? "Resolved the comment locally. Undo is available." : "Reopened the comment locally. Undo is available.");
  };

  const replaceFirstText = (root, search, replacement) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if (node.data.includes(search)) {
        node.data = node.data.replace(search, replacement);
        return true;
      }
      node = walker.nextNode();
    }
    return false;
  };

  const applySuggestion = (action) => {
    if (workflow.suggestion.status !== "open") return;
    if (action === "accept") {
      const changed = replaceFirstText(canvas.querySelector(".lead-copy"), "Make a change in the opening paragraph", "Edit the first paragraph");
      if (!changed) {
        showToast("The suggested wording was already changed, so there is nothing to accept.");
        return;
      }
      workflow.suggestion.status = "accepted";
      showToast("Accepted the sample suggestion locally. Undo is available.");
    } else {
      workflow.suggestion.status = "dismissed";
      showToast("Dismissed the sample suggestion locally. Undo is available.");
    }
    pushHistory();
    renderCommentsDrawer();
  };

  const formatActivityTime = (value) => {
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp) || timestamp === 0) return "This browser";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(timestamp));
  };

  const activityCard = (entry) => {
    const card = document.createElement("article");
    card.className = "activity-card";
    card.dataset.kind = entry.kind;
    const header = document.createElement("div");
    header.className = "activity-card__header";
    const kind = document.createElement("span");
    kind.className = "activity-kind";
    kind.textContent = entry.kind === "change" ? "Change" : entry.kind === "status" ? "Status" : "Decision";
    const meta = document.createElement("span");
    meta.className = "activity-meta";
    meta.textContent = `You · ${formatActivityTime(entry.createdAt)}`;
    header.append(kind, meta);
    const title = document.createElement("h3");
    title.textContent = entry.title;
    card.append(header, title);
    if (entry.body) {
      const body = document.createElement("p");
      body.textContent = entry.body;
      card.append(body);
    }
    const actions = document.createElement("div");
    actions.className = "activity-actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.dataset.activityCopy = entry.id;
    copy.textContent = "Copy note";
    actions.append(copy);
    card.append(actions);
    return card;
  };

  const renderActivityDrawer = () => {
    if (drawerMode !== "activity") return;
    const boundary = document.createElement("p");
    boundary.className = "drawer-note";
    boundary.textContent = "Saved in this browser. Copying a note sends nothing.";

    const composer = document.createElement("div");
    composer.className = "comment-composer activity-composer";
    const label = document.createElement("label");
    label.textContent = "Decision or context";
    const input = document.createElement("textarea");
    input.rows = 3;
    input.dataset.activityInput = "";
    input.placeholder = "Record what was decided and why.";
    label.append(input);
    const composerActions = document.createElement("div");
    composerActions.className = "comment-composer__actions";
    const add = document.createElement("button");
    add.type = "button";
    add.dataset.activityAdd = "";
    add.textContent = "Add decision";
    composerActions.append(add);
    composer.append(label, composerActions);

    const list = document.createElement("div");
    list.className = "activity-list";
    [...workflow.activity].reverse().forEach((entry) => list.append(activityCard(entry)));
    if (!workflow.activity.length) {
      const empty = document.createElement("p");
      empty.className = "asset-empty";
      empty.textContent = "No activity recorded for this draft yet.";
      list.append(empty);
    }

    drawerBody.replaceChildren(boundary, composer, list);
    updateReviewUI();
  };

  const openActivityDrawer = () => {
    openDrawer("Article review", "Activity & decisions", "activity");
    renderActivityDrawer();
  };

  const addActivityDecision = () => {
    const input = drawerBody.querySelector("[data-activity-input]");
    const body = input?.value.trim();
    if (!body) {
      showToast("Add the decision or context first.");
      input?.focus();
      return;
    }
    recordActivity({ kind: "decision", title: "Decision note", body });
    pushHistory({ preserveReview: true });
    renderActivityDrawer();
    showToast("Decision added to this draft");
  };

  const copyActivityContext = async (id) => {
    const entry = workflow.activity.find((item) => item.id === id);
    if (!entry) return;
    const reviewTruth = projectReviewTruth({ articleHealth: flushIssues(), openComments: openCommentCount() });
    const context = [
      "Article Forge review context",
      `Article: ${normalizeArticleTitle(currentTitle) || articleConfigs[currentDocumentId].titlePlaceholder}`,
      `Status: ${workflow.reviewStatus === "ready" ? "Ready for review" : "Draft"}`,
      `${entry.kind === "decision" ? "Decision" : entry.kind === "change" ? "Change" : "Status"}: ${entry.title}`,
      entry.body ? `Details: ${entry.body}` : "",
      `Needs attention: ${reviewTruth.attention_count} (${reviewTruth.blocking_issues} blocking issues, ${reviewTruth.open_comments} open comments)`,
      `Article Health: ${reviewFindingsLabel(reviewTruth)}`,
    ].filter(Boolean).join("\n");
    const copied = await clipboardWrite(context);
    showToast(copied ? "Context copied. Nothing was sent." : "Could not copy in this browser. Nothing was sent.");
  };

  const healthElement = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const focusWriterFinding = (finding) => {
    const indices = [...String(finding.subject.path || "").matchAll(/\.content\[(\d+)\]/gu)]
      .map((match) => Number(match[1]));
    let node = writerEditor?.state.doc;
    let position = 0;
    for (let depth = 0; node && depth < indices.length; depth++) {
      const index = indices[depth];
      if (!Number.isInteger(index) || index < 0 || index >= node.childCount) return null;
      if (depth > 0) position += 1;
      for (let sibling = 0; sibling < index; sibling++) position += node.child(sibling).nodeSize;
      node = node.child(index);
    }
    if (!node || !indices.length) {
      return focusWriterTopLevel(writerEditor, finding.focus.position) ? { target: null } : null;
    }
    const selectsWholeNode = node.isAtom && !node.isText;
    const selectionPosition = selectsWholeNode ? position : Math.min(position + (node.isText ? 0 : 1), writerEditor.state.doc.content.size);
    const selected = (selectsWholeNode
      ? writerEditor.chain().focus().setNodeSelection(position)
      : writerEditor.chain().focus().setTextSelection(selectionPosition)).run();
    if (!selected) return null;
    writerEditor.view.focus();
    const targetNode = writerEditor.view.nodeDOM(position);
    return { target: targetNode instanceof Element ? targetNode : targetNode?.parentElement || null };
  };
  const renderArticleHealth = (report = articleHealthReport()) => {
    const counted = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;
    const eligible = report.coverage.filter((check) => report.eligible_check_ids?.includes(check.check_id));
    const unknown = report.coverage.filter(({ verdict }) => verdict === "unknown");
    const unknownCount = eligible.filter(({ verdict }) => verdict === "unknown").length;
    const unchecked = report.findings.filter((f) => f.confidence === "unverifiable" || f.check_id === "link_internal_route_unverifiable");
    const status = healthElement("p", report.status === "unavailable" ? "Article health could not run" : `${report.status === "clear" ? "Clear" : report.status === "blocked" ? "Blocked" : "Attention"}: ${counted(report.summary.blocker, "blocker")} · ${counted(report.summary.warning, "warning")} · ${counted(report.summary.suggestion, "suggestion")}${unchecked.length ? ` (including ${counted(unchecked.length, "finding")} not checked)` : ""}`, "article-health__verdict");
    status.dataset.healthStatus = report.status;
    status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
    const readiness = healthElement("p", report.status === "unavailable" ? "Article health is unavailable. Check again before marking ready." : report.summary.review_readiness.gate === "clear" ? "No blockers. This draft can be marked ready; warnings and suggestions do not gate review." : "Fix the blockers before marking this draft ready.");
    const coverage = healthElement("p", report.status === "unavailable" ? "Eligible check types could not be determined." : `${eligible.length - unknownCount} of ${counted(eligible.length, "eligible check type")} completed · ${counted(unknownCount, "check type")} could not be checked.`, "drawer-note");
    coverage.dataset.healthCoverage = "";
    const announcement = healthElement("p", "", "sr-only");
    announcement.dataset.healthFocusStatus = "";
    announcement.setAttribute("role", "status"); announcement.setAttribute("aria-live", "polite");
    const notChecked = healthElement("details", undefined, "article-health__unchecked");
    notChecked.append(healthElement("summary", `Could not be checked (${counted(unchecked.length + unknown.length, "item")})`));
    const uncheckedList = healthElement("ol");
    const renderFinding = (finding, label) => {
      const notVerified = unchecked.includes(finding);
      const severity = `${finding.severity[0].toUpperCase() + finding.severity.slice(1)}${notVerified ? " · Not checked" : ""}`;
      const row = healthElement("li", undefined, "article-health__finding");
      row.dataset.healthCheck = finding.check_id;
      row.setAttribute("aria-label", `${severity}. ${label}. ${finding.title}. ${finding.detail}`);
      const chip = healthElement("span", severity, `state-badge state-badge--${notVerified ? "beta article-health__not-checked" : finding.severity === "blocker" ? "paused" : finding.severity === "warning" ? "coming-soon" : "beta"}`);
      row.append(chip, healthElement("strong", finding.title), healthElement("p", finding.detail));
      if (finding.subject.excerpt) row.append(healthElement("p", finding.subject.excerpt, "article-health__excerpt"));
      if (finding.stale_pattern) {
        const stale = healthElement("section", undefined, "article-health__stale-pattern");
        stale.dataset.staleWarning = finding.stale_pattern.instance_id;
        const changes = healthElement("dl", undefined, "article-health__stale-diff");
        finding.stale_pattern.changes.forEach((change) => {
          const changeRow = healthElement("div");
          changeRow.append(
            healthElement("dt", change.label),
            healthElement("dd", `${change.from} → ${change.to}`),
          );
          changes.append(changeRow);
        });
        const update = healthElement("button", `Update this local copy to v${finding.stale_pattern.current_version}`, "review-button");
        update.type = "button";
        update.dataset.explicitUpdatePattern = finding.stale_pattern.instance_id;
        stale.append(healthElement("p", "Nothing updates automatically. Compatible contributor values are preserved; conflicts stop the update."), changes, update);
        row.append(stale);
      }
      const focus = healthElement("button", "Go to content", "quiet-button");
      focus.type = "button";
      focus.dataset.healthFocus = finding.id;
      focus.setAttribute("aria-label", `Go to ${finding.subject.excerpt || finding.subject.node_type || finding.title} (${finding.id})`);
      focus.disabled = !finding.focus.available;
      if (!finding.focus.available) {
        focus.title = finding.focus.reason;
        row.append(healthElement("small", finding.focus.reason));
      }
      focus.addEventListener("click", () => {
        const changedSurface = currentSurface !== "write";
        if (changedSurface) setSurface("write", { preserveDrawer: true });
        let focused = true;
        let target = null;
        if (finding.subject.kind === "article_title") {
          if (currentDocumentId === "existing" && !titleRenameActive) toggleTitleRename();
          else writerTitle.focus();
          target = writerTitle;
        } else {
          const result = focusWriterFinding(finding);
          focused = Boolean(result);
          target = result?.target;
        }
        announcement.textContent = focused
          ? `${changedSurface ? "Switched to Write. " : ""}Focused ${finding.subject.excerpt || finding.title}.`
          : "This finding no longer matches an editable Writer block. Run Article Health again.";
        target?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      });
      row.append(focus);
      return row;
    };
    const sections = report.groups.map((group) => {
      const section = healthElement("section", undefined, "article-health__group");
      section.append(healthElement("h3", group.label));
      const list = healthElement("ol");
      const suggestions = healthElement("details");
      const suggested = report.findings.filter((f) => f.group === group.id && f.severity === "suggestion" && !unchecked.includes(f));
      suggestions.append(healthElement("summary", counted(suggested.length, "suggestion")));
      const suggestionList = healthElement("ol");
      for (const severity of ["blocker", "warning", "suggestion"]) {
        for (const finding of report.findings.filter((f) => f.group === group.id && f.severity === severity)) {
          const row = renderFinding(finding, group.label);
          if (unchecked.includes(finding)) uncheckedList.append(row);
          else if (severity === "suggestion") suggestionList.append(row);
          else list.append(row);
        }
      }
      if (list.childElementCount) section.append(list);
      if (suggested.length) { suggestions.append(suggestionList); section.append(suggestions); }
      return list.childElementCount || suggested.length ? section : null;
    }).filter(Boolean);
    notChecked.append(uncheckedList);
    for (const item of unknown) {
      const row = healthElement("li", `Check type ${item.check_id.replaceAll("_", " ")}: ${item.reason}`);
      row.dataset.healthUnknownCheck = item.check_id;
      uncheckedList.append(row);
    }
    const retry = healthElement("button", "Check again", "quiet-button");
    retry.type = "button"; retry.dataset.healthRetry = "";
    retry.addEventListener("click", () => { healthPackageMemo = null; updateIssues(); drawerBody.querySelector("[data-health-retry]")?.focus(); });
    const standardTitles = {
      "answer-first": "Answer first",
      "key-takeaways": "Key takeaways",
      "question-headings": "Question headings",
      "richer-body-blocks": "Fewer richer blocks",
      "media-proof": "Media earns space",
      "relative-link-handoff": "Clean handoff",
    };
    const standards = healthElement("ol", undefined, "article-health__standards");
    standards.dataset.healthStandards = "";
    if (report.status !== "unavailable") {
      for (const id of EDITORIAL_HEALTH_CHECK_IDS) {
        const row = report.coverage.find((check) => check.check_id === id);
        const ran = report.eligible_check_ids?.includes(id) && row?.verdict !== "unknown";
        const statusWord = !ran ? "Needs a person" : row.verdict === "fail" ? "Suggestion" : "Met";
        const item = healthElement("li", `${standardTitles[id]} — ${statusWord}`);
        item.dataset.healthStandard = id;
        item.dataset.healthStandardStatus = statusWord === "Needs a person" ? "needs-a-person" : statusWord === "Suggestion" ? "suggestion" : "met";
        standards.append(item);
      }
    }
    drawerBody.replaceChildren(status, readiness, coverage, standards, ...sections, notChecked, retry, announcement);
  };
  const showIssuesDrawer = () => {
    const report = flushIssues();
    openDrawer("Review check", "Article health", "issues");
    if (drawerReturnFocus?.closest("[data-review-dialog], [data-drawer-body]")) drawerReturnFocus = reviewButton;
    renderArticleHealth(report);
  };

  const revisionUnavailableMessage = (reason, recordedVersion = "") => ({
    no_checkpoint: "No starting snapshot is available yet. Save a checkpoint to start comparing this draft.",
    protected_source_baseline_unavailable: "Protected content cannot be verified because the immutable raw-source baseline is unavailable.",
    storage_unavailable: "Browser-local storage is unavailable in this context.",
    corrupt_snapshot: "The browser-local comparison snapshot is corrupt. It was left in place.",
    unsupported_snapshot_version: `This snapshot uses ${recordedVersion || "an unsupported version"} and was left in place.`,
    not_available_in_production: "There is no server-side article persistence, so there is nothing to compare against.",
    editor_unavailable: "The Writer editor is unavailable, so this draft cannot be compared.",
  })[reason] || "Revision Compare is unavailable in this context.";

  const revisionSummarySentence = (result) => {
    const baselineLabel = (result.baseline.label || "checkpoint").toLowerCase();
    if (result.status === "identical") return `No changes since the ${baselineLabel}`;
    if (result.status === "unavailable") return revisionUnavailableMessage(result.unavailable_reason);
    const { added, changed, moved, removed, total } = result.changes
      .filter(({ position_only: positionOnly }) => !positionOnly)
      .reduce((summary, change) => ({
        ...summary,
        [change.kind]: summary[change.kind] + 1,
        total: summary.total + 1,
      }), { added: 0, changed: 0, moved: 0, removed: 0, total: 0 });
    if (total === 0) return `No content changes since the ${baselineLabel}`;
    return `${total} ${total === 1 ? "change" : "changes"} since the ${baselineLabel} — ${added} added, ${changed} changed, ${moved} moved, ${removed} removed.`;
  };

  const revisionValueLabel = (value) => {
    if (value === null || value === undefined || value === "") return "None";
    return String(value);
  };

  const revisionCategoryLabel = (category) => ({
    title_metadata: "Title and metadata",
    sections: "Sections and headings",
    prose: "Prose and lists",
    links: "Links",
    images_layout: "Images and layouts",
    section_patterns: "Section patterns",
    protected: "Protected content",
  })[category] || category;

  const revisionCompareViewKey = "af.demo.guides.revision-compare-view.v1";
  const revisionCompareViews = [
    ["change-list", "Change list"],
    ["in-place", "Edits in place"],
    ["new-words", "Only the new words"],
    ["beside", "Current beside updated"],
    ["hidden", "Changes hidden"],
  ];
  const readRevisionCompareView = () => {
    try {
      const value = window.localStorage?.getItem(revisionCompareViewKey);
      return revisionCompareViews.some(([id]) => id === value) ? value : "change-list";
    } catch {
      return "change-list";
    }
  };
  const writeRevisionCompareView = (value) => {
    if (!revisionCompareViews.some(([id]) => id === value)) return;
    try { window.localStorage?.setItem(revisionCompareViewKey, value); }
    catch { /* The choice still applies until this page closes. */ }
  };
  const revisionParagraphTreatment = (change, view) => {
    if (view === "change-list" || change.kind !== "changed" || change.unit !== "paragraph") return null;
    const baseline = revisionValueLabel(change.excerpt.baseline);
    const current = revisionValueLabel(change.excerpt.current);
    if (view === "in-place") {
      const line = document.createElement("p");
      const struck = document.createElement("s");
      struck.textContent = baseline;
      line.append(struck, document.createTextNode(` ${current}`));
      return line;
    }
    if (view === "new-words") {
      const line = document.createElement("p");
      line.textContent = current;
      return line;
    }
    if (view === "beside") {
      const stack = document.createElement("div");
      stack.className = "revision-change__beside";
      for (const [label, value] of [["Current", baseline], ["Updated", current]]) {
        const line = document.createElement("p");
        const name = document.createElement("span");
        name.className = "revision-change__role";
        name.textContent = label;
        line.append(name, document.createTextNode(value));
        stack.append(line);
      }
      return stack;
    }
    return null;
  };

  const renderRevisionChange = (change, categoryLabel, view = "change-list") => {
    const row = document.createElement("li");
    row.className = `revision-change revision-change--${change.kind}`;
    row.dataset.revisionChange = change.id;
    const kindWord = `${change.kind[0].toUpperCase()}${change.kind.slice(1)}`;
    const header = document.createElement("div");
    header.className = "revision-change__header";
    const chip = document.createElement("span");
    chip.className = `revision-change__chip revision-change__chip--${change.kind}`;
    chip.textContent = kindWord;
    const label = document.createElement("strong");
    label.textContent = change.label;
    header.append(chip, label);
    row.append(header);

    const accessibleDetails = [];
    if (change.kind === "moved") {
      const moved = document.createElement("p");
      const sectionCount = change.detail.find(({ field }) => field === "section_block_count")?.to;
      moved.textContent = `Moved from position ${Number(change.baseline_position) + 1} to position ${Number(change.current_position) + 1}${sectionCount === undefined ? "" : ` with ${sectionCount} blocks in its section`}.`;
      accessibleDetails.push(moved.textContent);
      row.append(moved);
    }
    const paragraphView = change.kind === "changed" && change.unit === "paragraph" && view !== "change-list";
    if (change.detail.length) {
      const details = document.createElement("dl");
      details.className = "revision-change__details";
      change.detail
        .filter(({ field }) => field !== "section_block_count" && !(paragraphView && field === "text"))
        .forEach(({ field, from, to }) => {
          const wrapper = document.createElement("div");
          const term = document.createElement("dt");
          term.textContent = field.replace(/^definition_/u, "section_pattern_").replace(/^pattern_/u, "section_pattern_").replaceAll("_", " ");
          const description = document.createElement("dd");
          description.textContent = `${revisionValueLabel(from)} → ${revisionValueLabel(to)}`;
          accessibleDetails.push(`${term.textContent} ${description.textContent}`);
          wrapper.append(term, description);
          details.append(wrapper);
        });
      if (details.childElementCount) row.append(details);
    }
    const treated = revisionParagraphTreatment(change, view);
    if (treated) {
      accessibleDetails.push(treated.textContent);
      row.append(treated);
    } else if (change.kind === "changed" && change.unit === "paragraph") {
      const edited = document.createElement("p");
      edited.textContent = `Text edited: ${revisionValueLabel(change.excerpt.baseline)} → ${revisionValueLabel(change.excerpt.current)}`;
      accessibleDetails.push(edited.textContent);
      row.append(edited);
    } else if (change.kind === "added" && change.excerpt.current) {
      const added = document.createElement("p");
      added.textContent = change.excerpt.current;
      accessibleDetails.push(added.textContent);
      row.append(added);
    } else if (change.kind === "removed" && change.excerpt.baseline) {
      const removed = document.createElement("p");
      removed.textContent = change.excerpt.baseline;
      accessibleDetails.push(removed.textContent);
      row.append(removed);
    }
    row.setAttribute(
      "aria-label",
      `${kindWord}. ${categoryLabel}. ${change.label}.${accessibleDetails.length ? ` ${accessibleDetails.join(" ")}` : ""}`,
    );
    return row;
  };

  const renderRevisionCompare = () => {
    const immutableRead = readRevisionSnapshot(currentDocumentId, "baseline");
    const checkpointRead = readRevisionSnapshot(currentDocumentId, "checkpoint");
    if (currentDocumentId === "scratch") revisionBaselineSelection = "checkpoint";
    if (revisionBaselineSelection === "checkpoint" && !checkpointRead.record && immutableRead.record) {
      revisionBaselineSelection = "baseline";
    }
    if (revisionBaselineSelection === "baseline" && !immutableRead.record && checkpointRead.record) {
      revisionBaselineSelection = "checkpoint";
    }
    const { result, baselineRead } = revisionComparison(revisionBaselineSelection);
    reviewDialog.querySelector("[data-review-revision-reference]").textContent = revisionReferenceLabel();
    const reference = document.createElement("p");
    reference.className = "drawer-note";
    reference.dataset.revisionReference = "";
    reference.textContent = revisionReferenceLabel();
    const content = [reference];

    if (checkpointRead.record) {
      const selector = document.createElement("div");
      selector.className = "revision-baseline-selector";
      selector.setAttribute("role", "group");
      selector.setAttribute("aria-label", "Comparison starting point");
      [
        ["baseline", immutableRead.record?.label],
        ["checkpoint", checkpointRead.record.label],
      ].filter(([, label]) => label).forEach(([selection, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.revisionBaseline = selection;
        button.textContent = revisionReferenceLabel(selection);
        button.setAttribute("aria-pressed", String(revisionBaselineSelection === selection));
        selector.append(button);
      });
      content.push(selector);
    }

    const status = document.createElement("p");
    status.className = "revision-compare__status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = result.status === "unavailable"
      ? revisionUnavailableMessage(result.unavailable_reason, baselineRead.recordedVersion)
      : revisionSummarySentence(result);
    content.push(status);

    const view = readRevisionCompareView();
    const viewControl = document.createElement("label");
    viewControl.className = "revision-compare__view";
    const viewLabel = document.createElement("span");
    viewLabel.textContent = "Show changes";
    const viewSelect = document.createElement("select");
    viewSelect.dataset.revisionView = "";
    viewSelect.setAttribute("aria-label", "Show changes");
    for (const [id, label] of revisionCompareViews) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = label;
      option.selected = id === view;
      viewSelect.append(option);
    }
    viewSelect.addEventListener("change", () => {
      writeRevisionCompareView(viewSelect.value);
      renderRevisionCompare();
    });
    viewControl.append(viewLabel, viewSelect);
    content.push(viewControl);

    if (result.baseline.source_drift) {
      const drift = document.createElement("p");
      drift.className = "revision-compare__drift";
      drift.textContent = `This baseline was captured on build ${baselineRead.record?.prototype_version || "unknown"}. The starting article has changed since.`;
      content.push(drift);
    }

    if (result.baseline.captured_at) {
      const captured = document.createElement("p");
      captured.className = "revision-compare__captured";
      const time = new Date(result.baseline.captured_at);
      captured.textContent = `${result.baseline.label} · captured ${Number.isFinite(time.valueOf()) ? time.toLocaleString() : result.baseline.captured_at}`;
      content.push(captured);
    }

    if (result.status === "changed" && view !== "hidden") {
      const protectedChanged = result.changes.some((change) =>
        change.protected && !change.position_only);
      if (protectedChanged) {
        const protectedNotice = document.createElement("p");
        protectedNotice.className = "revision-compare__protected";
        protectedNotice.textContent = "Protected content moved, appeared, or disappeared. This may reflect a source change rather than a writer edit.";
        content.push(protectedNotice);
      }
      (result.position_shifts?.groups || []).forEach((group) => {
        const disclosure = document.createElement("details");
        disclosure.className = "revision-category revision-position-shifts";
        disclosure.dataset.revisionPositionShifts = String(group.offset);
        const summary = document.createElement("summary");
        summary.textContent = group.statement;
        const list = document.createElement("ol");
        result.changes
          .filter((change) => change.position_only
            && change.current_position - change.baseline_position === group.offset)
          .forEach((change) => list.append(renderRevisionChange(
            change,
            revisionCategoryLabel(change.category),
            view,
          )));
        disclosure.append(summary, list);
        content.push(disclosure);
      });
      const categories = [...result.categories].sort((left, right) => {
        if (protectedChanged && left.id === "protected") return -1;
        if (protectedChanged && right.id === "protected") return 1;
        return REVISION_COMPARE_CATEGORY_IDS.indexOf(left.id)
          - REVISION_COMPARE_CATEGORY_IDS.indexOf(right.id);
      });
      categories.forEach((category) => {
        const section = document.createElement("section");
        section.className = "revision-category";
        const heading = document.createElement("h3");
        heading.textContent = `${category.label} (${category.count})`;
        const list = document.createElement("ol");
        result.changes
          .filter(({ category: id, position_only: positionOnly }) =>
            id === category.id && !positionOnly)
          .forEach((change) => list.append(renderRevisionChange(change, category.label, view)));
        section.append(heading, list);
        content.push(section);
      });
    }

    if (runtimeMode === WRITER_RUNTIME_MODES.demo && writerEditor) {
      const actions = document.createElement("div");
      actions.className = "drawer-actions revision-compare__actions";
      const checkpoint = document.createElement("button");
      checkpoint.type = "button";
      checkpoint.className = "quiet-button";
      checkpoint.dataset.revisionCheckpoint = "save";
      checkpoint.textContent = checkpointRead.record ? "Replace checkpoint" : "Save checkpoint";
      actions.append(checkpoint);
      content.push(actions);
    }

    drawerBody.replaceChildren(...content);
  };

  const showRevisionCompare = (returnFocus = null) => {
    openDrawer("Check", "Revision compare", "revision-compare");
    if (returnFocus) drawerReturnFocus = returnFocus;
    renderRevisionCompare();
  };

  const openReviewDialog = () => {
    flushAutoSave();
    updateIssues();
    updateReviewUI();
    reviewDialog.showModal();
    void prepareReviewFileControl();
    reviewButton.setAttribute("aria-expanded", "true");
  };

  const openReviewDestination = (action, open) => {
    const fromReview = reviewDialog.open;
    if (fromReview) {
      reviewDialog.close();
      reviewButton.setAttribute("aria-expanded", "false");
    }
    open();
    if (fromReview) {
      drawerReviewAction = action;
      drawerReviewBack.hidden = false;
      drawerReturnFocus = reviewButton;
    }
  };

  const markReadyLocally = () => {
    const health = flushIssues();
    if (health.status === "unavailable" || health.summary.review_readiness.gate !== "clear") {
      openReviewDestination("mark-ready", showIssuesDrawer);
      showToast(health.status === "unavailable" ? "Draft not marked ready: Article health could not run." : `Draft not marked ready: ${health.summary.blocker} blocker${health.summary.blocker === 1 ? "" : "s"} must be fixed.`);
      return;
    }
    if (workflow.reviewStatus === "ready") {
      reviewDialog.close();
      showToast("This draft is already ready for review");
      return;
    }
    workflow.reviewStatus = "ready";
    workflow.readyMarkedAt = new Date().toISOString();
    recordActivity({
      kind: "status",
      title: "Marked ready for review",
      body: `${openCommentCount()} open comments · ${workflow.activity.filter((entry) => entry.kind === "decision").length} decision notes`,
    });
    pushHistory({ preserveReview: true });
    reviewDialog.close();
    updateReviewUI();
    showToast("Ready for review");
  };

  const openArticlesDialog = () => {
    flushAutoSave();
    updateSaveState();
    captureDocumentState();
    if (articlesResetConfirmation) articlesResetConfirmation.hidden = true;
    if (articlesImportFeedback) {
      articlesImportFeedback.hidden = true;
      articlesImportFeedback.textContent = "";
    }
    articlesDialog.showModal();
  };

  const hasStoredDraftFor = (documentId) => {
    if (documentId === currentDocumentId && (hasSavedDraft || writerHasSavedDraft || hasSavedTitle)) return true;
    const cached = documentStates.get(documentId);
    if (cached && (cached.hasSavedDraft || cached.writerHasSavedDraft || cached.hasSavedTitle)) return true;
    if (!demoStorage) return false;
    try {
      return Boolean(
        demoStorage.getItem(writerStorageKey(documentId))
        || demoStorage.getItem(storageKey(documentId))
        || demoStorage.getItem(titleStorageKey(documentId)) !== null,
      );
    } catch {
      return false;
    }
  };

  const showImportError = (message) => {
    if (articlesImportFeedback) {
      articlesImportFeedback.textContent = message;
      articlesImportFeedback.hidden = false;
    }
    showToast(message);
  };

  const importDraftFromFile = async (file) => {
    if (!file) return;
    if (file.size > IMPORTED_DRAFT_MAX_BYTES) {
      showImportError("This JSON file is larger than 2 MB and cannot be imported.");
      return;
    }
    let rawText = "";
    try {
      rawText = await file.text();
    } catch {
      showImportError("Could not read that file in this browser.");
      return;
    }
    const parsed = parseImportedDraftJSON(rawText);
    if (!parsed.ok) {
      showImportError(parsed.error);
      return;
    }
    const targetDocumentId = parsed.documentId && articleConfigs[parsed.documentId]
      ? parsed.documentId
      : "scratch";
    const targetLabel = articleConfigs[targetDocumentId]?.title || "Blank article";
    if (hasStoredDraftFor(targetDocumentId)) {
      const confirmed = window.confirm(
        `Replace the saved draft in "${targetLabel}" with "${parsed.title || file.name}"?`,
      );
      if (!confirmed) return;
    }
    await switchDocument(targetDocumentId, { hydrateWriter: true });
    if (parsed.title) {
      currentTitle = parsed.title;
      writerTitle.textContent = currentTitle;
      articleTitle.textContent = currentTitle;
      updateArticleChrome(targetDocumentId, currentTitle);
    }
    const hydratedImportedDoc = await hydrateLocalWriterDocument(parsed.document);
    mountWriter(hydratedImportedDoc);
    invalidateRevisionBaselineCache(targetDocumentId);
    markDraft();
    updateWriterToolbar();
    updateWriterStats();
    updatePreviewStaleness();
    updateIssues();
    pushHistory();
    saveLocal({ announce: false });
    captureDocumentState();
    closeDrawer();
    if (articlesDialog?.open) articlesDialog.close();
    showToast(`Imported "${parsed.title || file.name}" into this browser.`);
  };

  articlesImportInput?.addEventListener("change", () => {
    const file = articlesImportInput.files?.[0];
    articlesImportInput.value = "";
    if (file) void importDraftFromFile(file);
  });

  const humanizeAssetName = (asset) => {
    const source = asset.title || asset.filename || "Untitled image";
    return source
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (character) => character.toUpperCase());
  };

  const formatBytes = (value) => {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return "Size unavailable";
    if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  };

  const formatAssetDimensions = (asset) => Number.isFinite(asset?.width) && Number.isFinite(asset?.height)
    ? `${asset.width} × ${asset.height}`
    : "Dimensions unavailable";

  const assetFormatLabel = (contentType) => ({
    "image/gif": "GIF",
    "image/jpeg": "JPG",
    "image/png": "PNG",
    "image/webp": "WebP",
  })[contentType] || "Image";

  const formatAssetCaptureDate = (value) => {
    if (!Number.isFinite(Date.parse(value))) return "date unavailable";
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(value));
  };

  const setAssetImageSource = (image, asset) => {
    image.src = asset.src;
    if (asset.fallbackSrc && asset.fallbackSrc !== asset.src) {
      image.addEventListener("error", () => {
        if (image.src.endsWith(asset.fallbackSrc)) return;
        image.src = asset.fallbackSrc;
        image.dataset.assetImageFallback = "true";
      }, { once: true });
    }
  };

  const humanizeAssetTag = (tag) => String(tag || "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

  const showAssetInspector = (assetId) => {
    const asset = assetById(assetId);
    if (!asset || !assetInspector || !assetInspectorImage || !assetInspectorTitle) return;
    inspectedAssetId = asset.id;
    const name = humanizeAssetName(asset);
    setAssetImageSource(assetInspectorImage, asset);
    assetInspectorImage.alt = asset.alt || `${name} preview`;
    assetInspectorTitle.textContent = name;
    if (assetInspectorUse) assetInspectorUse.textContent = replacingImage ? "Replace image" : "Use image";
    if (assetInspectorMeta) {
      assetInspectorMeta.textContent = `${formatAssetDimensions(asset)} · ${formatBytes(asset.bytes)} · ${assetFormatLabel(asset.contentType)}`;
    }
    if (assetInspectorAlt) {
      assetInspectorAlt.textContent = asset.alt
        ? `Alt text: ${asset.alt}`
        : "Alt text is missing. Add a description before sharing this image for review.";
      assetInspectorAlt.dataset.missing = asset.alt ? "false" : "true";
    }
    if (assetInspectorSourceAlt) assetInspectorSourceAlt.textContent = asset.localStaged
      ? "This browser-local image has draft alt text. Review it before downloading."
      : asset.alt
        ? "Check whether the description fits this placement."
        : "Copy an alt-text proposal to draft a description.";
    if (assetAltProposal) assetAltProposal.hidden = Boolean(asset.localStaged);
    if (assetInspectorTags) {
      const tags = (asset.tags || []).map((tag) => {
        const chip = document.createElement("span");
        chip.textContent = humanizeAssetTag(tag);
        return chip;
      });
      assetInspectorTags.replaceChildren(...tags);
    }
    if (assetInspectorBoundary) {
      assetInspectorBoundary.textContent = asset.localStaged ? "Stored in this browser." : "Bundled with the Article Forge Help Center.";
    }
    if (assetInspectorOriginal) assetInspectorOriginal.href = asset.originalUrl;
    assetInspector.showModal();
  };

  const assetHealthReport = () => {
    const column = document.querySelector(".article-layout");
    const width = column ? Number.parseFloat(window.getComputedStyle(column).maxWidth) : NaN;
    const placements = [];
    const visit = (node) => {
      if (node?.type === "assetBlock") placements.push({
        asset_id: node.attrs?.assetId, width_percent: node.attrs?.width ?? 100, crop: node.attrs?.crop,
      });
      (node?.content || []).forEach(visit);
    };
    visit(writerEditor?.getJSON());
    return compileAssetHealth({
      catalog: assetCatalog, receipt: null,
      fallbackSnapshot: fallbackAssetSnapshot, placements, now: Date.now(),
      referenceColumn: Number.isFinite(width) && width > 0
        ? { width, source: "styles.css .article-layout max-width (computed CSS)" } : null,
    });
  };

  const renderAssetHealth = () => {
    const report = assetHealthReport();
    const panel = healthElement("details", undefined, "asset-health");
    panel.dataset.assetHealth = report.mode;
    panel.dataset.assetHealthFingerprint = report.content_fingerprint.value;
    panel.append(healthElement("summary", `Asset Health · ${report.summary.asset_count} assets · ${report.summary.by_severity.review} review findings`));
    const summary = healthElement("p", `${report.summary.bundled_bytes_count} with built-in bytes · ${report.summary.remote_only_count} remote-only · ${report.summary.unknown_dimensions_count} unknown dimensions · ${report.summary.orphaned_bundled_count} built-in assets outside this catalog.`);
    summary.dataset.assetHealthSummary = "";
    panel.append(summary, healthElement("p", "Read only. Findings never alter the draft or its readiness gate."));
    panel.append(healthElement("p", `${report.summary.receipt_current_count} in the receipt's article set and ${report.summary.receipt_related_count} related assets. The report includes all catalog rows, even those not placed in the draft.`));
    for (const [label, capture] of Object.entries(report.captures)) {
      panel.append(healthElement("p", `${label === "receipt" ? "Receipt" : "Fallback"} capture: ${capture.captured_at || "unknown"} · age ${capture.age_days === null ? "unknown" : `${capture.age_days.toFixed(1)} days`}.`));
    }
    panel.append(healthElement("p", report.coverage.upstream_limit));
    panel.append(healthElement("p", "Superseded means a recorded update post-dates capture. New assets require recapture via corepack pnpm asset-bridge:build."));
    panel.append(healthElement("p", report.layout_compatibility.reference_column
      ? `Layout reference: ${report.layout_compatibility.reference_column.width}px from ${report.layout_compatibility.reference_column.source}. ${report.layout_compatibility.basis}`
      : "Layout compatibility unknown: no reference column could be established."));
    for (const severity of ASSET_HEALTH_SEVERITIES) {
      const group = healthElement("details");
      group.dataset.assetHealthSeverity = severity;
      group.append(healthElement("summary", `${severity} · ${report.summary.by_severity[severity]}`));
      const list = healthElement("ul");
      for (const finding of report.findings.filter((item) => item.severity === severity)) {
        const measured = finding.evidence.coverage_loss !== undefined
          ? ` Hidden source area: ${(finding.evidence.coverage_loss * 100).toFixed(1)}%.`
          : finding.evidence.scale !== undefined ? ` Scale: ${finding.evidence.scale.toFixed(2)}×.` : "";
        const item = healthElement("li", `${finding.code}: ${finding.message}${measured} ${finding.asset_ids.length ? `Asset IDs: ${finding.asset_ids.join(", ")}.` : ""}`);
        item.dataset.assetHealthFinding = finding.code;
        list.append(item);
      }
      group.append(list);
      panel.append(group);
    }
    const rows = healthElement("details");
    rows.append(healthElement("summary", `Per-asset provenance and dimensions (${report.rows.length})`));
    const rowList = healthElement("ul");
    for (const row of report.rows) {
      const item = healthElement("li", `${row.filename} (${row.asset_id}): ${row.provenance}; ${row.width === null ? "dimensions unknown" : `${row.width} × ${row.height}px`}; ${row.bytes === null ? "byte size unknown" : `${row.bytes} bytes`}; ${row.backfilled_fields.length ? `fallback supplied ${row.backfilled_fields.join(" and ")}` : "no dimension backfill"}.`);
      item.dataset.assetHealthRow = row.asset_id;
      rowList.append(item);
    }
    rows.append(rowList);
    panel.append(rows, healthElement("p", `Article Health owns document-level media checks: ${report.coverage.article_health_check_refs.join(", ")}. Asset Health does not recheck alt text.`));
    panel.append(healthElement("p", `Package v1 ImageAsset carries ${report.package_v1.image_asset_fields.join(", ")}. It omits ${report.package_v1.omitted_asset_fields.join(", ")}. ${report.package_v1.note}`));
    return panel;
  };

  const showAssetPicker = ({ replace = null, patternTarget = null } = {}) => {
    replacingImage = replace;
    patternAssetTarget = patternTarget;
    const patternTitle = patternTarget?.kind === "step"
      ? `Choose image for step ${patternTarget.index + 1}`
      : patternTarget?.kind === "summary-card"
        ? "Choose image for summary card"
      : patternTarget
        ? `Choose image for summary ${patternTarget.index + 1}`
        : null;
    openDrawer("Image", patternTitle || (replace ? "Replace image" : "Choose image"), "assets", { initialFocus: "[data-asset-search]" });
    const sourceStatus = document.createElement("section");
    sourceStatus.className = "asset-source-status";
    sourceStatus.dataset.assetSourceStatus = "";
    sourceStatus.dataset.sourceMode = assetCatalog.mode;
    sourceStatus.setAttribute("aria-label", "Asset source status");
    const sourceTopline = document.createElement("div");
    sourceTopline.className = "asset-source-status__topline";
    const sourceTitle = document.createElement("strong");
    const sourceMode = document.createElement("span");
    sourceMode.className = "asset-source-status__mode";
    const sourceDetail = document.createElement("p");
    const sourceFallback = document.createElement("small");
    sourceTitle.textContent = "Article Forge Help Center";
    sourceMode.textContent = "Local";
    sourceDetail.textContent = "These images ship with the guides.";
    sourceFallback.textContent = "You can also drop an image into your draft. It stays in this browser.";
    sourceTopline.append(sourceTitle, sourceMode);
    sourceStatus.append(sourceTopline, sourceDetail, sourceFallback);
    const sourceLine = document.createElement("p");
    sourceLine.className = "asset-source-line";
    sourceLine.textContent = `${assetCatalog.mode === "read-receipt" ? "Source catalog" : "Guide images"} · ${formatAssetCaptureDate(assetCatalog.capturedAt)}`;
    const sourceWarning = document.createElement("p");
    sourceWarning.className = "asset-source-warning";
    sourceWarning.textContent = `${sourceDetail.textContent} ${sourceFallback.textContent}`;
    const searchLabel = document.createElement("label");
    searchLabel.className = "asset-search";
    const searchText = document.createElement("span");
    searchText.textContent = assetCatalog.mode === "read-receipt"
      ? "Search current and related assets"
      : "Search guide images";
    const search = document.createElement("input");
    search.type = "search";
    search.dataset.assetSearch = "";
    search.placeholder = "Writer, toolbar…";
    searchLabel.append(searchText, search);
    const provenance = document.createElement("details");
    provenance.className = "asset-provenance";
    const provenanceSummary = document.createElement("summary");
    provenanceSummary.textContent = "Where these images come from";
    provenance.append(provenanceSummary, sourceStatus);
    const scopeFilter = document.createElement("div");
    scopeFilter.className = "asset-scope-filter";
    scopeFilter.dataset.assetScopeFilter = "";
    scopeFilter.setAttribute("role", "group");
    scopeFilter.setAttribute("aria-label", "Filter images by article relationship");
    const tagFilter = document.createElement("div");
    tagFilter.className = "asset-tag-filter";
    tagFilter.dataset.assetTagFilter = "";
    tagFilter.setAttribute("role", "group");
    tagFilter.setAttribute("aria-label", "Filter images by tag");
    const resultSummary = document.createElement("p");
    resultSummary.className = "asset-result-summary";
    resultSummary.dataset.assetResultSummary = "";
    const list = document.createElement("div");
    list.className = "asset-list";
    const orderedAssets = [...assets].sort((left, right) => {
      if (Boolean(left.articleUse) !== Boolean(right.articleUse)) return left.articleUse ? -1 : 1;
      return humanizeAssetName(left).localeCompare(humanizeAssetName(right));
    });
    const assetNameCounts = new Map();
    for (const asset of orderedAssets) {
      const name = humanizeAssetName(asset).trim().toLocaleLowerCase();
      assetNameCounts.set(name, (assetNameCounts.get(name) || 0) + 1);
    }
    const tagCounts = new Map();
    orderedAssets.forEach((asset) => (asset.tags || []).forEach((tag) => {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }));
    const orderedTags = [...tagCounts].sort((left, right) =>
      right[1] - left[1] || humanizeAssetTag(left[0]).localeCompare(humanizeAssetTag(right[0])));
    let selectedScope = "";
    let selectedTag = "";
    const renderAssets = (query = "") => {
      const queryTokens = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
      const matches = orderedAssets.filter((asset) => {
        const searchableText = [asset.title, asset.filename, asset.alt, ...(asset.tags || [])]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        const matchesQuery = queryTokens.every((token) =>
          searchableText.includes(token) ||
          (token.length > 3 && token.endsWith("s") && searchableText.includes(token.slice(0, -1))));
        return (!selectedScope || asset.bridgeRole === selectedScope) &&
          (!selectedTag || (asset.tags || []).includes(selectedTag)) &&
          matchesQuery;
      });
      const scopeSuffix = selectedScope === "current"
        ? " used in this article"
        : selectedScope === "related"
          ? " from the related set"
          : "";
      const tagSuffix = selectedTag ? ` tagged ${humanizeAssetTag(selectedTag)}` : "";
      const stagedCount = matches.filter((asset) => asset.localStaged).length;
      const catalogLabel = assetCatalog.mode === "read-receipt" ? "from the source catalog" : "guide images";
      resultSummary.textContent = `${matches.length} of ${assets.length} images · ${matches.length - stagedCount} ${catalogLabel} · ${stagedCount} only in this browser${scopeSuffix}${tagSuffix}`;
      const cards = matches.map((asset) => {
        const card = document.createElement("article");
        card.className = "asset-card";
        card.dataset.missingAlt = asset.alt ? "false" : "true";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "asset-card__choice";
        button.dataset.assetChoice = asset.id;
        button.dataset.missingAlt = asset.alt ? "false" : "true";
        button.setAttribute("aria-label", `${humanizeAssetName(asset)}: ${replacingImage ? "Replace image" : "Use image"}`);
        button.draggable = true;
        button.addEventListener("dragstart", (event) => {
          event.dataTransfer?.setData("text/plain", "");
          event.dataTransfer?.setData(WRITER_LOCAL_ASSET_DRAG_TYPE, asset.id);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
        });
        const image = document.createElement("img");
        setAssetImageSource(image, asset);
        image.alt = "";
        const copy = document.createElement("span");
        copy.className = "asset-card__copy";
        const topLine = document.createElement("span");
        topLine.className = "asset-card__topline";
        const strong = document.createElement("strong");
        strong.textContent = humanizeAssetName(asset);
        const type = document.createElement("span");
        type.className = "asset-format";
        type.textContent = assetFormatLabel(asset.contentType);
        topLine.append(strong, type);
        const dimensions = document.createElement("span");
        dimensions.className = "asset-card__meta";
        dimensions.textContent = `${formatAssetDimensions(asset)} · ${formatBytes(asset.bytes)}`;
        const detail = document.createElement("span");
        detail.className = asset.alt ? "asset-alt" : "asset-alt asset-alt--missing";
        detail.textContent = asset.alt ? `Alt: ${asset.alt}` : "Alt text missing · review will be blocked";
        copy.append(topLine, dimensions, detail);
        if (assetNameCounts.get(humanizeAssetName(asset).trim().toLocaleLowerCase()) > 1) {
          const identity = document.createElement("span");
          identity.className = "asset-card__meta";
          identity.dataset.assetDuplicateIdentity = asset.id;
          identity.textContent = `Asset ID: ${asset.id} · Last updated: ${Number.isFinite(Date.parse(asset.updatedAt)) ? formatAssetCaptureDate(asset.updatedAt) : "unavailable"}`;
          copy.append(identity);
        }
        if (asset.articleUse) {
          const use = document.createElement("span");
          use.className = "asset-use";
          use.textContent = asset.articleUse;
          copy.append(use);
        } else if (asset.bridgeRole === "related") {
          const use = document.createElement("span");
          use.className = "asset-use asset-use--related";
          const relatedBy = (asset.relatedBy || []).slice(0, 2).map(humanizeAssetTag).join(" + ");
          use.textContent = relatedBy ? `Related · ${relatedBy}` : "Related";
          copy.append(use);
        }
        button.append(image, copy);
        const inspect = document.createElement("button");
        inspect.type = "button";
        inspect.className = "asset-card__inspect";
        inspect.dataset.assetInspect = asset.id;
        inspect.setAttribute("aria-label", `Inspect full size: ${humanizeAssetName(asset)}`);
        inspect.textContent = "Inspect full size";
        card.append(button, inspect);
        return card;
      });
      if (!cards.length) {
        const empty = document.createElement("p");
        empty.className = "asset-empty";
        empty.textContent = queryTokens.length
          ? "No images match those words and filters. Try fewer words or check the spelling."
          : "No images match those filters.";
        list.replaceChildren(empty);
      } else {
        list.replaceChildren(...cards);
      }
    };
    const createTagButton = (tag, count) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "asset-tag";
      button.dataset.assetTag = tag;
      button.setAttribute("aria-pressed", tag === selectedTag ? "true" : "false");
      button.textContent = tag ? `${humanizeAssetTag(tag)} · ${count}` : `All · ${assets.length}`;
      button.addEventListener("click", () => {
        selectedTag = tag;
        tagFilter.querySelectorAll("[data-asset-tag]").forEach((candidate) => {
          candidate.setAttribute("aria-pressed", candidate.dataset.assetTag === selectedTag ? "true" : "false");
        });
        renderAssets(search.value);
      });
      return button;
    };
    const createScopeButton = (scope, label, count) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "asset-scope";
      button.dataset.assetScope = scope;
      button.setAttribute("aria-pressed", scope === selectedScope ? "true" : "false");
      button.textContent = `${label} · ${count}`;
      button.addEventListener("click", () => {
        selectedScope = scope;
        scopeFilter.querySelectorAll("[data-asset-scope]").forEach((candidate) => {
          candidate.setAttribute("aria-pressed", candidate.dataset.assetScope === selectedScope ? "true" : "false");
        });
        renderAssets(search.value);
      });
      return button;
    };
    if (assetCatalog.mode === "read-receipt") {
      scopeFilter.append(
        createScopeButton("", "All", assets.length),
        createScopeButton("current", "In this article", assetCatalog.currentAssetCount),
        createScopeButton("related", "Related", assetCatalog.relatedAssetCount),
      );
    }
    tagFilter.append(createTagButton("", assets.length), ...orderedTags.map(([tag, count]) => createTagButton(tag, count)));
    search.addEventListener("input", () => renderAssets(search.value));
    drawerBody.replaceChildren(
      sourceLine,
      ...(assetCatalog.mode === "read-receipt" ? [] : [sourceWarning]),
      searchLabel,
      ...(assetCatalog.mode === "read-receipt" ? [scopeFilter] : []),
      tagFilter,
      resultSummary,
      list,
      provenance,
      renderAssetHealth(),
    );
    renderAssets();
  };

  const inlinePatternText = (element) => element?.textContent?.replace(/\s+/g, " ").trim() || "";

  const readInlinePatternDraft = (block) => {
    const stored = readPatternData(block);
    const type = block?.dataset.patternType || block?.dataset.pattern || "warning";
    if (canonicalPatternType(type) === "warning") {
      return {
        message: inlinePatternText(block.querySelector('[data-pattern-inline-field="message"]')),
        data: stored,
      };
    }
    if (type === "summary-card") {
      const card = block.querySelector(".writer-pattern__summary-card");
      return {
        message: "",
        data: {
          ...stored,
          heading: inlinePatternText(block.querySelector('[data-pattern-inline-field="card-heading"]')),
          body: inlinePatternText(block.querySelector('[data-pattern-inline-field="card-body"]')),
          assetId: card?.dataset.assetId || stored.assetId || "",
        },
      };
    }
    const steps = [...block.querySelectorAll("[data-pattern-step]")].map((step) => ({
      instruction: inlinePatternText(step.querySelector('[data-pattern-inline-field="step-instruction"]')),
      assetId: step.dataset.assetId || "",
    }));
    if (type === "step-by-step") {
      return {
        message: "",
        data: {
          ...stored,
          summary: inlinePatternText(block.querySelector('[data-pattern-inline-field="expand-label"]')),
          steps: steps.length ? steps : stored.steps || [],
        },
      };
    }
    if (type === "expandable-detail") {
      const bodyField = block.querySelector('[data-pattern-inline-field="detail-body"]');
      const purposeField = block.querySelector('[data-pattern-inline-field="detail-purpose"]');
      const whatField = block.querySelector('[data-pattern-inline-field="detail-what"]');
      return {
        message: "",
        data: {
          ...stored,
          variant: stored.variant === "how-why" ? "how-why" : "basic",
          title: inlinePatternText(block.querySelector('[data-pattern-inline-field="detail-title"]')),
          summary: inlinePatternText(block.querySelector('[data-pattern-inline-field="detail-summary"]')),
          body: bodyField ? inlinePatternText(bodyField) : stored.body || "",
          purpose: purposeField ? inlinePatternText(purposeField) : stored.purpose || "",
          whatToAdd: whatField ? inlinePatternText(whatField) : stored.whatToAdd || "",
        },
      };
    }
    const summaryCards = [...block.querySelectorAll("[data-pattern-summary-card]")].map((card) => ({
      heading: inlinePatternText(card.querySelector('[data-pattern-inline-field="summary-heading"]')),
      body: inlinePatternText(card.querySelector('[data-pattern-inline-field="summary-body"]')),
      assetId: card.dataset.assetId || "",
    }));
    return {
      message: "",
      data: {
        ...stored,
        summaryCards: summaryCards.length ? summaryCards : stored.summaryCards || [],
        summary: Number(block.dataset.patternDefinitionVersion) === 6
          ? "Show detailed steps"
          : inlinePatternText(block.querySelector('[data-pattern-inline-field="expand-label"]')),
        steps: steps.length ? steps : stored.steps || [],
      },
    };
  };

  const updateInlinePattern = (block, transform = (draft) => draft, focusSelector = null) => {
    if (!block || !writerEditor || !writerMount.contains(block)) return false;
    const instanceId = block.dataset.instanceId;
    const patternType = block.dataset.patternType || block.dataset.pattern || "warning";
    const currentDraft = readInlinePatternDraft(block);
    const nextDraft = transform(currentDraft);
    const governedHowToStructure = patternType === "summary-with-steps"
      && Number(block.dataset.patternDefinitionVersion) === 6
      && Array.isArray(nextDraft.data?.summaryCards)
      && nextDraft.data.summaryCards.length === 1
      && Array.isArray(nextDraft.data?.steps)
      && nextDraft.data.steps.length >= 2
      && nextDraft.data.steps.length <= 10;
    if (!sectionBuilderMode && !governedHowToStructure &&
      patternStructureFingerprint(patternType, nextDraft.data || {}) !==
        patternStructureFingerprint(patternType, currentDraft.data || {})) {
      showToast("This section pattern is editor-owned. You can edit its text and images.");
      return false;
    }
    // An inline commit must not queue editor.focus(): the user may already be
    // typing in the next field when that deferred focus runs.
    let match = null;
    writerEditor.state.doc.descendants((node, position) => {
      if (!match && node.type.name === "patternBlock" && node.attrs.instanceId === instanceId) {
        match = { node, position };
        return false;
      }
    });
    if (!match) return false;
    const nextAttributes = {
      ...match.node.attrs,
      patternType,
      message: nextDraft.message || "",
      patternData: JSON.stringify(nextDraft.data || {}),
      ...(sectionBuilderMode
        ? { patternStructure: patternStructureFingerprint(patternType, nextDraft.data || {}) }
        : {}),
    };
    const changed = Object.keys(nextAttributes).some((key) => nextAttributes[key] !== match.node.attrs[key]);
    if (changed) {
      writerEditor.view.dispatch(writerEditor.state.tr.setNodeMarkup(match.position, undefined, nextAttributes));
    }
    window.requestAnimationFrame(() => {
      const updated = writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
      if (!updated) return;
      const focusTarget = focusSelector ? updated.querySelector(focusSelector) : null;
      focusTarget?.focus?.();
      updated.scrollIntoView?.({ block: "nearest" });
    });
    return changed;
  };

  const updateInlinePatternData = (block, transform = (data) => data, focusSelector = null) =>
    updateInlinePattern(block, (draft) => ({ ...draft, data: transform(draft.data || {}) }), focusSelector);

  const chooseAsset = (assetId) => {
    const asset = assetById(assetId);
    if (!asset) return;
    if (patternAssetTarget && currentSurface === "write" && writerEditor) {
      const target = patternAssetTarget;
      const targetBlock = writerMount.querySelector(`[data-instance-id="${CSS.escape(target.instanceId)}"]`);
      const focusSelector = `[data-pattern-inline-media="${target.kind}"][data-pattern-index="${target.index}"]`;
      updateInlinePatternData(targetBlock, (data) => {
        if (target.kind === "summary-card") return { ...data, assetId: asset.id };
        const key = target.kind === "step" ? "steps" : "summaryCards";
        const entries = [...(data[key] || [])];
        if (!entries[target.index]) return data;
        entries[target.index] = { ...entries[target.index], assetId: asset.id };
        return { ...data, [key]: entries };
      }, focusSelector);
      closeDrawer();
      updateIssues();
      showToast(asset.alt ? "Image added" : "This asset is missing canonical alt text, so review is blocked.");
      return;
    }
    if (currentSurface === "write" && writerEditor) {
      let instanceId = replacingImage?.dataset.instanceId || null;
      if (replacingImage && writerMount.contains(replacingImage)) {
        selectWriterNode(writerEditor, replacingImage, "assetBlock");
        const previous = selectedWriterNode(writerEditor)?.attrs || {};
        updateSelectedWriterNode(writerEditor, "assetBlock", {
          assetId: asset.id,
          src: asset.src,
          alt: asset.alt,
          title: asset.title,
          width: previous.width || "50",
          crop: previous.crop || "original",
          focal: previous.focal || "center",
          wrap: previous.wrap || "none",
          localStaged: Boolean(asset.localStaged),
          contentHash: asset.contentHash || null,
        });
      } else {
        instanceId = insertWriterAsset(writerEditor, asset);
      }
      closeDrawer();
      updateIssues();
      window.requestAnimationFrame(() => {
        const figure = instanceId
          ? writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`)
          : null;
        if (figure) selectImage(figure);
      });
      if (!asset.alt) showToast("This asset is missing canonical alt text, so review is blocked.");
      else showToast("Image inserted");
      return;
    }
    let figure = replacingImage;
    if (figure && canvas.contains(figure)) {
      figure.dataset.assetId = asset.id;
      hydrateAssets();
    } else {
      figure = imageFigure(asset);
      insertAfterTarget(figure);
    }
    closeDrawer();
    updateIssues();
    pushHistory();
    selectImage(figure);
    if (!asset.alt) showToast("This asset is missing canonical alt text, so review is blocked.");
  };

  const clearWriterFileDropTargets = () => {
    writerMount?.querySelectorAll(".is-file-drop-target").forEach((element) => {
      element.classList.remove("is-file-drop-target");
    });
  };

  const resolveWriterImageDropTarget = (event) => {
    const eventTarget = event.target;
    if (!(eventTarget instanceof Element)) return { mode: "insert" };
    const patternMedia = eventTarget.closest("[data-pattern-inline-media]");
    if (patternMedia) {
      const block = patternMedia.closest("[data-af-pattern]");
      if (block?.dataset.instanceId) {
        return {
          mode: "pattern",
          instanceId: block.dataset.instanceId,
          kind: patternMedia.dataset.patternInlineMedia,
          index: Number(patternMedia.dataset.patternIndex),
        };
      }
    }
    const figure = eventTarget.closest("[data-af-asset], [data-image-block]");
    if (figure && writerMount.contains(figure)) return { mode: "replace", figure };
    return { mode: "insert" };
  };

  const applyWriterAssetPlacement = (asset, target, extraNote = "") => {
    if (!writerEditor) return;
    if (target.mode === "pattern") {
      patternAssetTarget = {
        instanceId: target.instanceId,
        kind: target.kind,
        index: target.index,
      };
      replacingImage = null;
      chooseAsset(asset.id);
      return;
    }
    if (target.mode === "replace" && target.figure) {
      selectWriterNode(writerEditor, target.figure, "assetBlock");
      const previous = selectedWriterNode(writerEditor)?.attrs || {};
      updateSelectedWriterNode(writerEditor, "assetBlock", {
        assetId: asset.id,
        src: asset.src,
        alt: asset.alt,
        title: asset.title,
        width: previous.width || "50",
        crop: previous.crop || "original",
        focal: previous.focal || "center",
        wrap: previous.wrap || "none",
        localStaged: Boolean(asset.localStaged),
        contentHash: asset.contentHash || null,
      });
      showToast(`Replaced image with ${asset.filename || asset.title}.${extraNote}`);
      return previous.instanceId;
    }
    const instanceId = insertWriterAsset(writerEditor, asset);
    showToast(`Added ${asset.filename || asset.title}.${extraNote}`);
    return instanceId;
  };

  handleLocalImageDrop = async (event, editor) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo) {
      event.preventDefault();
      showToast("Production drafts never stage image bytes in browser storage.");
      return;
    }
    if (!editor || currentSurface !== "write" || localImageDropBusy) return;
    const dataTransfer = event.dataTransfer;
    const file = dataTransfer?.files?.[0];
    const snapshotAssetId = writerLocalAssetDragId(dataTransfer);
    if (!file && !snapshotAssetId) return;
    localImageDropBusy = true;
    try {
      const target = resolveWriterImageDropTarget(event);
      clearWriterFileDropTargets();

      if (snapshotAssetId && !file) {
        const asset = assetById(snapshotAssetId);
        if (!asset) {
          showToast("That snapshot asset is not available for local placement.");
          return;
        }
        const pos = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (target.mode === "insert" && pos) editor.chain().focus().setTextSelection(pos.pos).run();
        applyWriterAssetPlacement(asset, target);
        return;
      }

      const inspection = inspectWriterLocalImageFile(file);
      if (!inspection.ok) {
        showToast(inspection.reason);
        return;
      }

      const bytes = await file.arrayBuffer();
      const contentHash = await writerLocalImageContentHash(bytes);
      await putWriterLocalImageBytes({
        contentHash,
        filename: inspection.filename,
        contentType: inspection.contentType,
        byteLength: inspection.byteLength,
        bytes,
      });
      const objectUrl = objectUrlForLocalImageBytes(contentHash, bytes, inspection.contentType);
      const asset = writerLocalImageAssetFromStage({
        contentHash,
        filename: inspection.filename,
        contentType: inspection.contentType,
        byteLength: inspection.byteLength,
        mediaKind: inspection.mediaKind,
        objectUrl,
      });
      rememberLocalAsset(asset);
      const extraNote = " It stays in this browser, so add alt text before review"
        + (inspection.gifOverThreshold ? ". Large GIFs are not uploaded." : "");
      const pos = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
      if (target.mode === "insert" && pos) editor.chain().focus().setTextSelection(pos.pos).run();
      const instanceId = applyWriterAssetPlacement(asset, target, extraNote);
      // Bind the action to this placement, not whichever image is selected later.
      showToast(`${target.mode === "replace" ? "Replaced image with" : "Added"} ${asset.filename}.${extraNote}`, {
        label: "Add alt text",
        run: () => {
          const figure = instanceId && writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
          if (figure) showLocalImageAltEditor(figure);
        },
      });
    } catch {
      showToast("The image could not be kept in this browser, so it was not placed.");
    } finally {
      localImageDropBusy = false;
    }
  };

  const showLocalImageAltEditor = (figure) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo || !writerMount.contains(figure)
      || !writerEditor) return;
    const instanceId = figure.dataset.instanceId;
    if (!instanceId) return;
    const placement = () => {
      let match = null;
      writerEditor.state.doc.descendants((node, position) => {
        if (node.type.name === "assetBlock" && node.attrs.instanceId === instanceId
          && node.attrs.localStaged === true) match = { node, position };
      });
      return match;
    };
    const selected = placement()?.node;
    if (!selected) return;
    openDrawer("Image", "Alt text", "image-alt", { initialFocus: "[data-local-image-alt]" });
    const note = macroElement("p", "Describe what this image communicates. This alt text belongs to this browser-local placement.");
    note.className = "drawer-note";
    const form = document.createElement("div");
    form.className = "focused-form";
    const label = macroElement("label", "Alt text");
    const input = document.createElement("textarea");
    input.dataset.localImageAlt = "";
    input.value = selected.attrs.alt || "";
    label.append(input);
    form.append(label);
    const actions = document.createElement("div");
    actions.className = "drawer-actions";
    const cancel = macroElement("button", "Cancel");
    cancel.type = "button";
    cancel.className = "quiet-button";
    cancel.dataset.drawerCancel = "";
    const save = macroElement("button", "Save alt text");
    save.type = "button";
    save.className = "review-button";
    save.addEventListener("click", () => {
      const current = placement();
      if (!current) return;
      writerEditor.view.dispatch(writerEditor.state.tr.setNodeMarkup(
        current.position, undefined, { ...current.node.attrs, alt: input.value },
      ));
      closeDrawer();
      writerEditor.view.focus();
      updateIssues();
      showToast(input.value.trim() ? "Alt text saved in this browser" : "Alt text is missing, so review remains blocked.");
    });
    actions.append(cancel, save);
    drawerBody.replaceChildren(note, form, actions);
    input.focus();
  };

  const showImageLayoutEditor = (figure) => {
    if (!figure || (!canvas.contains(figure) && !writerMount.contains(figure))) return;
    openDrawer("Image", "Image layout", "image-layout");
    let placement = currentImagePlacement(figure);
    let width = Number(figure.dataset.imageWidth || 50);

    const note = document.createElement("p");
    note.className = "drawer-note";
    note.textContent = "Choose where the image sits. Left and right placements wrap nearby text and stack automatically on narrow screens.";

    const placementGroup = document.createElement("section");
    placementGroup.className = "image-layout-section";
    const placementHeading = document.createElement("h3");
    placementHeading.textContent = "Placement";
    const placementOptions = document.createElement("div");
    placementOptions.className = "image-layout-options";
    placementOptions.setAttribute("role", "group");
    placementOptions.setAttribute("aria-label", "Image placement");

    const placementDefinitions = [
      ["standard", "Inline", "Keeps the image in the article flow"],
      ["wide", "Full width", "Uses the full article column"],
      ["wrap-left", "Image left", "Text wraps on the right"],
      ["wrap-right", "Image right", "Text wraps on the left"],
    ];

    placementDefinitions.forEach(([value, label, description]) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "image-layout-option";
      option.dataset.imagePlacementChoice = value;
      const diagram = document.createElement("span");
      diagram.className = `image-layout-option__diagram image-layout-option__diagram--${value}`;
      diagram.setAttribute("aria-hidden", "true");
      const media = document.createElement("span");
      media.className = "image-layout-option__media";
      const copy = document.createElement("span");
      copy.className = "image-layout-option__copy";
      copy.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
      diagram.append(media, copy);
      const text = document.createElement("span");
      text.className = "image-layout-option__text";
      const strong = document.createElement("strong");
      strong.textContent = label;
      const small = document.createElement("small");
      small.textContent = description;
      text.append(strong, small);
      option.append(diagram, text);
      placementOptions.append(option);
    });
    placementGroup.append(placementHeading, placementOptions);

    const sizeGroup = document.createElement("section");
    sizeGroup.className = "image-layout-section";
    const sizeHeading = document.createElement("h3");
    sizeHeading.textContent = "Width";
    const sizeOptions = document.createElement("div");
    sizeOptions.className = "image-size-options";
    sizeOptions.setAttribute("role", "group");
    sizeOptions.setAttribute("aria-label", "Image width");
    [[25, "Small"], [50, "Medium"], [75, "Large"], [100, "Full"]].forEach(([value, label]) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "image-size-option";
      option.dataset.imageSizeChoice = String(value);
      option.textContent = label;
      option.title = `${value}% of the article width`;
      sizeOptions.append(option);
    });
    const sizeHelp = document.createElement("p");
    sizeHelp.className = "field-help";
    sizeHelp.textContent = "Wrapped images use Small or Medium so nearby text remains readable.";
    sizeGroup.append(sizeHeading, sizeOptions, sizeHelp);

    const actions = document.createElement("div");
    actions.className = "drawer-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "quiet-button";
    cancel.dataset.drawerCancel = "";
    cancel.textContent = "Cancel";
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "review-button";
    apply.textContent = "Apply layout";
    actions.append(cancel, apply);
    drawerBody.replaceChildren(note, placementGroup, sizeGroup, actions);

    const refresh = () => {
      placementOptions.querySelectorAll("[data-image-placement-choice]").forEach((option) => {
        const active = option.dataset.imagePlacementChoice === placement;
        option.classList.toggle("is-selected", active);
        option.setAttribute("aria-pressed", String(active));
      });
      sizeOptions.querySelectorAll("[data-image-size-choice]").forEach((option) => {
        const value = Number(option.dataset.imageSizeChoice);
        const unavailable = (placement === "wide" && value !== 100)
          || ((placement === "wrap-left" || placement === "wrap-right") && value > 50);
        option.disabled = unavailable;
        option.classList.toggle("is-selected", value === width);
        option.setAttribute("aria-pressed", String(value === width));
      });
    };

    placementOptions.addEventListener("click", (event) => {
      const requested = event.target.closest("[data-image-placement-choice]")?.dataset.imagePlacementChoice;
      if (!requested) return;
      placement = requested;
      if (placement === "wide") width = 100;
      else if (placement === "wrap-left" || placement === "wrap-right") width = Math.min(width, 50);
      else if (width === 100) width = 75;
      refresh();
    });

    sizeOptions.addEventListener("click", (event) => {
      const requested = Number(event.target.closest("[data-image-size-choice]")?.dataset.imageSizeChoice);
      if (!requested) return;
      width = requested;
      if (width === 100) placement = "wide";
      else if (placement === "wide") placement = "standard";
      refresh();
    });

    apply.addEventListener("click", () => applyImageLayout(figure, placement, width));
    refresh();
  };

  const showImageAdjuster = (figure) => {
    if (!figure || (!canvas.contains(figure) && !writerMount.contains(figure))) return;
    openDrawer("Image presentation", "Crop and focus", "image-adjuster");
    const note = document.createElement("p");
    note.className = "drawer-note";
    note.textContent = "These choices affect presentation only. The original built-in asset and its canonical alt text stay unchanged.";
    const preview = document.createElement("figure");
    preview.className = "image-adjust-preview";
    preview.dataset.crop = figure.dataset.crop || "original";
    preview.dataset.focal = figure.dataset.focal || "center";
    const previewImage = figure.querySelector("img")?.cloneNode(true);
    if (previewImage) preview.append(previewImage);
    const form = document.createElement("div");
    form.className = "focused-form image-adjust-form";
    const cropLabel = document.createElement("label");
    cropLabel.textContent = "Crop";
    const crop = document.createElement("select");
    crop.dataset.imageCrop = "";
    [
      ["original", "Original ratio"],
      ["wide", "16:9"],
      ["landscape", "4:3"],
      ["square", "Square"],
    ].forEach(([value, label]) => crop.add(new Option(label, value)));
    crop.value = figure.dataset.crop || "original";
    cropLabel.append(crop);
    const focalLabel = document.createElement("label");
    focalLabel.textContent = "Focal point";
    const focal = document.createElement("select");
    focal.dataset.imageFocal = "";
    ["center", "top", "bottom", "left", "right"].forEach((value) => focal.add(new Option(value[0].toUpperCase() + value.slice(1), value)));
    focal.value = figure.dataset.focal || "center";
    focalLabel.append(focal);
    const guidance = document.createElement("p");
    guidance.className = "field-help";
    guidance.textContent = "Use the focal point to keep the important UI visible when a crop is applied.";
    const actions = document.createElement("div");
    actions.className = "drawer-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "quiet-button";
    cancel.dataset.drawerCancel = "";
    cancel.textContent = "Cancel";
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "review-button";
    apply.textContent = "Apply presentation";
    actions.append(cancel, apply);
    form.append(cropLabel, focalLabel, guidance, actions);
    drawerBody.replaceChildren(note, preview, form);
    const updatePreview = () => {
      preview.dataset.crop = crop.value;
      preview.dataset.focal = focal.value;
    };
    crop.addEventListener("change", updatePreview);
    focal.addEventListener("change", updatePreview);
    apply.addEventListener("click", () => {
      if (writerMount.contains(figure)) {
        const instanceId = figure.dataset.instanceId;
        selectWriterNode(writerEditor, figure, "assetBlock");
        updateSelectedWriterNode(writerEditor, "assetBlock", { crop: crop.value, focal: focal.value });
        closeDrawer();
        window.requestAnimationFrame(() => {
          const updated = writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
          if (updated) selectImage(updated);
        });
        showToast("Applied the crop and focal point to the typed asset.");
        return;
      }
      figure.dataset.crop = crop.value;
      figure.dataset.focal = focal.value;
      closeDrawer();
      pushHistory();
      selectImage(figure);
      showToast("Applied the crop and focal point locally.");
    });
  };

  const readPatternData = (block) => {
    try {
      return JSON.parse(block?.dataset.patternData || "{}");
    } catch {
      return {};
    }
  };

  const patternElement = ({ message = "", type = "warning", patternData = {}, instanceId = "" } = {}) => {
    const block = document.createElement("div");
    block.className = `pattern-block pattern-block--${canonicalPatternType(type)}${type === "expandable-answer" ? " pattern-block--faq-group" : ""}`;
    block.dataset.pattern = type;
    block.dataset.patternType = type;
    block.dataset.instanceId = instanceId;
    block.dataset.message = message;
    block.dataset.patternData = JSON.stringify(patternData || {});
    block.tabIndex = 0;
    const content = document.createElement("div");
    content.className = "pattern-block__content";
    if (type === "summary-with-steps") {
      const summaryCards = Array.isArray(patternData.summaryCards) && patternData.summaryCards.length
        ? patternData.summaryCards.slice(0, 2)
        : [{ heading: "Summary", body: "Add summary text." }];
      const summaryStack = document.createElement("div");
      summaryStack.className = "pattern-block__summary-stack";
      summaryCards.forEach((card) => {
        const layout = document.createElement("div");
        layout.className = "pattern-block__summary-card";
        const copy = document.createElement("div");
        const title = document.createElement("h4");
        title.textContent = card.heading || "Summary";
        const body = document.createElement("p");
        body.textContent = card.body || "Add summary text.";
        copy.append(title, body);
        const asset = assetById(card.assetId);
        if (asset) {
          const figure = document.createElement("figure");
          figure.className = "pattern-block__media";
          const image = document.createElement("img");
          image.src = asset.src;
          image.alt = asset.alt;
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
      summary.textContent = patternData.summary || "Show step-by-step instructions";
      const list = document.createElement("ol");
      list.className = "pattern-block__steps";
      const steps = Array.isArray(patternData.steps) && patternData.steps.length
        ? patternData.steps
        : [{ instruction: "Add an instruction." }];
      steps.forEach((step) => {
        const item = document.createElement("li");
        const copy = document.createElement("span");
        copy.textContent = step.instruction || "Add an instruction.";
        item.append(copy);
        const asset = assetById(step.assetId);
        if (asset) {
          const image = document.createElement("img");
          image.className = "pattern-block__step-media";
          image.src = asset.src;
          image.alt = asset.alt;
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
    } else if (type === "step-by-step") {
      const details = document.createElement("details");
      details.className = "pattern-block__details";
      const summary = document.createElement("summary");
      summary.textContent = patternData.summary || "Show step-by-step instructions";
      const list = document.createElement("ol");
      list.className = "pattern-block__steps";
      const steps = Array.isArray(patternData.steps) && patternData.steps.length
        ? patternData.steps
        : [{ instruction: "Add an instruction." }];
      steps.forEach((step) => {
        const item = document.createElement("li");
        const copy = document.createElement("span");
        copy.textContent = step.instruction || "Add an instruction.";
        item.append(copy);
        const asset = assetById(step.assetId);
        if (asset) {
          const image = document.createElement("img");
          image.className = "pattern-block__step-media";
          image.src = asset.src;
          image.alt = asset.alt;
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
    } else if (type === "summary-card") {
      const layout = document.createElement("div");
      layout.className = "pattern-block__summary-card";
      const copy = document.createElement("div");
      const title = document.createElement("h4");
      title.textContent = patternData.heading || "Summary";
      const body = document.createElement("p");
      body.textContent = patternData.body || "Add summary text.";
      copy.append(title, body);
      const asset = assetById(patternData.assetId);
      if (asset) {
        const figure = document.createElement("figure");
        figure.className = "pattern-block__media";
        const image = document.createElement("img");
        image.src = asset.src;
        image.alt = asset.alt;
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
      summary.textContent = patternData.title || "Expandable detail";
      const intro = document.createElement("p");
      intro.textContent = patternData.summary || "Open for more detail.";
      details.append(summary, intro);
      if (patternData.variant === "how-why") {
        [["Purpose", patternData.purpose], ["What to add", patternData.whatToAdd]].forEach(([heading, copy]) => {
          const title = document.createElement("h5");
          title.textContent = heading;
          const paragraph = document.createElement("p");
          paragraph.textContent = copy || "Add content.";
          details.append(title, paragraph);
        });
      } else {
        const body = document.createElement("p");
        body.textContent = patternData.body || "Add the detail.";
        details.append(body);
      }
      content.append(details);
    } else if (type === "expandable-answer") {
      const definition = patternDefinition(type);
      const collapsed = document.createElement("p");
      collapsed.className = "macro-library-card__preview";
      collapsed.textContent = patternData.collapsedAnswer || "Add the concise collapsed answer.";
      const details = document.createElement("details");
      details.className = "pattern-block__details";
      const summary = document.createElement("summary");
      summary.textContent = definition?.structure?.behavior?.expandButtonCopy || "Click to expand";
      const layout = document.createElement("div");
      layout.className = "pattern-block__summary-card";
      const copy = document.createElement("div");
      [patternData.expandedLead, patternData.expandedSupport].forEach((value, index) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = value || `Add expanded point ${index + 1}.`;
        copy.append(paragraph);
      });
      const asset = assetById(patternData.supportingImage);
      if (asset) {
        const figure = document.createElement("figure");
        figure.className = "pattern-block__media";
        const image = document.createElement("img");
        image.src = asset.src;
        image.alt = asset.alt;
        figure.append(image);
        layout.append(copy, figure);
      } else {
        const placeholder = document.createElement("div");
        placeholder.className = "pattern-block__media-placeholder";
        placeholder.textContent = patternData.supportingImage || "Supporting image required";
        layout.append(copy, placeholder);
      }
      details.append(summary, layout);
      details.addEventListener("toggle", () => {
        summary.textContent = details.open
          ? definition?.structure?.behavior?.collapseButtonCopy || "Click to collapse"
          : definition?.structure?.behavior?.expandButtonCopy || "Click to expand";
      });
      content.append(collapsed, details);
    } else {
      const title = document.createElement("h4");
      title.textContent = patternLabel(type);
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
    if (["warning", "summary-card", "summary-with-steps", "step-by-step", "expandable-detail"].includes(canonicalPatternType(type))) block.append(content);
    else block.append(content, edit);
    return block;
  };

  const patternActions = (block, { insertionOrigin = null } = {}) => {
    const actions = document.createElement("div");
    actions.className = "drawer-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "quiet-button";
    if (block) {
      cancel.dataset.drawerCancel = "";
      cancel.textContent = "Cancel";
    } else {
      cancel.dataset.patternBack = "";
      cancel.textContent = "Back";
    }
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "review-button";
    apply.dataset.applyPattern = "";
    apply.textContent = block ? "Update section pattern" : `Insert ${patternLabel(activePatternType)}`;
    actions.append(cancel, apply);
    return actions;
  };

  const createWriterSectionExample = (definition, { idPrefix }) => {
    const preview = document.createElement("div");
    preview.id = idPrefix + "-" + definition.type;
    preview.textContent = sectionExamples[definition.type] || definition.description || definition.label;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.setAttribute("aria-controls", preview.id);
    toggle.setAttribute("aria-expanded", "false");
    toggle.onclick = () => toggle.setAttribute("aria-expanded", String(toggle.getAttribute("aria-expanded") !== "true"));
    const host = document.createElement("div");
    host.className = "writer-section-example__host";
    host.dataset.writerSectionExample = definition.type;
    host.hidden = true;
    preview.classList.add("macro-library-card__preview", "writer-section-example__preview");
    toggle.classList.add("quiet-button", "writer-section-example__toggle");
    toggle.dataset.writerSectionExampleToggle = definition.type;
    toggle.textContent = "See an example";
    toggle.setAttribute("aria-label", `See an example: ${definition.label}`);
    toggle.addEventListener("click", () => {
      const expanded = toggle.getAttribute("aria-expanded") === "true";
      toggle.textContent = expanded ? "Hide example" : "See an example";
      toggle.setAttribute("aria-label", `${toggle.textContent}: ${definition.label}`);
      host.hidden = !expanded;
      if (expanded) host.replaceChildren(preview);
      else preview.remove();
    });
    return { host, toggle };
  };

  const showPatternGallery = () => {
    editingPattern = null;
    activePatternType = null;
    openDrawer("Section", "Section pattern", "patterns");
    const guidance = document.createElement("p");
    guidance.className = "drawer-note";
    guidance.dataset.structureEntryPointGuidance = "";
    guidance.textContent = "Choose a purpose-named structure. Each insert becomes one local copy; existing copies never update automatically.";
    const list = document.createElement("div");
    list.className = "pattern-list";
    WRITER_SECTION_GALLERY_DEFINITIONS.forEach((definition) => {
      const galleryLabel = definition.galleryLabel || definition.label;
      const card = document.createElement("article");
      card.className = "pattern-card";
      card.dataset.patternExampleCard = definition.type;
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "pattern-card__choice";
      choice.dataset.patternChoice = definition.type;
      choice.disabled = Boolean(definition.disabled);
      const choiceText = document.createElement("span");
      choiceText.className = "sr-only";
      choiceText.textContent = galleryLabel;
      choice.append(choiceText);
      const media = document.createElement("span");
      media.className = "pattern-card__media";
      const preview = document.createElement("span");
      preview.className = `pattern-card__preview pattern-card__preview--${definition.type}`;
      preview.textContent = definition.preview;
      preview.setAttribute("aria-hidden", "true");
      const copy = document.createElement("span");
      copy.className = "pattern-card__copy";
      const title = document.createElement("strong");
      title.textContent = galleryLabel;
      if (definition.status) {
        const status = document.createElement("small");
        status.textContent = definition.status;
        title.append(status);
      }
      const description = document.createElement("span");
      description.textContent = definition.description;
      copy.append(title, description);
      const example = createWriterSectionExample(definition, { idPrefix: "writer-gallery-example" });
      media.append(preview, example.toggle);
      card.append(choice, media, copy, example.host);
      list.append(card);
    });
    drawerBody.replaceChildren(guidance, list);
  };

  const macroElement = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };

  const macroInput = ({ key, label, type, value = "", path = key }) => {
    const wrapper = macroElement("div", undefined, "macro-field");
    const id = `macro-field-${path.replace(/[^a-z0-9]+/giu, "-")}`;
    const errorId = `${id}-error`;
    const labelElement = macroElement("label", label);
    labelElement.htmlFor = id;
    const input = type === "textarea" ? document.createElement("textarea") : document.createElement("input");
    if (type === "textarea") input.rows = 3;
    input.id = id;
    input.value = value;
    input.dataset.macroField = key;
    input.dataset.macroFieldPath = path;
    input.setAttribute("aria-describedby", errorId);
    const error = macroElement("p", "", "field-error");
    error.id = errorId;
    error.dataset.macroErrorFor = path;
    error.dataset.fieldError = "";
    error.hidden = true;
    wrapper.append(labelElement, input, error);
    return wrapper;
  };

  const faqEntryRow = (entry = {}, index = 0) => {
    const row = macroElement("fieldset", undefined, "faq-entry");
    row.dataset.faqEntry = "";
    const legend = macroElement("legend", `Question and answer ${index + 1}`);
    legend.dataset.faqLegend = "";
    const question = macroInput({
      key: "question",
      label: `Question ${index + 1} · required`,
      type: "text",
      value: entry.question || "",
      path: `entries.${index}.question`,
    });
    const answer = macroInput({
      key: "answer",
      label: `Answer ${index + 1} · required`,
      type: "textarea",
      value: entry.answer || "",
      path: `entries.${index}.answer`,
    });
    const remove = macroElement("button", "Remove entry", "quiet-button faq-entry__remove");
    remove.type = "button";
    remove.dataset.removeFaqEntry = "";
    remove.setAttribute("aria-label", `Remove question and answer ${index + 1}`);
    row.append(legend, question, answer, remove);
    return row;
  };

  const renumberFaqEntries = () => {
    const rows = [...drawerBody.querySelectorAll("[data-faq-entry]")];
    rows.forEach((row, index) => {
      row.querySelector("[data-faq-legend]").textContent = `Question and answer ${index + 1}`;
      row.querySelectorAll("[data-macro-field]").forEach((input) => {
        const item = input.dataset.macroField;
        const path = `entries.${index}.${item}`;
        const id = `macro-field-${path.replace(/[^a-z0-9]+/giu, "-")}`;
        const error = row.querySelector(`[data-macro-error-for$=".${item}"]`);
        input.dataset.macroFieldPath = path;
        input.id = id;
        input.setAttribute("aria-describedby", `${id}-error`);
        input.previousElementSibling.textContent = `${item === "question" ? "Question" : "Answer"} ${index + 1} · required`;
        input.previousElementSibling.htmlFor = id;
        error.dataset.macroErrorFor = path;
        error.id = `${id}-error`;
      });
      const remove = row.querySelector("[data-remove-faq-entry]");
      remove.disabled = rows.length === 1;
      remove.setAttribute("aria-label", `Remove question and answer ${index + 1}`);
    });
  };

  const clearMacroFormErrors = (form) => {
    form.querySelectorAll("[data-field-error]").forEach((error) => {
      error.hidden = true;
      error.textContent = "";
    });
    form.querySelectorAll("[data-macro-field]").forEach((input) => input.removeAttribute("aria-invalid"));
    const status = form.querySelector("[data-macro-form-status]");
    status.textContent = "";
  };

  const showMacroPatternEditor = (block, type, stagedValues = null, insertionOrigin = null) => {
    const insertedVersion = Number(block?.dataset.patternDefinitionVersion);
    const definition = (insertedVersion && macroDefinitionAtVersion(type, insertedVersion)) || patternDefinition(type);
    const data = !block && stagedValues ? stagedValues : readPatternData(block);
    openDrawer("Section pattern", block ? `Edit ${definition.label}` : `Insert ${definition.label}`, "macro-pattern-editor");
    const form = macroElement("form", undefined, "focused-form macro-pattern-form");
    form.dataset.macroPatternForm = type;
    if (insertionOrigin) form.dataset.patternInsertionOrigin = insertionOrigin;
    form.noValidate = true;
    const provenance = macroElement(
      "p",
      `${definition.definition.id} · v${definition.definition.version} · copy-on-insert · ${definition.status}. Structure and styling stay locked.`,
      "drawer-note",
    );
    const status = macroElement("p", "", "macro-pattern-form__status");
    status.dataset.macroFormStatus = "";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const example = createWriterSectionExample(definition, { idPrefix: "writer-macro-example" });
    const exampleDisclosure = macroElement("section", undefined, "writer-section-example-disclosure");
    exampleDisclosure.dataset.writerMacroExample = type;
    exampleDisclosure.append(example.toggle, example.host);
    form.append(provenance, status, exampleDisclosure);
    if (type === "faq-group") {
      const list = macroElement("div", undefined, "faq-entry-list");
      list.dataset.faqEntryList = "";
      const entries = Array.isArray(data.entries) && data.entries.length
        ? data.entries
        : [{ question: "", answer: "" }];
      entries.forEach((entry, index) => list.append(faqEntryRow(entry, index)));
      const add = macroElement("button", "+ Add question and answer", "quiet-button");
      add.type = "button";
      add.dataset.addFaqEntry = "";
      form.append(list, add);
    } else {
      definition.fields.forEach((field) => {
        form.append(macroInput({
          key: field.key,
          label: `${field.label}${field.required ? " · required" : " · optional"}`,
          type: field.type === "textarea" ? "textarea" : "text",
          value: data[field.key] || "",
        }));
      });
    }
    form.append(patternActions(block, { insertionOrigin }));
    drawerBody.replaceChildren(form);
    form.addEventListener("submit", (event) => { event.preventDefault(); applyPattern(); });
    form.addEventListener("input", (event) => {
      const input = event.target.closest("[data-macro-field]");
      if (!input) return;
      input.removeAttribute("aria-invalid");
      const error = form.querySelector(`[data-macro-error-for="${CSS.escape(input.dataset.macroFieldPath)}"]`);
      if (error) { error.hidden = true; error.textContent = ""; }
      status.textContent = "";
    });
    renumberFaqEntries();
    form.querySelector("[data-macro-field]")?.focus();
  };

  const explicitlyUpdatePattern = (instanceId) => {
    const block = writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
    if (!block) {
      showToast("That section pattern instance is no longer in this draft.");
      return false;
    }
    const patternType = block.dataset.patternType || block.dataset.pattern;
    const plan = planExplicitPatternUpdate({
      patternType,
      definitionVersion: block.dataset.patternDefinitionVersion,
      patternData: readPatternData(block),
    });
    if (!plan.ok) {
      const detail = plan.conflicts?.map(({ message }) => message).join(" ") || plan.error || "Resolve the update conflict first.";
      showToast(detail);
      return false;
    }
    if (!selectWriterNode(writerEditor, block, "patternBlock")) {
      showToast("Could not select that section pattern instance.");
      return false;
    }
    let provenance = {};
    try { provenance = JSON.parse(block.dataset.patternProvenance || "{}"); } catch { provenance = {}; }
    const updateRecord = {
      fromVersion: Number(block.dataset.patternDefinitionVersion) || block.dataset.patternDefinitionVersion,
      toVersion: plan.definition.definition.version,
      at: `browser-local://explicit-pattern-update/${instanceId}/v${plan.definition.definition.version}`,
    };
    const updated = updateSelectedWriterNode(writerEditor, "patternBlock", {
      patternData: JSON.stringify(plan.values),
      definitionId: plan.definition.definition.id,
      definitionVersion: plan.definition.definition.version,
      patternStructure: macroStructureFingerprint(patternType, plan.definition.definition.version),
      lockedPaths: JSON.stringify(plan.definition.lockedPaths),
      editablePaths: JSON.stringify(plan.definition.editablePaths),
      provenance: JSON.stringify({
        ...provenance,
        mode: provenance.mode || "copy-on-insert",
        propagation: "none",
        explicitLocalUpdates: [...(provenance.explicitLocalUpdates || []), updateRecord],
      }),
    });
    if (!updated) return false;
    updateIssues();
    scheduleAutoSave();
    window.requestAnimationFrame(() => {
      if (drawerMode === "issues") renderArticleHealth(flushIssues());
    });
    showToast(`${patternLabel(patternType)} updated locally to v${plan.definition.definition.version}.`);
    return true;
  };

  const insertPatternSection = (type) => {
    if (currentSurface !== "write" || !writerEditor) return;
    const definition = patternInsertDefinition(type);
    if (!definition) return;
    const instanceId = insertWriterPattern(
      writerEditor,
      definition.message,
      type,
      definition.data,
      patternDefinition(type)?.definition,
    );
    closeDrawer();
    window.requestAnimationFrame(() => {
      const block = writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`);
      block?.scrollIntoView?.({ block: "nearest" });
      block?.querySelector(definition.focus)?.focus();
    });
    showToast(`${patternLabel(type)} added`);
  };

  const showCalloutEditor = (block, type) => {
    const labelText = patternLabel(type);
    openDrawer("Section pattern", block ? `Edit ${labelText}` : `Add ${labelText}`, "pattern-editor");
    const form = document.createElement("div");
    form.className = "focused-form";
    const label = document.createElement("label");
    label.textContent = `${labelText} message`;
    const textarea = document.createElement("textarea");
    textarea.rows = 5;
    textarea.dataset.patternInput = "";
    textarea.value = block?.dataset.message
      || block?.querySelector("[data-pattern-message]")?.textContent
      || "Reset clears the current draft. Copy any text you need first.";
    label.append(textarea);
    const preview = document.createElement("div");
    preview.className = `focused-preview focused-preview--${type}`;
    const previewTitle = document.createElement("strong");
    previewTitle.textContent = labelText;
    const previewText = document.createElement("p");
    previewText.dataset.patternPreview = "";
    previewText.textContent = textarea.value;
    preview.append(previewTitle, previewText);
    form.append(label, preview, patternActions(block));
    drawerBody.replaceChildren(form);
    textarea.addEventListener("input", () => {
      previewText.textContent = textarea.value || `Add the ${labelText} message.`;
    });
    textarea.focus();
  };

  const stepRow = (instruction = "", assetId = "") => {
    const row = document.createElement("div");
    row.className = "pattern-step-row";
    row.dataset.patternStepRow = "";
    const number = document.createElement("span");
    number.className = "pattern-step-row__number";
    number.dataset.patternStepNumber = "";
    const label = document.createElement("label");
    label.textContent = "Instruction";
    const textarea = document.createElement("textarea");
    textarea.rows = 2;
    textarea.dataset.patternStepInput = "";
    textarea.value = instruction;
    label.append(textarea);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "pattern-step-row__remove";
    remove.dataset.removePatternStep = "";
    remove.setAttribute("aria-label", "Remove step");
    remove.textContent = "Remove";
    const assetInput = document.createElement("input");
    assetInput.type = "hidden";
    assetInput.dataset.patternStepAsset = "";
    assetInput.value = assetId;
    const media = document.createElement("button");
    media.type = "button";
    media.className = "pattern-step-row__media";
    media.dataset.patternStepMedia = "";
    row.append(number, label, remove, assetInput, media);
    return row;
  };

  const refreshStepEditor = () => {
    const rows = [...drawerBody.querySelectorAll("[data-pattern-step-row]")];
    rows.forEach((row, index) => {
      row.querySelector("[data-pattern-step-number]").textContent = String(index + 1);
      row.querySelector("[data-remove-pattern-step]").disabled = rows.length === 1;
      const asset = assetById(row.querySelector("[data-pattern-step-asset]")?.value);
      const media = row.querySelector("[data-pattern-step-media]");
      media.replaceChildren();
      if (asset) {
        const image = document.createElement("img");
        image.src = asset.src;
        image.alt = "";
        const label = document.createElement("span");
        label.textContent = "Change image";
        media.append(image, label);
      } else {
        media.textContent = "Choose image";
      }
    });
    const summary = drawerBody.querySelector("[data-pattern-steps-summary-preview]");
    const summaryInput = drawerBody.querySelector("[data-pattern-step-summary]");
    if (summary) summary.textContent = summaryInput?.value.trim() || "Show step-by-step instructions";
    const preview = drawerBody.querySelector("[data-pattern-steps-preview]");
    if (!preview) return;
    preview.replaceChildren();
    rows.forEach((row) => {
      const item = document.createElement("li");
      const copy = document.createElement("span");
      copy.textContent = row.querySelector("[data-pattern-step-input]").value.trim() || "Add an instruction.";
      const asset = assetById(row.querySelector("[data-pattern-step-asset]")?.value);
      item.append(copy);
      if (asset) {
        const image = document.createElement("img");
        image.src = asset.src;
        image.alt = asset.alt;
        item.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "pattern-step-preview__placeholder";
        placeholder.textContent = "Image";
        item.append(placeholder);
      }
      preview.append(item);
    });
  };

  const showStepPatternEditor = (block) => {
    const data = readPatternData(block);
    const steps = Array.isArray(data.steps) && data.steps.length
      ? data.steps
      : [
          { instruction: "Open the relevant section in the left sidebar." },
          { instruction: "Choose the setting you want to update." },
          { instruction: "Review the change, then click Save." },
        ];
    openDrawer("Section pattern", block ? "Edit Expandable steps" : "Add Expandable steps", "step-pattern-editor");
    const form = document.createElement("div");
    form.className = "focused-form";
    const summaryLabel = document.createElement("label");
    summaryLabel.textContent = "Expand link";
    const summaryInput = document.createElement("input");
    summaryInput.dataset.patternStepSummary = "";
    summaryInput.value = data.summary || "Show step-by-step instructions";
    summaryLabel.append(summaryInput);
    const list = document.createElement("div");
    list.className = "pattern-step-editor";
    list.dataset.patternStepList = "";
    steps.forEach((step) => list.append(stepRow(step.instruction || "", step.assetId || "")));
    const add = document.createElement("button");
    add.type = "button";
    add.className = "quiet-button pattern-step-add";
    add.dataset.addPatternStep = "";
    add.textContent = "+ Add step";
    const mediaPicker = document.createElement("div");
    mediaPicker.className = "pattern-media-picker";
    mediaPicker.dataset.patternStepMediaPicker = "";
    mediaPicker.hidden = true;
    assets.filter((asset) => asset.alt?.trim()).forEach((asset) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "pattern-media-choice";
      choice.dataset.patternStepAssetChoice = asset.id;
      const image = document.createElement("img");
      image.src = asset.src;
      image.alt = "";
      const label = document.createElement("span");
      label.textContent = asset.title;
      choice.append(image, label);
      mediaPicker.append(choice);
    });
    const preview = document.createElement("div");
    preview.className = "focused-preview focused-preview--steps";
    const previewDetails = document.createElement("details");
    previewDetails.open = true;
    const previewSummary = document.createElement("summary");
    previewSummary.dataset.patternStepsSummaryPreview = "";
    const previewList = document.createElement("ol");
    previewList.dataset.patternStepsPreview = "";
    previewDetails.append(previewSummary, previewList);
    preview.append(previewDetails);
    form.append(summaryLabel, list, add, mediaPicker, preview, patternActions(block));
    drawerBody.replaceChildren(form);
    form.addEventListener("input", refreshStepEditor);
    let selectedStepRow = null;
    form.addEventListener("click", (event) => {
      const media = event.target.closest("[data-pattern-step-media]");
      if (media) {
        selectedStepRow = media.closest("[data-pattern-step-row]");
        mediaPicker.hidden = false;
        mediaPicker.querySelector("button")?.focus();
        return;
      }
      const choice = event.target.closest("[data-pattern-step-asset-choice]");
      if (choice && selectedStepRow) {
        selectedStepRow.querySelector("[data-pattern-step-asset]").value = choice.dataset.patternStepAssetChoice;
        mediaPicker.hidden = true;
        refreshStepEditor();
        selectedStepRow.querySelector("[data-pattern-step-media]")?.focus();
      }
    });
    refreshStepEditor();
    list.querySelector("textarea")?.focus();
  };

  const showSummaryCardEditor = (block) => {
    const data = readPatternData(block);
    openDrawer("Section pattern", block ? "Edit Summary card" : "Add Summary card", "summary-pattern-editor");
    const form = document.createElement("div");
    form.className = "focused-form";
    const field = (labelText, key, value, rows = 0) => {
      const label = document.createElement("label");
      label.textContent = labelText;
      const input = rows ? document.createElement("textarea") : document.createElement("input");
      if (rows) input.rows = rows;
      input.dataset.patternField = key;
      input.value = value;
      label.append(input);
      return label;
    };
    const heading = field("Heading", "heading", data.heading || "Review the result");
    const body = field("Summary", "body", data.body || "Confirm the updated values before you continue.", 4);
    const assetId = document.createElement("input");
    assetId.type = "hidden";
    assetId.dataset.patternSummaryAsset = "";
    assetId.value = data.assetId || "";
    const mediaLabel = document.createElement("span");
    mediaLabel.className = "pattern-media-label";
    mediaLabel.textContent = "Image";
    const mediaControl = document.createElement("button");
    mediaControl.type = "button";
    mediaControl.className = "pattern-media-placeholder";
    mediaControl.dataset.patternMediaToggle = "";
    const mediaPicker = document.createElement("div");
    mediaPicker.className = "pattern-media-picker";
    mediaPicker.hidden = true;
    assets.filter((asset) => asset.alt?.trim()).forEach((asset) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "pattern-media-choice";
      choice.dataset.patternAssetChoice = asset.id;
      const image = document.createElement("img");
      image.src = asset.src;
      image.alt = "";
      const label = document.createElement("span");
      label.textContent = asset.title;
      choice.append(image, label);
      mediaPicker.append(choice);
    });
    const preview = document.createElement("div");
    preview.className = "focused-preview focused-preview--summary-card";
    preview.dataset.patternSummaryPreview = "";
    const refresh = () => {
      const selectedAsset = assetById(assetId.value);
      mediaControl.replaceChildren();
      if (selectedAsset) {
        const image = document.createElement("img");
        image.src = selectedAsset.src;
        image.alt = "";
        const label = document.createElement("span");
        label.textContent = "Change image";
        mediaControl.append(image, label);
      } else {
        mediaControl.textContent = "Choose image";
      }
      preview.replaceChildren();
      const copy = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = form.querySelector('[data-pattern-field="heading"]')?.value.trim() || "Summary";
      const paragraph = document.createElement("p");
      paragraph.textContent = form.querySelector('[data-pattern-field="body"]')?.value.trim() || "Add summary text.";
      copy.append(title, paragraph);
      if (selectedAsset) {
        const image = document.createElement("img");
        image.src = selectedAsset.src;
        image.alt = selectedAsset.alt;
        preview.append(copy, image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "pattern-summary-preview__placeholder";
        placeholder.textContent = "Image";
        preview.append(copy, placeholder);
      }
    };
    mediaControl.addEventListener("click", () => {
      mediaPicker.hidden = !mediaPicker.hidden;
      if (!mediaPicker.hidden) mediaPicker.querySelector("button")?.focus();
    });
    mediaPicker.addEventListener("click", (event) => {
      const choice = event.target.closest("[data-pattern-asset-choice]");
      if (!choice) return;
      assetId.value = choice.dataset.patternAssetChoice;
      mediaPicker.hidden = true;
      refresh();
      mediaControl.focus();
    });
    form.addEventListener("input", refresh);
    form.append(heading, body, assetId, mediaLabel, mediaControl, mediaPicker, preview, patternActions(block));
    drawerBody.replaceChildren(form);
    refresh();
    heading.querySelector("input")?.focus();
  };

  const compositeSummaryRow = (card = {}, index = 0) => {
    const row = document.createElement("section");
    row.className = "pattern-composite-card-editor";
    row.dataset.compositeSummaryRow = "";
    const title = document.createElement("h3");
    title.dataset.compositeSummaryNumber = "";
    title.textContent = `Summary ${index + 1}`;
    const headingLabel = document.createElement("label");
    headingLabel.textContent = "Heading · Required";
    const heading = document.createElement("input");
    heading.dataset.compositeSummaryField = "heading";
    heading.value = card.heading || "";
    heading.setAttribute("aria-label", `Summary ${index + 1} heading`);
    heading.required = true;
    heading.setAttribute("aria-required", "true");
    headingLabel.append(heading);
    const bodyLabel = document.createElement("label");
    bodyLabel.textContent = "Summary · Required";
    const body = document.createElement("textarea");
    body.rows = 3;
    body.dataset.compositeSummaryField = "body";
    body.value = card.body || "";
    body.setAttribute("aria-label", `Summary ${index + 1} text`);
    body.required = true;
    body.setAttribute("aria-required", "true");
    bodyLabel.append(body);
    const assetId = document.createElement("input");
    assetId.type = "hidden";
    assetId.dataset.compositeSummaryAsset = "";
    assetId.value = card.assetId || "";
    const media = document.createElement("button");
    media.type = "button";
    media.className = "pattern-media-placeholder";
    media.dataset.compositeMedia = "summary";
    media.dataset.compositeIndex = String(index);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "pattern-composite-remove";
    remove.dataset.compositeRemoveSummary = "";
    remove.textContent = "Remove summary";
    row.append(title, headingLabel, bodyLabel, assetId, media, remove);
    return row;
  };

  const compositeStepRow = (step = {}, index = 0) => {
    const row = document.createElement("section");
    row.className = "pattern-step-row";
    row.dataset.compositeStepRow = "";
    const number = document.createElement("span");
    number.className = "pattern-step-row__number";
    number.dataset.compositeStepNumber = "";
    number.textContent = String(index + 1);
    const label = document.createElement("label");
    label.textContent = "Instruction · Required";
    const input = document.createElement("textarea");
    input.rows = 2;
    input.dataset.compositeStepInput = "";
    input.value = step.instruction || "";
    input.setAttribute("aria-label", `Step ${index + 1} instruction`);
    input.required = true;
    input.setAttribute("aria-required", "true");
    label.append(input);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "pattern-step-row__remove";
    remove.dataset.compositeRemoveStep = "";
    remove.setAttribute("aria-label", `Remove step ${index + 1}`);
    remove.textContent = "Remove";
    const assetId = document.createElement("input");
    assetId.type = "hidden";
    assetId.dataset.compositeStepAsset = "";
    assetId.value = step.assetId || "";
    const media = document.createElement("button");
    media.type = "button";
    media.className = "pattern-step-row__media";
    media.dataset.compositeMedia = "step";
    media.dataset.compositeIndex = String(index);
    row.append(number, label, remove, assetId, media);
    return row;
  };

  const compositeEditorData = (form) => ({
    summaryCards: [...form.querySelectorAll("[data-composite-summary-row]")].map((row) => ({
      heading: row.querySelector('[data-composite-summary-field="heading"]')?.value.trim() || "",
      body: row.querySelector('[data-composite-summary-field="body"]')?.value.trim() || "",
      assetId: row.querySelector("[data-composite-summary-asset]")?.value || "",
    })),
    summary: form.querySelector("[data-composite-expand-label]")?.value.trim() || "",
    steps: [...form.querySelectorAll("[data-composite-step-row]")].map((row) => ({
      instruction: row.querySelector("[data-composite-step-input]")?.value.trim() || "",
      assetId: row.querySelector("[data-composite-step-asset]")?.value || "",
    })),
  });

  const showCompositePatternEditor = (block) => {
    const source = block?.querySelector("[data-pattern-inline-field]")
      ? readInlinePatternDraft(block).data
      : readPatternData(block);
    const summaryCards = Array.isArray(source.summaryCards) && source.summaryCards.length
      ? source.summaryCards.slice(0, 1)
      : [{ heading: "", body: "", assetId: "" }];
    const steps = Array.isArray(source.steps) && source.steps.length
      ? source.steps.slice(0, 10)
      : [
          { instruction: "", assetId: "" },
          { instruction: "", assetId: "" },
        ];
    while (steps.length < 2) steps.push({ instruction: "", assetId: "" });
    openDrawer("Section", "Edit How-to section", "composite-pattern-editor");
    const form = document.createElement("div");
    form.className = "focused-form pattern-composite-editor";
    const boundary = document.createElement("section");
    boundary.className = "pattern-editor-boundary";
    const boundaryTitle = document.createElement("strong");
    boundaryTitle.textContent = "Approved How-to section";
    const boundaryCopy = document.createElement("p");
    boundaryCopy.textContent = "Edit the summaries and detailed steps below. Saving updates only this browser-local draft.";
    boundary.append(boundaryTitle, boundaryCopy);

    const summaryTitle = document.createElement("h3");
    summaryTitle.className = "pattern-composite-section-title pattern-composite-section-title--first";
    summaryTitle.textContent = "Quick overview";
    const summaryList = document.createElement("div");
    summaryList.className = "pattern-composite-card-list";
    summaryList.dataset.compositeSummaryList = "";
    summaryCards.forEach((card, index) => summaryList.append(compositeSummaryRow(card, index)));
    const addSummary = document.createElement("button");
    addSummary.type = "button";
    addSummary.className = "quiet-button pattern-step-add";
    addSummary.dataset.compositeAddSummary = "";
    addSummary.textContent = "+ Add another summary";
    addSummary.hidden = true;

    const stepsTitle = document.createElement("h3");
    stepsTitle.className = "pattern-composite-section-title";
    stepsTitle.textContent = "Detailed steps";
    const expandLabel = document.createElement("label");
    expandLabel.textContent = "Expand link · Locked";
    const expandInput = document.createElement("input");
    expandInput.dataset.compositeExpandLabel = "";
    expandInput.value = "Show detailed steps";
    expandInput.readOnly = true;
    expandLabel.append(expandInput);
    const stepList = document.createElement("div");
    stepList.className = "pattern-step-editor";
    stepList.dataset.compositeStepList = "";
    steps.forEach((step, index) => stepList.append(compositeStepRow(step, index)));
    const addStep = document.createElement("button");
    addStep.type = "button";
    addStep.className = "quiet-button pattern-step-add";
    addStep.dataset.compositeAddStep = "";
    addStep.textContent = "+ Add step";

    const mediaPicker = document.createElement("div");
    mediaPicker.className = "pattern-media-picker";
    mediaPicker.dataset.compositeMediaPicker = "";
    mediaPicker.hidden = true;
    assets.filter((asset) => asset.alt?.trim()).forEach((asset) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = "pattern-media-choice";
      choice.dataset.compositeAssetChoice = asset.id;
      const image = document.createElement("img");
      image.src = asset.src;
      image.alt = "";
      const label = document.createElement("span");
      label.textContent = asset.title;
      choice.append(image, label);
      mediaPicker.append(choice);
    });

    const previewTitle = document.createElement("h3");
    previewTitle.className = "pattern-composite-section-title";
    previewTitle.textContent = "Help Center preview";
    const preview = document.createElement("section");
    preview.className = "focused-preview focused-preview--summary-with-steps";
    preview.dataset.compositePreview = "";
    const actions = patternActions(block);
    actions.querySelector("[data-apply-pattern]").textContent = "Save section";
    form.append(boundary, summaryTitle, summaryList, addSummary, stepsTitle, expandLabel, stepList, addStep, mediaPicker, previewTitle, preview, actions);
    drawerBody.replaceChildren(form);

    let mediaTarget = null;
    const refresh = () => {
      const summaryRows = [...summaryList.querySelectorAll("[data-composite-summary-row]")];
      const stepRows = [...stepList.querySelectorAll("[data-composite-step-row]")];
      summaryRows.forEach((row, index) => {
        row.querySelector("[data-composite-summary-number]").textContent = `Summary ${index + 1}`;
        row.querySelector('[data-composite-summary-field="heading"]').setAttribute("aria-label", `Summary ${index + 1} heading`);
        row.querySelector('[data-composite-summary-field="body"]').setAttribute("aria-label", `Summary ${index + 1} text`);
        const remove = row.querySelector("[data-composite-remove-summary]");
        remove.hidden = true;
        const media = row.querySelector('[data-composite-media="summary"]');
        media.dataset.compositeIndex = String(index);
        media.setAttribute("aria-label", `${row.querySelector("[data-composite-summary-asset]").value ? "Change" : "Choose"} image for summary ${index + 1} (optional)`);
        const asset = assetById(row.querySelector("[data-composite-summary-asset]").value);
        media.replaceChildren();
        if (asset) {
          const image = document.createElement("img");
          image.src = asset.src;
          image.alt = "";
          const label = document.createElement("span");
          label.textContent = "Change image";
          media.append(image, label);
        } else {
          media.textContent = "Choose image";
        }
      });
      stepRows.forEach((row, index) => {
        row.querySelector("[data-composite-step-number]").textContent = String(index + 1);
        row.querySelector("[data-composite-step-input]").setAttribute("aria-label", `Step ${index + 1} instruction`);
        const remove = row.querySelector("[data-composite-remove-step]");
        remove.disabled = stepRows.length <= 2;
        remove.setAttribute("aria-label", `Remove step ${index + 1}`);
        const media = row.querySelector('[data-composite-media="step"]');
        media.dataset.compositeIndex = String(index);
        media.setAttribute("aria-label", `${row.querySelector("[data-composite-step-asset]").value ? "Change" : "Choose"} image for step ${index + 1} (optional)`);
        const asset = assetById(row.querySelector("[data-composite-step-asset]").value);
        media.replaceChildren();
        if (asset) {
          const image = document.createElement("img");
          image.src = asset.src;
          image.alt = "";
          const label = document.createElement("span");
          label.textContent = "Change image";
          media.append(image, label);
        } else {
          media.textContent = "Choose image";
        }
      });
      addSummary.hidden = true;
      addStep.disabled = stepRows.length >= 10;

      const data = compositeEditorData(form);
      const previewSummaryStack = document.createElement("div");
      previewSummaryStack.className = "focused-preview__summary-stack";
      data.summaryCards.forEach((card, index) => {
        const previewCard = document.createElement("article");
        previewCard.className = "focused-preview__summary-card";
        previewCard.dataset.compositePreviewSummary = "";
        const copy = document.createElement("div");
        const heading = document.createElement("strong");
        heading.textContent = card.heading || `Summary ${index + 1}`;
        const body = document.createElement("p");
        body.textContent = card.body || "Add a short overview.";
        copy.append(heading, body);
        const asset = assetById(card.assetId);
        if (asset) {
          const image = document.createElement("img");
          image.src = asset.src;
          image.alt = asset.alt;
          previewCard.append(copy, image);
        } else {
          const placeholder = document.createElement("span");
          placeholder.className = "pattern-summary-preview__placeholder";
          placeholder.textContent = "Image";
          previewCard.append(copy, placeholder);
        }
        previewSummaryStack.append(previewCard);
      });
      const details = document.createElement("details");
      details.open = true;
      const summary = document.createElement("summary");
      summary.textContent = data.summary || "Show detailed steps";
      const list = document.createElement("ol");
      data.steps.forEach((step) => {
        const item = document.createElement("li");
        item.dataset.compositePreviewStep = "";
        const copy = document.createElement("span");
        copy.textContent = step.instruction || "Add an instruction.";
        item.append(copy);
        const asset = assetById(step.assetId);
        if (asset) {
          const image = document.createElement("img");
          image.src = asset.src;
          image.alt = asset.alt;
          item.append(image);
        }
        list.append(item);
      });
      details.append(summary, list);
      preview.replaceChildren(previewSummaryStack, details);
    };

    form.addEventListener("input", refresh);
    form.addEventListener("click", (event) => {
      const media = event.target.closest("[data-composite-media]");
      if (media) {
        mediaTarget = {
          kind: media.dataset.compositeMedia,
          row: media.closest(media.dataset.compositeMedia === "summary" ? "[data-composite-summary-row]" : "[data-composite-step-row]"),
          control: media,
        };
        mediaPicker.hidden = false;
        mediaPicker.querySelector("button")?.focus();
        return;
      }
      const choice = event.target.closest("[data-composite-asset-choice]");
      if (choice && mediaTarget) {
        const input = mediaTarget.row.querySelector(mediaTarget.kind === "summary" ? "[data-composite-summary-asset]" : "[data-composite-step-asset]");
        input.value = choice.dataset.compositeAssetChoice;
        mediaPicker.hidden = true;
        const control = mediaTarget.control;
        mediaTarget = null;
        refresh();
        control.focus();
        return;
      }
      if (event.target.closest("[data-composite-add-summary]")) {
        if (summaryList.children.length < 2) summaryList.append(compositeSummaryRow({}, summaryList.children.length));
        refresh();
        summaryList.lastElementChild?.querySelector("input")?.focus();
        return;
      }
      const removeSummary = event.target.closest("[data-composite-remove-summary]");
      if (removeSummary && summaryList.children.length > 1) {
        removeSummary.closest("[data-composite-summary-row]")?.remove();
        refresh();
        return;
      }
      if (event.target.closest("[data-composite-add-step]")) {
        if (stepList.children.length >= 10) return;
        stepList.append(compositeStepRow({}, stepList.children.length));
        refresh();
        stepList.lastElementChild?.querySelector("textarea")?.focus();
        return;
      }
      const removeStep = event.target.closest("[data-composite-remove-step]");
      if (removeStep && stepList.children.length > 2) {
        removeStep.closest("[data-composite-step-row]")?.remove();
        refresh();
      }
    });
    refresh();
    summaryList.querySelector("input")?.focus();
  };

  const showExpandablePatternEditor = (block) => {
    const data = readPatternData(block);
    openDrawer("Section pattern", block ? "Edit Expandable detail" : "Add Expandable detail", "expandable-pattern-editor");
    const form = document.createElement("div");
    form.className = "focused-form";
    const field = (labelText, key, value, rows = 0) => {
      const label = document.createElement("label");
      label.textContent = labelText;
      const input = rows ? document.createElement("textarea") : document.createElement("input");
      if (rows) input.rows = rows;
      input.dataset.patternField = key;
      input.value = value;
      label.append(input);
      return label;
    };
    const variantLabel = document.createElement("label");
    variantLabel.textContent = "Layout";
    const variant = document.createElement("select");
    variant.dataset.patternField = "variant";
    [["basic", "Basic"], ["how-why", "How & why"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      variant.append(option);
    });
    variant.value = data.variant === "how-why" ? "how-why" : "basic";
    variantLabel.append(variant);
    const title = field("Title", "title", data.title || "Before you continue");
    const summary = field("Summary", "summary", data.summary || "Open for important context.", 2);
    const basic = document.createElement("div");
    basic.className = "pattern-variant-fields";
    basic.dataset.patternVariant = "basic";
    basic.append(field("Detail", "body", data.body || "Check the title before you reset the draft.", 4));
    const howWhy = document.createElement("div");
    howWhy.className = "pattern-variant-fields";
    howWhy.dataset.patternVariant = "how-why";
    howWhy.append(
      field("Purpose", "purpose", data.purpose || "Explain why this choice matters for the task.", 3),
      field("What to add", "whatToAdd", data.whatToAdd || "Add the information the reader should provide or verify.", 3),
    );
    const preview = document.createElement("div");
    preview.className = "focused-preview focused-preview--expandable";
    const details = document.createElement("details");
    details.open = true;
    details.dataset.patternExpandablePreview = "";
    preview.append(details);
    const refresh = () => {
      const selected = variant.value;
      basic.hidden = selected !== "basic";
      howWhy.hidden = selected !== "how-why";
      const values = Object.fromEntries([...form.querySelectorAll("[data-pattern-field]")].map((input) => [input.dataset.patternField, input.value]));
      details.replaceChildren();
      const heading = document.createElement("summary");
      heading.textContent = values.title || "Expandable detail";
      const intro = document.createElement("p");
      intro.textContent = values.summary || "Open for more detail.";
      details.append(heading, intro);
      if (selected === "how-why") {
        [["Purpose", values.purpose], ["What to add", values.whatToAdd]].forEach(([label, copy]) => {
          const h5 = document.createElement("h5");
          h5.textContent = label;
          const p = document.createElement("p");
          p.textContent = copy || "Add content.";
          details.append(h5, p);
        });
      } else {
        const p = document.createElement("p");
        p.textContent = values.body || "Add the detail.";
        details.append(p);
      }
    };
    form.append(variantLabel, title, summary, basic, howWhy, preview, patternActions(block));
    drawerBody.replaceChildren(form);
    form.addEventListener("input", refresh);
    form.addEventListener("change", refresh);
    refresh();
    title.querySelector("input")?.focus();
  };

  const showPatternEditor = (block = null, requestedType = null, stagedValues = null, insertionOrigin = null) => {
    editingPattern = block;
    activePatternType = block?.dataset.patternType || block?.dataset.pattern || requestedType || "warning";
    if (isMacroLibraryPattern(activePatternType)) {
      showMacroPatternEditor(block, activePatternType, stagedValues, insertionOrigin);
      return;
    }
    if (activePatternType === "summary-card") {
      showSummaryCardEditor(block);
      return;
    }
    if (activePatternType === "summary-with-steps") {
      showCompositePatternEditor(block);
      return;
    }
    if (activePatternType === "step-by-step") {
      showStepPatternEditor(block);
      return;
    }
    if (activePatternType === "expandable-detail") {
      showExpandablePatternEditor(block);
      return;
    }
    showCalloutEditor(block, canonicalPatternType(activePatternType));
  };

  const macroDraft = () => {
    const form = drawerBody.querySelector("[data-macro-pattern-form]");
    if (!form) return { error: "The reusable-pattern form is unavailable.", focus: null };
    clearMacroFormErrors(form);
    let values;
    if (activePatternType === "faq-group") {
      values = {
        entries: [...form.querySelectorAll("[data-faq-entry]")].map((row) => ({
          question: row.querySelector('[data-macro-field="question"]')?.value || "",
          answer: row.querySelector('[data-macro-field="answer"]')?.value || "",
        })),
      };
    } else {
      values = Object.fromEntries(
        [...form.querySelectorAll("[data-macro-field]")].map((input) => [input.dataset.macroField, input.value]),
      );
    }
    const version = editingPattern?.dataset.patternDefinitionVersion || null;
    const validation = validatePatternValues(activePatternType, values, version);
    if (!validation.valid) {
      validation.errors.forEach((error) => {
        const errorElement = [...form.querySelectorAll("[data-macro-error-for]")]
          .find((candidate) => candidate.dataset.macroErrorFor === error.path);
        const input = [...form.querySelectorAll("[data-macro-field-path]")]
          .find((candidate) => candidate.dataset.macroFieldPath === error.path);
        if (errorElement) {
          errorElement.hidden = false;
          errorElement.textContent = error.message;
        }
        input?.setAttribute("aria-invalid", "true");
      });
      const status = form.querySelector("[data-macro-form-status]");
      status.textContent = `${validation.errors.length} required field${validation.errors.length === 1 ? " is" : "s are"} missing.`;
      return {
        error: status.textContent,
        focus: [...form.querySelectorAll("[data-macro-field-path]")]
          .find((input) => input.getAttribute("aria-invalid") === "true"),
        validation,
      };
    }
    return { message: "", data: validation.values, validation };
  };

  const patternDraft = () => {
    if (isMacroLibraryPattern(activePatternType)) return macroDraft();
    if (activePatternType === "summary-card") {
      const heading = drawerBody.querySelector('[data-pattern-field="heading"]');
      const body = drawerBody.querySelector('[data-pattern-field="body"]');
      const assetId = drawerBody.querySelector("[data-pattern-summary-asset]");
      const missing = [heading, body, assetId].find((input) => !input?.value.trim());
      if (missing) return { error: "Add a heading, summary, and image before inserting the card.", focus: missing };
      return { message: "", data: { heading: heading.value.trim(), body: body.value.trim(), assetId: assetId.value } };
    }
    if (activePatternType === "summary-with-steps") {
      const form = drawerBody.querySelector(".pattern-composite-editor");
      const data = compositeEditorData(form);
      return { message: "", data: { ...data, summary: "Show detailed steps" } };
    }
    if (activePatternType === "step-by-step") {
      const inputs = [...drawerBody.querySelectorAll("[data-pattern-step-input]")];
      const empty = inputs.find((input) => !input.value.trim());
      if (empty) return { error: "Add an instruction for every step.", focus: empty };
      const summary = drawerBody.querySelector("[data-pattern-step-summary]");
      if (!summary?.value.trim()) return { error: "Add the expand-link text before inserting the steps.", focus: summary };
      return {
        message: "",
        data: {
          summary: summary.value.trim(),
          steps: inputs.map((input) => ({
            instruction: input.value.trim(),
            assetId: input.closest("[data-pattern-step-row]")?.querySelector("[data-pattern-step-asset]")?.value || "",
          })),
        },
      };
    }
    if (activePatternType === "expandable-detail") {
      const values = Object.fromEntries([...drawerBody.querySelectorAll("[data-pattern-field]")].map((input) => [input.dataset.patternField, input.value.trim()]));
      const required = values.variant === "how-why"
        ? ["title", "summary", "purpose", "whatToAdd"]
        : ["title", "summary", "body"];
      const missing = required.find((key) => !values[key]);
      if (missing) return { error: "Complete each visible field before inserting the section pattern.", focus: drawerBody.querySelector(`[data-pattern-field="${missing}"]`) };
      return { message: "", data: values };
    }
    const input = drawerBody.querySelector("[data-pattern-input]");
    const message = input?.value.trim();
    if (!message) return { error: `Add a ${patternLabel(activePatternType)} message before applying the section pattern.`, focus: input };
    return { message, data: {} };
  };

  const applyPattern = () => {
    const draft = patternDraft();
    if (draft.error) {
      showToast(draft.error);
      draft.focus?.focus();
      return;
    }
    const type = activePatternType || "warning";
    if (currentSurface === "write" && writerEditor) {
      let instanceId = editingPattern?.dataset.instanceId || null;
      if (editingPattern && writerMount.contains(editingPattern)) {
        selectWriterNode(writerEditor, editingPattern, "patternBlock");
        updateSelectedWriterNode(writerEditor, "patternBlock", {
          message: draft.message,
          patternType: type,
          patternData: JSON.stringify(draft.data),
          ...(sectionBuilderMode
            ? { patternStructure: patternStructureFingerprint(type, draft.data) }
            : {}),
        });
      } else {
        instanceId = insertWriterPattern(
          writerEditor,
          draft.message,
          type,
          draft.data,
          patternDefinition(type)?.definition,
          {
            insertionOrigin: drawerBody.querySelector("[data-pattern-insertion-origin]")?.dataset.patternInsertionOrigin,
          },
        );
      }
      closeDrawer();
      window.requestAnimationFrame(() => {
        const block = instanceId
          ? writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`)
          : null;
        block?.scrollIntoView?.({ block: "nearest" });
      });
      showToast(`${patternLabel(type)} updated`);
      return;
    }
    let block = patternElement({
      message: draft.message,
      type,
      patternData: draft.data,
      instanceId: editingPattern?.dataset.instanceId || "",
    });
    if (editingPattern && canvas.contains(editingPattern)) editingPattern.replaceWith(block);
    else insertAfterTarget(block);
    closeDrawer();
    pushHistory();
    block.focus();
    showToast(`${patternLabel(type)} updated`);
  };

  const sectionPair = (section) => {
    const zone = section?.previousElementSibling?.matches?.(".section-drop-zone")
      ? section.previousElementSibling
      : null;
    return { section, zone };
  };

  const moveSectionPairBefore = (section, targetZone) => {
    const { zone } = sectionPair(section);
    if (!zone || !targetZone || targetZone === zone) return false;
    const fragment = document.createDocumentFragment();
    fragment.append(zone, section);
    canvas.insertBefore(fragment, targetZone);
    return true;
  };

  const sectionMove = (section, direction) => {
    const sections = [...canvas.querySelectorAll(".article-section")];
    const index = sections.indexOf(section);
    if (index < 0) return;
    if (direction === "up" && index > 0) {
      const targetZone = sections[index - 1].previousElementSibling;
      if (moveSectionPairBefore(section, targetZone)) finishSectionMove(section);
    }
    if (direction === "down" && index < sections.length - 1) {
      const nextSection = sections[index + 1];
      const targetZone = nextSection.nextElementSibling;
      if (moveSectionPairBefore(section, targetZone)) finishSectionMove(section);
    }
  };

  const finishSectionMove = (section) => {
    normalizeListItems();
    updateJumpLinks();
    renderJumpCurator();
    pushHistory();
    section.querySelector("h2")?.focus();
    showToast("Moved the complete heading subtree. Undo is available.");
  };

  const cleanupDrag = () => {
    canvas.classList.remove("is-drag-active");
    canvas.querySelectorAll(".is-drop-target").forEach((zone) => zone.classList.remove("is-drop-target"));
    canvas.querySelectorAll(".section-drag-summary").forEach((summary) => {
      summary.hidden = true;
    });
    draggedSection?.classList.remove("is-dragging");
    draggedSection = null;
  };

  const openManagedDialog = (managedElement) => {
    lastManagedElement = managedElement;
    managedNote.value = "";
    const details = managedDialog.querySelectorAll("dd");
    const sectionTitle = managedElement?.closest(".article-section")?.querySelector("h2")?.textContent?.trim() || "Article opening";
    if (details[0]) details[0].textContent = articleTitle.textContent;
    if (details[1]) details[1].textContent = sectionTitle;
    managedDialog.showModal();
    managedNote.focus();
  };

  const clipboardWrite = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.append(helper);
      helper.select();
      const result = document.execCommand("copy");
      helper.remove();
      return result;
    }
  };

  const copyContext = async () => {
    const note = managedNote.value.trim() || "Describe the requested managed-content change.";
    const sectionTitle = lastManagedElement?.closest(".article-section")?.querySelector("h2")?.textContent?.trim() || "Article opening";
    const context = [
      "Article Forge managed-content request",
      `Article: ${articleTitle.textContent}`,
      `Section: ${sectionTitle}`,
      "Element: Managed block (protected)",
      `Request: ${note}`,
    ].join("\n");
    const copied = await clipboardWrite(context);
    if (copied) {
      recordActivity({
        kind: "decision",
        title: "Prepared managed-content request",
        body: `${sectionTitle}: ${note}`,
      });
      pushHistory({ preserveReview: true });
    }
    managedDialog.close();
    if (copied) flushAutoSave();
    showToast(
      copied
        ? "Context copied. Nothing was sent."
        : "Could not copy in this browser. Nothing was sent.",
    );
  };

  const loadSavedDraft = (documentId = currentDocumentId) => {
    if (runtimeMode !== WRITER_RUNTIME_MODES.demo || !demoStorage) return;
    try {
      const stored = demoStorage.getItem(storageKey(documentId));
      const storedWorkflow = demoStorage.getItem(workflowStorageKey(documentId));
      const storedTitle = demoStorage.getItem(titleStorageKey(documentId));
      if (stored) {
        canvas.innerHTML = stored;
        hasSavedDraft = true;
      }
      if (storedWorkflow) {
        workflow = normalizeWorkflow(JSON.parse(storedWorkflow));
        hasSavedDraft = true;
      }
      if (storedTitle !== null) {
        currentTitle = storedTitle;
        savedTitle = storedTitle;
        hasSavedTitle = true;
      }
      commentCounter = workflow.comments.reduce((highest, comment) => {
        const match = comment.id.match(/^comment-(\d+)$/);
        return match ? Math.max(highest, Number(match[1]) + 1) : highest;
      }, 1);
      activityCounter = workflow.activity.reduce((highest, entry) => {
        const match = entry.id.match(/^activity-(\d+)$/);
        return match ? Math.max(highest, Number(match[1]) + 1) : highest;
      }, 1);
    } catch {
      showToast("Browser-local storage is unavailable; the built-in sample is still usable.");
    }
  };

  const syncDraftCardStatus = (documentId, label) => {
    document.querySelectorAll(`[data-draft-state="${documentId}"]`).forEach((element) => {
      element.textContent = label || "Not saved";
    });
  };

  const captureDocumentState = () => {
    const state = {
      html: currentHTML(),
      initialHTML,
      savedHTML,
      workflow: normalizeWorkflow(workflow),
      savedWorkflowJSON,
      initialWorkflowJSON,
      hasSavedDraft,
      history,
      historyIndex,
      commentCounter,
      activityCounter,
      saveLabel: saveState.textContent,
      title: currentTitle,
      initialTitle,
      savedTitle,
      hasSavedTitle,
      writerContent: writerEditor?.getJSON() || null,
      writerInitialContent,
      writerInitialJSON,
      writerSavedJSON,
      writerHasSavedDraft,
      lastMappedReviewHTML,
      lastPreviewFingerprint,
      lastPreviewStats,
      lastPreviewTitle,
    };
    documentStates.set(currentDocumentId, state);
    syncDraftCardStatus(currentDocumentId, state.saveLabel);
    return state;
  };

  const createDocumentState = (documentId) => {
    const config = articleConfigs[documentId];
    const baseWorkflow = defaultWorkflow(documentId);
    canvas.innerHTML = config.baseHTML;
    workflow = baseWorkflow;
    migrateNativeLists();
    migrateLegacyNumberedSteps();
    normalizeListItems();
    hydrateAssets();
    assignStableAnchors();
    const normalizedInitialHTML = currentHTML();
    const normalizedInitialWriterContent = config.initialWriterContent || reviewCanvasToWriterHTML(canvas, assetById);
    let activeHTML = normalizedInitialHTML;
    let activeWorkflow = baseWorkflow;
    let stored = null;
    let storedWorkflow = null;
    let storedWriter = null;
    let storedTitle = null;
    try {
      stored = demoStorage?.getItem(storageKey(documentId)) || null;
      storedWorkflow = demoStorage?.getItem(workflowStorageKey(documentId)) || null;
      const writerValue = demoStorage?.getItem(writerStorageKey(documentId));
      if (writerValue) storedWriter = readStoredWriterDocument(documentId, writerValue);
      storedTitle = demoStorage?.getItem(titleStorageKey(documentId)) ?? null;
    } catch {
      // The browser-local fixture remains available when storage is unavailable.
    }
    if (stored) activeHTML = stored;
    if (storedWorkflow) {
      try {
        activeWorkflow = normalizeWorkflow(JSON.parse(storedWorkflow));
      } catch {
        activeWorkflow = baseWorkflow;
      }
    }
    canvas.innerHTML = activeHTML;
    migrateNativeLists();
    migrateLegacyNumberedSteps();
    normalizeListItems();
    hydrateAssets();
    assignStableAnchors();
    const activeWriterContent = storedWriter
      || (stored ? reviewCanvasToWriterHTML(canvas, assetById) : normalizedInitialWriterContent);
    const activeTitle = storedTitle !== null ? storedTitle : config.title;
    const hasAnySavedDraft = Boolean(stored || storedWorkflow || storedWriter || storedTitle !== null);
    const nextCommentCounter = activeWorkflow.comments.reduce((highest, comment) => {
      const match = comment.id.match(/^comment-(\d+)$/);
      return match ? Math.max(highest, Number(match[1]) + 1) : highest;
    }, 1);
    const nextActivityCounter = activeWorkflow.activity.reduce((highest, entry) => {
      const match = entry.id.match(/^activity-(\d+)$/);
      return match ? Math.max(highest, Number(match[1]) + 1) : highest;
    }, 1);
    const state = {
      html: activeHTML,
      initialHTML: normalizedInitialHTML,
      savedHTML: stored ? activeHTML : normalizedInitialHTML,
      workflow: activeWorkflow,
      savedWorkflowJSON: JSON.stringify(stored || storedWorkflow ? activeWorkflow : baseWorkflow),
      initialWorkflowJSON: JSON.stringify(baseWorkflow),
      hasSavedDraft: Boolean(stored || storedWorkflow),
      history: [],
      historyIndex: -1,
      commentCounter: nextCommentCounter,
      activityCounter: nextActivityCounter,
      saveLabel: hasAnySavedDraft ? "Saved in this browser" : "Not saved",
      title: activeTitle,
      initialTitle: config.title,
      savedTitle: storedTitle !== null ? storedTitle : config.title,
      hasSavedTitle: storedTitle !== null,
      writerContent: activeWriterContent,
      writerInitialContent: normalizedInitialWriterContent,
      writerInitialJSON: "",
      writerSavedJSON: "",
      writerHasSavedDraft: Boolean(storedWriter || stored),
      lastMappedReviewHTML: "",
      lastPreviewFingerprint: "",
      lastPreviewStats: "",
      lastPreviewTitle: "",
    };
    documentStates.set(documentId, state);
    syncDraftCardStatus(documentId, state.saveLabel);
    return state;
  };

  const renderArticleMeta = (element, value) => {
    if (!element) return;
    const [readingTime, updated] = String(value).split(/\s+·\s+/, 2);
    if (!updated) {
      element.textContent = value;
      return;
    }
    const reading = document.createElement("span");
    reading.className = "reading-time";
    const clock = document.createElement("span");
    clock.className = "reading-time__clock";
    clock.setAttribute("aria-hidden", "true");
    reading.append(clock, readingTime);
    const update = document.createElement("span");
    update.textContent = updated;
    element.replaceChildren(reading, update);
  };


  const updateArticleChrome = (documentId, title = currentTitle) => {
    const config = articleConfigs[documentId];
    articleBreadcrumb.textContent = config.breadcrumb;
    articleKicker.textContent = config.kicker;
    renderArticleMeta(articleMeta, config.meta);
    writerBreadcrumb.textContent = config.breadcrumb;
    writerKicker.textContent = config.kicker;
    renderArticleMeta(writerMeta, config.meta);
    currentTitle = typeof title === "string" ? title : config.title;
    syncTitleChrome({ includeWriter: true });
    configureTitleEditing();
  };

  const restoreWriterState = (state) => {
    writerInitialContent = state.writerInitialContent || reviewCanvasToWriterHTML(canvas, assetById);
    mountWriter(state.writerInitialJSON ? JSON.parse(state.writerInitialJSON) : writerInitialContent);
    writerInitialJSON = state.writerInitialJSON || writerJSON();
    const activeContent = state.writerContent || writerInitialContent;
    const activeKey = typeof activeContent === "string" ? activeContent : JSON.stringify(activeContent);
    if (activeKey !== writerInitialJSON) mountWriter(activeContent);
    writerHasSavedDraft = Boolean(state.writerHasSavedDraft);
    writerSavedJSON = state.writerSavedJSON
      || (writerHasSavedDraft ? writerJSON() : writerInitialJSON);
    lastMappedReviewHTML = state.lastMappedReviewHTML || "";
    lastPreviewFingerprint = state.lastPreviewFingerprint || "";
    lastPreviewStats = state.lastPreviewStats || "";
    lastPreviewTitle = state.lastPreviewTitle || "";
    if (lastMappedReviewHTML) {
      canvas.innerHTML = lastMappedReviewHTML;
      lockPreviewSubtree(canvas);
    }
    updateWriterStats();
    updatePreviewStaleness();
  };

  const syncSurfaceControl = () => {
    document.querySelectorAll('.surface-switch [data-surface]').forEach((button) => {
      const active = button.dataset.surface === currentSurface;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  };

  const showSurface = (surface, { preserveDrawer = false } = {}) => {
    currentSurface = surface === "preview" ? "preview" : "write";
    writerSurface.hidden = currentSurface !== "write";
    pageFrame.hidden = currentSurface !== "preview";
    syncSurfaceControl();
    document.querySelectorAll("[data-preview-only]").forEach((element) => {
      element.hidden = currentSurface !== "preview";
    });
    hideSelectionToolbar();
    hideImageToolbar();
    closeLinkEditor({ restore: false });
    if (!preserveDrawer) { closeDrawer(); updateIssues(); }
    updateSaveState();
    updateReviewUI();
    updateWriterToolbar();
    updateHistoryButtons();
    updatePreviewStaleness();
  };

  const refreshPreview = () => {
    if (!writerEditor) return false;
    const { fragment, stats } = writerHTMLToReviewFragment(writerEditor.getHTML(), assetById);
    canvas.replaceChildren(fragment);
    migrateNativeLists();
    migrateLegacyNumberedSteps();
    normalizeListItems();
    hydrateAssets();
    assignStableAnchors();
    lockPreviewSubtree(canvas);
    updateJumpLinks();
    lastMappedReviewHTML = currentHTML();
    lastPreviewFingerprint = previewFingerprint();
    lastPreviewStats = `${stats.headings} headings · ${stats.assets} images · ${stats.patterns} section patterns · ${stats.managed} managed · ${stats.tables} tables${stats.fallbacks ? ` · ${stats.fallbacks} needs attention` : ""}`;
    syncTitleChrome({ includePreview: true });
    lastPreviewTitle = articleTitle.textContent || currentTitle;
    showSurface("preview");
    captureDocumentState();
    updateIssues();
    return true;
  };

  const setSurface = (surface, options = {}) => {
    if (surface === "review") {
      openReviewDialog();
      return true;
    }
    if (surface === "preview") {
      if (previewBuildState() === "never_built") return refreshPreview();
      showSurface("preview");
      return true;
    }
    showSurface("write", options);
    return true;
  };

  const editPreviewSection = (anchor) => {
    if (!anchor) return false;
    showSurface("write");
    const heading = writerMount.querySelector(`h2[data-stable-anchor="${CSS.escape(anchor)}"], h3[data-stable-anchor="${CSS.escape(anchor)}"]`);
    if (!heading) {
      showToast("That stale Preview section no longer exists in Write.");
      return true;
    }
    let headingPosition = null;
    writerEditor.state.doc.descendants((node, position) => {
      if (headingPosition !== null || node.type.name !== "heading" || node.attrs?.stableAnchor !== anchor) return;
      headingPosition = position + 1;
    });
    window.requestAnimationFrame(() => {
      heading.scrollIntoView({ block: "center", behavior: "smooth" });
      if (headingPosition !== null) writerEditor.chain().focus().setTextSelection(headingPosition).run();
    });
    return true;
  };

  const switchDocument = (documentId, { hydrateWriter = false, forceFreshState = false } = {}) => {
    if (!articleConfigs[documentId]) return;
    flushAutoSave();
    cancelHealthCheck();
    captureDocumentState();
    if (forceFreshState) {
      documentStates.delete(documentId);
    }
    titleRenameActive = false;
    titleRenameStart = "";
    const state = documentStates.get(documentId) || createDocumentState(documentId);
    const restoreDocument = () => {
      invalidateRevisionBaselineCache(documentId);
      if (currentDocumentId !== documentId) revisionBaselineSelection = documentId === "scratch" ? "checkpoint" : "baseline";
      currentDocumentId = documentId;
      const draftQuery = documentId === "new" ? "template"
        : documentId === "scratch" ? "blank"
          : templateDocument(documentId) ? documentId
            : "blank";
      const route = guides.find(g => g.id === documentId)?.path || `/?draft=${draftQuery}`;
      window.history.replaceState(null, "", appRoute(route));
      initialHTML = state.initialHTML;
      savedHTML = state.savedHTML;
      workflow = normalizeWorkflow(state.workflow);
      savedWorkflowJSON = state.savedWorkflowJSON;
      initialWorkflowJSON = state.initialWorkflowJSON;
      hasSavedDraft = state.hasSavedDraft;
      history = state.history;
      historyIndex = state.historyIndex;
      commentCounter = state.commentCounter;
      activityCounter = state.activityCounter || 1;
      currentTitle = state.title;
      initialTitle = state.initialTitle;
      savedTitle = state.savedTitle;
      hasSavedTitle = state.hasSavedTitle;
      restoreState({ html: state.html, workflow, title: state.title });
      restoreWriterState(state);
      if (writerInitialJSON) {
        ensureRevisionBaseline(documentId, JSON.parse(writerInitialJSON), articleConfigs[documentId].title);
      }
      if (!history.length) {
        history = [snapshot()];
        historyIndex = 0;
      }
      updateArticleChrome(documentId, state.title);
      updateHistoryButtons();
      updateSaveState();
      updateReviewUI();
      setSurface("write");
      articlesDialog.close();
      captureDocumentState();
      if (documentId === "scratch") writerTitle.focus();
    };
    if (hydrateWriter && state.writerHasSavedDraft && state.writerContent) {
      return hydrateLocalWriterDocument(state.writerContent).then((hydrated) => {
        state.writerContent = hydrated;
        restoreDocument();
      });
    }
    restoreDocument();
  };

  writerTitle.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (currentDocumentId === "existing" && titleRenameActive) {
        finishTitleRename({ moveToBody: true });
        return;
      }
      writerEditor?.commands.focus("start");
    }
    if (event.key === "Escape" && titleRenameActive) {
      event.preventDefault();
      cancelTitleRename();
      return;
    }
    if (event.key === "Escape") writerTitle.blur();
  });

  renameTitleButton?.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });

  writerTitle.addEventListener("input", () => {
    currentTitle = writerTitle.textContent.replaceAll("\u00a0", " ");
    syncTitleChrome();
    markDraft();
    updateIssues();
    scheduleAutoSave();
    updatePreviewStaleness();
  });

  writerTitle.addEventListener("blur", () => {
    if (currentDocumentId === "existing" && titleRenameActive) {
      finishTitleRename();
      return;
    }
    currentTitle = normalizeArticleTitle(currentTitle);
    syncTitleChrome({ includeWriter: true });
    updateIssues();
    scheduleAutoSave();
    captureDocumentState();
  });

  document.addEventListener("selectionchange", () => {
    window.requestAnimationFrame(updateSelectionToolbar);
  });

  const modalDialogs = [managedDialog, articlesDialog, reviewDialog, assetInspector].filter(Boolean);
  const modalOpen = () => modalDialogs.some((dialog) => dialog.open);
  const setMobileHeaderDisclosure = (open, { restoreFocus = false } = {}) => {
    if (!mobileHeaderPanel || !mobileHeaderTrigger) return;
    mobileHeaderPanel.hidden = !open;
    mobileHeaderTrigger.setAttribute("aria-expanded", String(open));
    if (!open) closeChangelog();
    if (restoreFocus) mobileHeaderTrigger.focus();
  };
  const syncMobileHeaderDisclosure = () => {
    const preserveFocusedControl = Boolean(mobileHeaderDisclosure?.contains(document.activeElement));
    setMobileHeaderDisclosure(!mobileHeaderMedia.matches || preserveFocusedControl);
  };
  syncMobileHeaderDisclosure();
  mobileHeaderMedia.addEventListener("change", syncMobileHeaderDisclosure);
  for (const dialog of modalDialogs) {
    const outside = (event) => {
      const rect = dialog.getBoundingClientRect();
      return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right
        || event.clientY < rect.top || event.clientY > rect.bottom);
    };
    let backdropPointer = false;
    dialog.addEventListener("pointerdown", (event) => { backdropPointer = outside(event); });
    dialog.addEventListener("pointercancel", () => { backdropPointer = false; });
    dialog.addEventListener("click", (event) => {
      const dismiss = backdropPointer && outside(event);
      backdropPointer = false;
      if (!dismiss) return;
      // Keep a backdrop click from also dismissing the drawer behind a modal.
      event.stopPropagation();
      dialog.close();
    });
  }
  // Capture before a trigger can open the drawer, and ignore drags begun inside it.
  let outsideDrawerPointer = false;
  document.addEventListener("pointerdown", (event) => {
    outsideDrawerPointer = !drawer.hidden && !drawer.contains(event.target)
      && !modalOpen() && linkEditor.hidden
      && !event.target.closest("[data-changelog-shell]");
  }, true);
  document.addEventListener("pointercancel", () => { outsideDrawerPointer = false; });
  document.addEventListener("click", (event) => {
    const dismiss = outsideDrawerPointer;
    outsideDrawerPointer = false;
    if (dismiss && !drawer.hidden && !drawer.contains(event.target) && !modalOpen()
      && linkEditor.hidden && !event.target.closest("[data-changelog-shell]")) closeDrawer();
  }, true);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && changelogPopover && !changelogPopover.hidden) {
      event.preventDefault();
      closeChangelog({ restoreFocus: true });
      return;
    }
    if (event.key === "Escape" && mobileHeaderMedia.matches && mobileHeaderPanel && !mobileHeaderPanel.hidden) {
      event.preventDefault();
      setMobileHeaderDisclosure(false, { restoreFocus: true });
      return;
    }
    if (
      event.key === "Escape"
      && !drawer.hidden
      && linkEditor.hidden
      && !managedDialog.open
      && !articlesDialog.open
      && !reviewDialog.open
      && !assetInspector?.open
    ) {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
    if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  });

  document.addEventListener("click", (event) => {
    if (mobileHeaderMedia.matches && mobileHeaderPanel && !mobileHeaderPanel.hidden && !mobileHeaderDisclosure.contains(event.target)) {
      setMobileHeaderDisclosure(false);
    }
    if (!event.target.closest("[data-changelog-shell]") && changelogPopover && !changelogPopover.hidden) {
      closeChangelog();
    }
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) {
      if (!event.target.closest("[data-image-block], [data-image-toolbar]")) hideImageToolbar();
      return;
    }

    if (action === "articles") {
      if (mobileHeaderMedia.matches) setMobileHeaderDisclosure(false);
      openArticlesDialog();
    }
    if (action === "toggle-mobile-header") setMobileHeaderDisclosure(mobileHeaderPanel.hidden);
    if (action === "toggle-changelog") toggleChangelog();
    if (action === "close-changelog") closeChangelog({ restoreFocus: true });
    if (action === "edit-existing-article") switchDocument("existing");
    if (action === "create-from-template") {
      const documentId = event.target.closest("[data-action]")?.dataset.documentId;
      switchDocument(templateDocument(documentId) ? documentId : "new");
    }
    if (action === "create-from-scratch") switchDocument("scratch");
    if (action === "undo") undo();
    if (action === "redo") redo();
    if (action === "reset") resetLocal();
    if (action === "import-draft") articlesImportInput?.click();
    if (action === "rename-title") toggleTitleRename();
    if (action === "insert-image") showAssetPicker();
    if (action === "insert-pattern") showPatternGallery();
    if (action === "find-related-links") showRelatedLinkFinder();
    if (action === "close-drawer") closeDrawer();
    const reviewDestinations = {
      issues: showIssuesDrawer,
      comments: openCommentsDrawer,
      activity: openActivityDrawer,
      "revision-compare": () => showRevisionCompare(event.target.closest("button")),
      "export-package": showExportPackage,
    };
    if (Object.hasOwn(reviewDestinations, action)) openReviewDestination(action, reviewDestinations[action]);
    if (action === "back-to-review") {
      const originAction = drawerReviewAction;
      closeDrawer();
      openReviewDialog();
      reviewDialog.querySelector(`[data-action="${originAction}"]`)?.focus();
    }
    if (action === "refresh-preview") refreshPreview();
    if (action === "edit-section") editPreviewSection(event.target.closest("[data-edit-section]")?.dataset.editSection);
    if (action === "review") {
      openReviewDialog();
    }
    if (action === "dismiss-mapping") mappingReceipt.hidden = true;
    if (action === "mark-ready") markReadyLocally();
    if (action === "derived-details") {
      articleSettings.hidden = !articleSettings.hidden;
      articleSettingsButton.setAttribute("aria-expanded", String(!articleSettings.hidden));
    }
    if (action === "curate-jump") {
      jumpCurator.hidden = !jumpCurator.hidden;
      event.target.setAttribute("aria-expanded", String(!jumpCurator.hidden));
      if (!jumpCurator.hidden) renderJumpCurator();
    }
    if (action === "managed-help") openManagedDialog(event.target.closest("[data-managed-content]"));
    if (action === "copy-context") copyContext();
  });

  document.querySelectorAll("[data-preview]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-preview]").forEach((item) => item.classList.remove("is-active"));
      button.classList.add("is-active");
      pageFrame.classList.toggle("is-narrow", button.dataset.preview === "narrow");
      hideSelectionToolbar();
      hideImageToolbar();
    });
  });

  document.querySelectorAll("[data-surface]").forEach((button) => {
    button.addEventListener("click", () => setSurface(button.dataset.surface));
  });

  reviewDialog.addEventListener("close", () => {
    reviewButton.setAttribute("aria-expanded", String(reviewDialog.open));
    updateHistoryButtons();
    // Native dialog focus restoration can run after openDrawer's timer. Transfer
    // focus at the close lifecycle boundary as well, without changing the draft.
    if (!reviewDialog.open && !drawer.hidden) drawer.querySelector("button:not([hidden]), input, textarea")?.focus();
  });

  articleSettings.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    articleSettings.hidden = true;
    articleSettingsButton.setAttribute("aria-expanded", "false");
    articleSettingsButton.focus();
  });

  selectionToolbar.addEventListener("mousedown", (event) => {
    if (event.target.closest("button")) event.preventDefault();
  });

  linkEditor.addEventListener("click", (event) => {
    const action = event.target.closest("[data-link-action]")?.dataset.linkAction;
    if (action === "cancel") closeLinkEditor();
    if (action === "apply") applyLinkChange();
    if (action === "remove") applyLinkChange({ remove: true });
  });

  linkDestination.addEventListener("input", () => {
    linkError.hidden = true;
    linkError.textContent = "";
    linkDestination.removeAttribute("aria-invalid");
  });

  linkEditor.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeLinkEditor();
    }
    if (event.key === "Enter" && event.target === linkDestination) {
      event.preventDefault();
      applyLinkChange();
    }
  });

  selectionToolbar.addEventListener("click", (event) => {
    const listAction = event.target.closest("[data-list-action]")?.dataset.listAction;
    if (listAction) {
      restoreSelection();
      adjustListLevel(selectedEditableRoot(), listAction === "indent" ? 1 : -1);
      return;
    }
    const button = event.target.closest("[data-command]");
    if (button) executeTextCommand(button.dataset.command);
    if (event.target.closest('[data-selection-action="comment"]')) openCommentsDrawer({ compose: true });
  });

  selectionToolbar.querySelector("[data-format-block]").addEventListener("change", (event) => {
    convertEditableBlock(event.target.value);
  });

  const toolbarScrollButtons = [...document.querySelectorAll("[data-toolbar-scroll]")];
  const writerToolsRail = writerToolbar.closest(".writer-rail--tools");
  let phoneToolbarPositioned = false;
  const syncToolbarScroll = () => {
    const visible = writerToolbar.clientWidth > 0;
    const overflow = mobileHeaderMedia.matches && visible
      && writerToolbar.scrollWidth > writerToolbar.clientWidth + 1;
    toolbarScrollButtons.forEach((button) => {
      button.hidden = !overflow;
      button.disabled = button.dataset.toolbarScroll === "back"
        ? writerToolbar.scrollLeft <= 1
        : writerToolbar.scrollLeft + writerToolbar.clientWidth >= writerToolbar.scrollWidth - 1;
    });
    if (mobileHeaderMedia.matches && visible && !phoneToolbarPositioned) {
      phoneToolbarPositioned = true;
      // Keep the existing DOM/keyboard order; start the phone strip at formatting.
      const styleGroup = writerStyle.closest("[data-toolbar-group]");
      writerToolbar.scrollLeft += styleGroup.getBoundingClientRect().left
        - writerToolbar.getBoundingClientRect().left - 8;
    }
    document.documentElement.style.setProperty("--writer-tools-h", `${writerToolsRail.offsetHeight}px`);
  };
  toolbarScrollButtons.forEach((button) => {
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      const direction = button.dataset.toolbarScroll === "back" ? -1 : 1;
      writerToolbar.scrollBy({ left: direction * writerToolbar.clientWidth * 0.75, behavior: "instant" });
    });
  });
  writerToolbar.addEventListener("scroll", syncToolbarScroll, { passive: true });
  new ResizeObserver(syncToolbarScroll).observe(writerToolsRail);
  mobileHeaderMedia.addEventListener("change", () => {
    phoneToolbarPositioned = false;
    if (!mobileHeaderMedia.matches) writerToolbar.scrollLeft = 0;
    syncToolbarScroll();
  });
  syncToolbarScroll();

  writerToolbar.addEventListener("mousedown", (event) => {
    if (event.target.closest("button")) event.preventDefault();
  });

  writerToolbar.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const currentControl = event.target.closest("button, select");
    if (!currentControl || !writerToolbar.contains(currentControl)) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const controls = [...writerToolbar.querySelectorAll("button:not(:disabled), select:not(:disabled)")];
    const currentIndex = controls.indexOf(currentControl);
    if (currentIndex < 0 || controls.length === 0) return;
    event.preventDefault();
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? controls.length - 1
        : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + controls.length) % controls.length;
    controls[nextIndex].focus({ preventScroll: true });
    controls[nextIndex].scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
  });

  writerToolbar.addEventListener("click", (event) => {
    const command = event.target.closest("[data-writer-command]")?.dataset.writerCommand;
    if (!command || !writerEditor) return;
    if (command === "bold") writerEditor.chain().focus().toggleBold().run();
    if (command === "italic") writerEditor.chain().focus().toggleItalic().run();
    if (command === "underline") writerEditor.chain().focus().toggleUnderline().run();
    if (command === "bullet-list") writerEditor.chain().focus().toggleBulletList().run();
    if (command === "ordered-list") writerEditor.chain().focus().toggleOrderedList().run();
    if (command === "link") openWriterLinkEditor();
    if (command === "clear-formatting") {
      writerEditor.chain().focus().command(({ tr }) => {
        closeHistory(tr);
        return true;
      }).unsetAllMarks().setParagraph().run();
    }
    if (command === "comment") openCommentsDrawer({ compose: true });
    updateWriterToolbar();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "k" || (!event.metaKey && !event.ctrlKey)) return;
    if (linkEditor.contains(event.target)) return;
    event.preventDefault();
    if (currentSurface === "write") openWriterLinkEditor();
  });

  writerStyle.addEventListener("change", (event) => {
    if (!writerEditor) return;
    const style = event.target.value;
    if (style === "heading-2") writerEditor.chain().focus().setHeading({ level: 2 }).run();
    else if (style === "heading-3") writerEditor.chain().focus().setHeading({ level: 3 }).run();
    else writerEditor.chain().focus().setParagraph().run();
    updateWriterToolbar();
  });


  imageToolbar.addEventListener("click", (event) => {
    const action = event.target.closest("[data-image-action]")?.dataset.imageAction;
    if (!action || !selectedImage) return;
    const figure = selectedImage;
    if (action === "replace") {
      showAssetPicker({ replace: figure });
      return;
    }
    if (action === "alt") {
      showLocalImageAltEditor(figure);
      return;
    }
    if (action === "layout") {
      showImageLayoutEditor(figure);
      return;
    }
    if (action === "adjust") {
      showImageAdjuster(figure);
      return;
    }
    if (action === "remove") {
      if (selectedImageSurface === "write") {
        selectWriterNode(writerEditor, figure, "assetBlock");
        writerEditor.chain().focus().deleteSelection().run();
        hideImageToolbar();
        updateIssues();
        showToast("Image removed");
        return;
      }
      const nextFocus = figure.previousElementSibling || figure.parentElement;
      figure.remove();
      hideImageToolbar();
      updateIssues();
      pushHistory();
      nextFocus?.focus?.();
      showToast("Removed the image locally. Undo is available.");
      return;
    }
  });

  drawerBody.addEventListener("click", (event) => {
    if (event.target.closest("[data-add-faq-entry]")) {
      const list = drawerBody.querySelector("[data-faq-entry-list]");
      const row = faqEntryRow({}, list?.children.length || 0);
      list?.append(row);
      renumberFaqEntries();
      row.querySelector("[data-macro-field]")?.focus();
      return;
    }
    const removeFaq = event.target.closest("[data-remove-faq-entry]");
    if (removeFaq) {
      const rows = [...drawerBody.querySelectorAll("[data-faq-entry]")];
      const removedRow = removeFaq.closest("[data-faq-entry]");
      const removedIndex = rows.indexOf(removedRow);
      if (rows.length > 1) removedRow?.remove();
      renumberFaqEntries();
      const remainingRows = [...drawerBody.querySelectorAll("[data-faq-entry]")];
      const focusRow = remainingRows[Math.min(Math.max(removedIndex, 0), remainingRows.length - 1)];
      const nextRemove = focusRow?.querySelector("[data-remove-faq-entry]");
      (nextRemove?.disabled ? focusRow?.querySelector("[data-macro-field]") : nextRemove)?.focus();
      return;
    }
    const updatePatternInstance = event.target.closest("[data-explicit-update-pattern]")?.dataset.explicitUpdatePattern;
    if (updatePatternInstance) {
      explicitlyUpdatePattern(updatePatternInstance);
      return;
    }
    if (event.target.closest("[data-local-receipt-download]")) {
      downloadLocalReceipt();
      return;
    }
    const relatedLinkId = event.target.closest("[data-related-link-insert]")?.dataset.relatedLinkInsert;
    if (relatedLinkId) {
      insertRelatedLink(relatedLinkId);
      return;
    }
    const revisionBaseline = event.target.closest("[data-revision-baseline]")?.dataset.revisionBaseline;
    if (revisionBaseline) {
      revisionBaselineSelection = revisionBaseline;
      renderRevisionCompare();
      drawerBody.querySelector(`[data-revision-baseline="${revisionBaselineSelection}"]`)?.focus();
      return;
    }
    if (event.target.closest("[data-revision-checkpoint]")) {
      if (saveRevisionCheckpoint()) renderRevisionCompare();
      return;
    }
    const assetInspect = event.target.closest("[data-asset-inspect]")?.dataset.assetInspect;
    if (assetInspect) {
      showAssetInspector(assetInspect);
      return;
    }
    const assetChoice = event.target.closest("[data-asset-choice]")?.dataset.assetChoice;
    if (assetChoice) chooseAsset(assetChoice);
    const patternChoice = event.target.closest("[data-pattern-choice]")?.dataset.patternChoice;
    if (patternChoice) {
      if (isMacroLibraryPattern(patternChoice)) {
        showPatternEditor(
          null,
          patternChoice,
          null,
          WRITER_PATTERN_INSERTION_ORIGINS.writerSectionGallery,
        );
      } else {
        insertPatternSection(patternChoice);
      }
    }
    if (event.target.closest("[data-pattern-back]")) showPatternGallery();
    if (event.target.closest("[data-add-pattern-step]")) {
      const list = drawerBody.querySelector("[data-pattern-step-list]");
      const row = stepRow();
      list?.append(row);
      refreshStepEditor();
      row.querySelector("textarea")?.focus();
    }
    const removeStep = event.target.closest("[data-remove-pattern-step]");
    if (removeStep) {
      removeStep.closest("[data-pattern-step-row]")?.remove();
      refreshStepEditor();
    }
    if (event.target.closest("[data-comment-add]")) addComment();
    if (event.target.closest("[data-activity-add]")) addActivityDecision();
    const activityCopy = event.target.closest("[data-activity-copy]")?.dataset.activityCopy;
    if (activityCopy) copyActivityContext(activityCopy);
    if (event.target.closest("[data-comment-cancel]")) {
      composeComment = false;
      pendingCommentContext = null;
      renderCommentsDrawer();
    }
    const commentResolve = event.target.closest("[data-comment-resolve]")?.dataset.commentResolve;
    if (commentResolve) setCommentStatus(commentResolve, "resolved");
    const commentReopen = event.target.closest("[data-comment-reopen]")?.dataset.commentReopen;
    if (commentReopen) setCommentStatus(commentReopen, "open");
    const suggestionAction = event.target.closest("[data-suggestion-action]")?.dataset.suggestionAction;
    if (suggestionAction) applySuggestion(suggestionAction);
    if (event.target.closest("[data-drawer-cancel]")) closeDrawer();
    if (event.target.closest("[data-apply-pattern]")) applyPattern();
    if (event.target.closest("[data-package-download]")) downloadArticlePackage();
    const imageHandoffDownload = event.target.closest("[data-image-handoff-download]");
    if (imageHandoffDownload) void prepareImageHandoff(imageHandoffDownload);
  });

  assetInspectorUse?.addEventListener("click", () => {
    const assetId = inspectedAssetId;
    assetInspector?.close();
    if (assetId) chooseAsset(assetId);
  });

  assetAltProposal?.addEventListener("click", async () => {
    const asset = assetById(inspectedAssetId);
    if (!asset || asset.localStaged) return;
    const proposal = [
      "Image alt proposal for human review",
      `Asset ID: ${asset.id}`,
      `Filename: ${asset.filename || "unavailable"}`,
      `Source alt: ${asset.alt || "missing"}`,
      "Proposed alt: [describe this image in its article context]",
    ].join("\n");
    showToast(await clipboardWrite(proposal) ? "Alt proposal copied for human review." : "Could not copy the alt proposal.");
  });

  assetInspector?.addEventListener("close", () => {
    inspectedAssetId = null;
  });

  jumpCuratorRows.addEventListener("input", (event) => {
    const row = event.target.closest("[data-anchor]");
    if (!row) return;
    const heading = canvas.querySelector(`[data-stable-anchor="${CSS.escape(row.dataset.anchor)}"]`);
    if (!heading) return;
    if (event.target.type === "checkbox") heading.dataset.jumpInclude = event.target.checked ? "true" : "false";
    if (event.target.type === "text") heading.dataset.jumpLabel = event.target.value;
    updateJumpLinks();
    scheduleHistory();
  });

  writerOutlineLinks?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-writer-heading-index]");
    if (!button || !writerEditor) return;
    const heading = writerMount.querySelectorAll(".ProseMirror h2, .ProseMirror h3")[Number(button.dataset.writerHeadingIndex)];
    if (!heading) return;
    const position = writerEditor.view.posAtDOM(heading, 0) + 1;
    heading.scrollIntoView({ block: "center", behavior: "smooth" });
    writerEditor.chain().focus().setTextSelection(position).run();
  });

  canvas.addEventListener("focusin", (event) => {
    const editable = event.target.closest('[contenteditable="true"]');
    if (editable) lastFocusedEditable = editable;
  });

  const beginImageResize = (event) => {
    const handle = event.target.closest("[data-resize-handle]");
    if (!handle) return;
    event.preventDefault();
    const figure = handle.closest("[data-image-block]");
    const container = figure?.closest(".section-content, .article-canvas, .writer-document__body");
    if (!figure || !container) return;
    selectImage(figure);
    resizeSession = {
      figure,
      containerRect: container.getBoundingClientRect(),
      startWidth: Number(figure.dataset.imageWidth || 50),
      writer: writerMount.contains(figure),
      instanceId: figure.dataset.instanceId || null,
    };
    handle.setPointerCapture?.(event.pointerId);
    figure.classList.add("is-resizing");
  };

  canvas.addEventListener("pointerdown", beginImageResize);
  writerMount.addEventListener("pointerdown", beginImageResize);

  window.addEventListener("pointermove", (event) => {
    if (!resizeSession) return;
    const rawPercent = ((event.clientX - resizeSession.containerRect.left) / resizeSession.containerRect.width) * 100;
    setImageWidth(resizeSession.figure, rawPercent, { commit: false });
    repositionSelectedImageToolbar();
  });

  window.addEventListener("pointerup", () => {
    if (!resizeSession) return;
    const { figure, startWidth, writer, instanceId } = resizeSession;
    figure.classList.remove("is-resizing");
    resizeSession = null;
    if (writer) {
      const updated = instanceId
        ? writerMount.querySelector(`[data-instance-id="${CSS.escape(instanceId)}"]`)
        : null;
      if (updated) selectImage(updated);
      return;
    }
    if (Number(figure.dataset.imageWidth) !== startWidth) pushHistory();
    selectImage(figure);
  });

  canvas.addEventListener("input", (event) => {
    if (!event.target.closest('[contenteditable="true"]')) return;
    normalizeListItems();
    assignStableAnchors();
    updateJumpLinks();
    updateIssues();
    scheduleHistory();
  });

  canvas.addEventListener("keydown", (event) => {
    const resizeHandle = event.target.closest("[data-resize-handle]");
    if (resizeHandle && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
      event.preventDefault();
      const figure = resizeHandle.closest("[data-image-block]");
      const currentIndex = imageWidths.indexOf(Number(figure.dataset.imageWidth || 50));
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const nextIndex = Math.min(imageWidths.length - 1, Math.max(0, currentIndex + direction));
      setImageWidth(figure, imageWidths[nextIndex]);
      showToast(`Image width set to ${imageWidths[nextIndex]}%.`);
      return;
    }
    const item = event.target.closest('p[data-list-kind]');
    if (!item) return;
    if (event.key === "Tab") {
      event.preventDefault();
      adjustListLevel(item, event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (!item.contains(range.commonAncestorContainer)) return;
      event.preventDefault();
      splitListItem(item, range);
    }
  });

  writerMount.addEventListener("keydown", (event) => {
    const resizeHandle = event.target.closest("[data-resize-handle]");
    const selectedAsset = selectedWriterNode(writerEditor);
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    if (!resizeHandle && selectedAsset?.type.name !== "assetBlock") return;
    event.preventDefault();
    const figure = resizeHandle?.closest("[data-image-block]")
      || writerMount.querySelector(`[data-instance-id="${CSS.escape(selectedAsset.attrs.instanceId)}"]`);
    if (!figure) return;
    const currentIndex = imageWidths.indexOf(Number(figure.dataset.imageWidth || 50));
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = Math.min(imageWidths.length - 1, Math.max(0, currentIndex + direction));
    setImageWidth(figure, imageWidths[nextIndex]);
    showToast(`Image width set to ${imageWidths[nextIndex]}%.`);
  }, true);

  canvas.addEventListener("paste", (event) => {
    if (!event.target.closest('[contenteditable="true"]')) return;
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") || "";
    document.execCommand("insertText", false, text);
    showToast("Formatting removed on paste");
  });

  canvas.addEventListener("click", (event) => {
    if (currentSurface === "preview") {
      const link = event.target.closest("a");
      if (link) {
        const rawHref = link.getAttribute("href") || "";
        const targetGuide = guides.find((g) => link.href === location.origin + appRoute(g.path) || rawHref === g.path);
        if (!targetGuide) {
          event.preventDefault();
        } else if (appBasePath && rawHref === targetGuide.path) {
          event.preventDefault();
          window.open(appRoute(targetGuide.path), "_blank", "noopener,noreferrer");
        }
      }
      const managedHelp = event.target.closest('[data-action="managed-help"]');
      if (managedHelp) openManagedDialog(managedHelp.closest("[data-managed-content]"));
      return;
    }
    const editableLink = event.target.closest("a");
    if (editableLink?.closest('[contenteditable="true"]')) {
      event.preventDefault();
      const editable = editableLink.closest('[contenteditable="true"]');
      const range = document.createRange();
      range.selectNodeContents(editableLink);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      savedSelectionRange = range.cloneRange();
      lastFocusedEditable = editable;
      openReviewLinkEditor();
      return;
    }
    const figure = event.target.closest("[data-image-block]");
    if (figure) {
      selectImage(figure);
      return;
    }
    const editPattern = event.target.closest("[data-edit-pattern]");
    if (editPattern) {
      showPatternEditor(editPattern.closest("[data-pattern]"));
      return;
    }
    const managedHelp = event.target.closest('[data-action="managed-help"]');
    if (managedHelp) {
      openManagedDialog(managedHelp.closest("[data-managed-content]"));
      return;
    }
    const move = event.target.closest("[data-move-section]");
    if (move) {
      sectionMove(move.closest(".article-section"), move.dataset.moveSection);
    }
  });

  const markInlinePatternDirty = () => {
    markDraft();
    scheduleAutoSave();
  };

  writerMount.addEventListener("mousedown", (event) => {
    const field = event.target.closest("[data-pattern-inline-field]");
    if (!field) return;
    event.stopPropagation();
    field.focus({ preventScroll: true });
  }, true);

  const syncWriterExpandableAnswerLabel = (details) => {
    const block = details?.closest('[data-af-pattern][data-pattern="expandable-answer"]');
    const summary = details?.querySelector(":scope > summary");
    if (!block || !summary) return;
    const insertedVersion = Number(block.dataset.patternDefinitionVersion);
    const definition = (insertedVersion && macroDefinitionAtVersion("expandable-answer", insertedVersion))
      || patternDefinition("expandable-answer");
    summary.textContent = details.open
      ? definition?.structure?.behavior?.collapseButtonCopy || "Click to collapse"
      : definition?.structure?.behavior?.expandButtonCopy || "Click to expand";
  };

  writerMount.addEventListener("input", (event) => {
    if (!event.target.closest("[data-pattern-inline-field]")) return;
    markInlinePatternDirty();
  }, true);

  writerMount.addEventListener("focusout", (event) => {
    const field = event.target.closest("[data-pattern-inline-field]");
    if (!field) return;
    const block = field.closest("[data-af-pattern]");
    if (!block || (event.relatedTarget && block.contains(event.relatedTarget))) return;
    updateInlinePattern(block);
  }, true);

  writerMount.addEventListener("keydown", (event) => {
    const expandableSummary = event.target.closest('[data-af-pattern][data-pattern="expandable-answer"] details > summary');
    if (expandableSummary && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      const details = expandableSummary.closest("details");
      details.open = !details.open;
      syncWriterExpandableAnswerLabel(details);
      return;
    }
    const field = event.target.closest("[data-pattern-inline-field]");
    if (!field) return;
    if (event.key === "Enter") {
      event.preventDefault();
      field.blur();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      field.blur();
    }
  }, true);

  writerMount.addEventListener("paste", (event) => {
    if (!event.target.closest("[data-pattern-inline-field]")) return;
    event.preventDefault();
    const text = (event.clipboardData?.getData("text/plain") || "").replace(/\s+/g, " ");
    document.execCommand("insertText", false, text);
  }, true);

  writerMount.addEventListener("click", (event) => {
    const expandableSummary = event.target.closest('[data-af-pattern][data-pattern="expandable-answer"] details > summary');
    if (expandableSummary) {
      const details = expandableSummary.closest("details");
      requestAnimationFrame(() => syncWriterExpandableAnswerLabel(details));
    }
    const writerLink = event.target.closest("a");
    if (writerLink) {
      event.preventDefault();
      try {
        const from = writerEditor.view.posAtDOM(writerLink, 0);
        const to = writerEditor.view.posAtDOM(writerLink, writerLink.childNodes.length);
        writerEditor.commands.setTextSelection({ from, to });
      } catch {
        // The current editor selection remains the fallback context.
      }
      openWriterLinkEditor();
      return;
    }
    const figure = event.target.closest("[data-image-block]");
    if (figure) {
      selectImage(figure);
      return;
    }
    const directBlock = event.target.closest("[data-af-pattern]");
    if (directBlock) {
      const type = directBlock.dataset.patternType || directBlock.dataset.pattern;
      const summaryField = event.target.closest("summary [data-pattern-inline-field]");
      if (summaryField) {
        event.preventDefault();
        summaryField.focus();
        return;
      }
      if (event.target.closest("[data-pattern-add-summary]")) {
        event.preventDefault();
        if (updateInlinePatternData(directBlock, (data) => ({
          ...data,
          summaryCards: [...(data.summaryCards || []), { heading: "", body: "", assetId: "" }].slice(0, 2),
        }), '[data-pattern-summary-card]:nth-child(2) [data-pattern-inline-field="summary-heading"]')) showToast("Summary added");
        return;
      }
      const removeSummary = event.target.closest("[data-pattern-remove-summary]");
      if (removeSummary) {
        event.preventDefault();
        const index = Number(removeSummary.dataset.patternRemoveSummary);
        if (updateInlinePatternData(directBlock, (data) => ({
          ...data,
          summaryCards: (data.summaryCards || []).filter((_, itemIndex) => itemIndex !== index),
        }), '[data-pattern-summary-card] [data-pattern-inline-field="summary-heading"]')) showToast("Summary removed");
        return;
      }
      if (event.target.closest("[data-pattern-add-step]")) {
        event.preventDefault();
        const stepCount = directBlock.querySelectorAll("[data-pattern-step]").length;
        if (type === "summary-with-steps" && stepCount >= 10) return;
        if (updateInlinePatternData(directBlock, (data) => ({
          ...data,
          steps: [...(data.steps || []), { instruction: "", assetId: "" }],
        }), `[data-pattern-step]:nth-child(${stepCount + 1}) [data-pattern-inline-field="step-instruction"]`)) showToast("Step added");
        return;
      }
      const removeStep = event.target.closest("[data-pattern-remove-step]");
      if (removeStep) {
        event.preventDefault();
        if (type === "summary-with-steps" && directBlock.querySelectorAll("[data-pattern-step]").length <= 2) return;
        const index = Number(removeStep.dataset.patternRemoveStep);
        if (updateInlinePatternData(directBlock, (data) => ({
          ...data,
          steps: (data.steps || []).filter((_, itemIndex) => itemIndex !== index),
        }), '[data-pattern-step] [data-pattern-inline-field="step-instruction"]')) showToast("Step removed");
        return;
      }
      const variant = event.target.closest("[data-pattern-variant]")?.dataset.patternVariant;
      if (variant && type === "expandable-detail") {
        event.preventDefault();
        const focusSelector = variant === "how-why"
          ? '[data-pattern-inline-field="detail-purpose"]'
          : '[data-pattern-inline-field="detail-body"]';
        if (updateInlinePatternData(directBlock, (data) => ({ ...data, variant }), focusSelector)) {
          showToast(variant === "how-why" ? "How & why layout selected" : "Basic layout selected");
        }
        return;
      }
      const media = event.target.closest("[data-pattern-inline-media]");
      if (media) {
        event.preventDefault();
        const instanceId = directBlock.dataset.instanceId;
        const kind = media.dataset.patternInlineMedia;
        const index = Number(media.dataset.patternIndex);
        updateInlinePattern(directBlock);
        showAssetPicker({ patternTarget: { instanceId, kind, index } });
        return;
      }
    }
    const editPattern = event.target.closest("[data-edit-pattern]");
    if (editPattern) {
      const block = editPattern.closest("[data-af-pattern]");
      selectWriterNode(writerEditor, block, "patternBlock");
      showPatternEditor(block);
    }
  });

  canvas.addEventListener("dragstart", (event) => {
    if (currentSurface === "preview") {
      event.preventDefault();
      return;
    }
    const handle = event.target.closest(".drag-handle");
    if (!handle) return;
    draggedSection = handle.closest(".article-section");
    if (!draggedSection) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedSection.dataset.sectionId || "section");
    draggedSection.classList.add("is-dragging");
    draggedSection.querySelector(".section-drag-summary").hidden = false;
    canvas.classList.add("is-drag-active");
  });

  canvas.addEventListener("dragover", (event) => {
    const zone = event.target.closest(".section-drop-zone");
    if (!zone || !draggedSection) return;
    event.preventDefault();
    canvas.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
    zone.classList.add("is-drop-target");
    event.dataTransfer.dropEffect = "move";
  });

  canvas.addEventListener("drop", (event) => {
    const zone = event.target.closest(".section-drop-zone");
    if (!zone || !draggedSection) return;
    event.preventDefault();
    const moved = moveSectionPairBefore(draggedSection, zone);
    const movedSection = draggedSection;
    cleanupDrag();
    if (moved) finishSectionMove(movedSection);
  });

  canvas.addEventListener("dragend", cleanupDrag);

  writerSurface?.addEventListener("dragover", (event) => {
    if (!writerLocalImageDragHasFiles(event.dataTransfer) && !writerLocalAssetDragActive(event.dataTransfer)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    clearWriterFileDropTargets();
    const target = resolveWriterImageDropTarget(event);
    if (target.figure) target.figure.classList.add("is-file-drop-target");
  }, true);
  writerSurface?.addEventListener("dragleave", (event) => {
    if (!(event.relatedTarget instanceof Node) || !writerSurface.contains(event.relatedTarget)) {
      clearWriterFileDropTargets();
    }
  });
  writerSurface?.addEventListener("drop", (event) => {
    if (!writerLocalImageDragHasFiles(event.dataTransfer) && !writerLocalAssetDragActive(event.dataTransfer) && !event.dataTransfer?.files?.length) {
      return;
    }
    event.preventDefault();
    void handleLocalImageDrop(event, writerEditor);
  }, true);

  managedDialog.addEventListener("close", () => {
    lastManagedElement?.focus?.();
  });

  const repositionSelectedImageToolbar = () => {
    if (!selectedImage || imageToolbar.hidden || !document.body.contains(selectedImage)) return;
    const rect = selectedImage.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
      hideImageToolbar();
      return;
    }
    placeFloatingToolbar(imageToolbar, rect);
  };

  window.addEventListener("scroll", () => {
    hideSelectionToolbar();
    repositionSelectedImageToolbar();
  }, { passive: true });

  window.addEventListener("pagehide", flushAutoSave);

  window.addEventListener("resize", () => {
    hideSelectionToolbar();
    repositionSelectedImageToolbar();
  });

  renderChangelog();
  hydrateAssets();
  migrateNativeLists();
  migrateLegacyNumberedSteps();
  normalizeListItems();
  assignStableAnchors();
  initialHTML = currentHTML();
  savedHTML = initialHTML;
  writerInitialContent = reviewCanvasToWriterHTML(canvas, assetById);
  mountWriter(writerInitialContent);
  writerInitialJSON = writerJSON();
  ensureRevisionBaseline(
    currentDocumentId,
    JSON.parse(writerInitialJSON),
    articleConfigs[currentDocumentId].title,
  );
  loadSavedDraft();
  migrateNativeLists();
  migrateLegacyNumberedSteps();
  normalizeListItems();
  hydrateAssets();
  assignStableAnchors();
  if (hasSavedDraft) {
    savedHTML = currentHTML();
    savedWorkflowJSON = workflowJSON();
  }
  let storedWriterContent = null;
  try {
    const storedWriter = demoStorage?.getItem(writerStorageKey(currentDocumentId));
    if (storedWriter) storedWriterContent = readStoredWriterDocument(currentDocumentId, storedWriter);
  } catch {
    // The normalized review fixture remains available.
  }
  mountWriter(storedWriterContent || (hasSavedDraft ? reviewCanvasToWriterHTML(canvas, assetById) : writerInitialContent));
  writerHasSavedDraft = Boolean(storedWriterContent || hasSavedDraft);
  writerSavedJSON = writerHasSavedDraft ? writerJSON() : writerInitialJSON;
  let writerHydration = Promise.resolve();
  if (storedWriterContent) {
    writerHydration = hydrateLocalWriterDocument(storedWriterContent).then((hydrated) => {
      mountWriter(hydrated);
      writerSavedJSON = writerJSON();
      updateWriterStats();
      updateIssues();
      updateSaveState();
    });
  }
  lastMappedReviewHTML = "";
  lastPreviewFingerprint = "";
  lastPreviewStats = "";
  lastPreviewTitle = "";
  lockPreviewSubtree(canvas);
  updateJumpLinks();
  updateIssues();
  history = [snapshot()];
  historyIndex = 0;
  updateHistoryButtons();
  updateSaveState();
  const writerTopbar = document.querySelector("[data-writer-topbar]");
  const syncTopbarVisibleHeight = () => {
    if (!writerTopbar) return;
    const bottom = Math.max(0, Math.round(writerTopbar.getBoundingClientRect().bottom));
    document.documentElement.style.setProperty("--topbar-visible-h", `${bottom}px`);
  };
  syncTopbarVisibleHeight();
  window.addEventListener("scroll", syncTopbarVisibleHeight, { passive: true });
  window.addEventListener("resize", syncTopbarVisibleHeight, { passive: true });
  document.querySelector('[data-action="dismiss-banner"]')?.addEventListener("click", (event) => {
    event.currentTarget.closest("[data-preservation-banner]")?.setAttribute("hidden", "");
    syncTopbarVisibleHeight();
  });
  updateReviewUI();
  updateArticleChrome(currentDocumentId);
  showSurface("write");
  captureDocumentState();
  // Restore the requested document before a launch action reads or changes it.
  // Initial local-image hydration must finish before switching document slots.
  void writerHydration.then(async () => {
    const routeGuide = guides.find(g => g.path === stripAppBase(location.pathname));
    if (routeGuide) launchQuery.set("draft", routeGuide.id);
    const hasDraftTarget = launchQuery.has("draft");
    if (hasDraftTarget) {
      const requestedDraft = launchQuery.get("draft");
      const documentId = ({
        existing: "existing",
        template: "new",
        blank: "scratch",
      })[requestedDraft] || (templateDocument(requestedDraft) ? requestedDraft : routeGuide?.id);
      if (runtimeMode !== WRITER_RUNTIME_MODES.demo || !documentId) {
        openArticlesDialog();
        return;
      }
      await switchDocument(documentId, { hydrateWriter: true });
    }
    if (launchQuery.get("surface") === "preview") refreshPreview();
    if (!hasDraftTarget) {
      if (launchQuery.get("entry") === "articles") openArticlesDialog();
      if (launchQuery.get("tool") === "starters") openArticlesDialog();
    }
    if (launchQuery.get("tool") === "section-editor") {
      const section = WRITER_SECTION_GALLERY_DEFINITIONS.find(
        (definition) => definition.type === launchQuery.get("section"),
      );
      if (section) {
        showPatternEditor(null, section.type, null, WRITER_PATTERN_INSERTION_ORIGINS.writerSectionGallery);
      } else {
        showPatternGallery();
      }
    }
    if (launchQuery.get("tool") === "review") openReviewDialog();
    if (launchQuery.get("tool") === "assets") showAssetPicker();
    if (launchQuery.get("tool") === "issues") showIssuesDrawer();
    if (launchQuery.get("tool") === "package") showExportPackage();
    if (launchQuery.get("tool") === "activity") openActivityDrawer();
    if (launchQuery.get("tool") === "revision-compare") showRevisionCompare();
    if (launchQuery.get("tool") === "related-links") showRelatedLinkFinder();
  });
})();
