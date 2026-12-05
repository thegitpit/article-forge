import { articlePlainText, canonicalJSONString, contentFingerprint, safeLinkDestination } from "./article-package.js";

export const ARTICLE_FORGE_ARTICLE_HEALTH_VERSION = "article-forge-article-health.v3";
const definitions = [
  ["identity", "Article identity", "title_missing,article_empty,title_overlong,article_no_sections,article_trailing_empty_units"],
  ["structure", "Heading structure", "heading_empty,heading_level_unsupported,heading_starts_at_h3,heading_skips_level,heading_duplicate_text,heading_section_empty"],
  ["content", "Content", "content_unsupported_node,content_unsupported_mark,content_empty_callout,content_steps_empty,content_steps_malformed,content_empty_list_item,content_empty_paragraph_run,template_guidance_unreplaced"],
  ["links", "Links", "link_destination_missing,link_destination_unsafe,link_fragment_unresolved,link_internal_route_missing,link_internal_route_unverifiable,link_anchor_text_empty,link_authority_absent,link_status_unverifiable"],
  ["media", "Images", "image_alt_missing,image_asset_identity_missing,image_layout_unsupported,image_alt_diverges_from_catalog,image_asset_unknown,image_asset_local_only,image_alt_placeholder,image_alt_overlong"],
  ["mapping", "Mapping", "mapping_pattern_contract_pending,mapping_pattern_validation,mapping_pattern_definition_stale,mapping_callout_kind_unsupported,mapping_receipt_incomplete"],
  ["protected", "Protected content", "protected_identity_missing,protected_identity_duplicate,protected_source_drift,protected_integrity_unchecked"],
  ["preview", "Preview", "preview_stale,preview_never_built"],
  ["draft", "Draft", "draft_marked_ready_with_blockers,draft_unsaved_changes,draft_storage_unavailable"],
  ["editorial", "Editorial guidance", "answer-first,key-takeaways,question-headings,richer-body-blocks,media-proof,relative-link-handoff"],
];
export const ARTICLE_HEALTH_GROUP_IDS = Object.freeze(definitions.map(([id]) => id));
export const ARTICLE_HEALTH_CHECK_IDS = Object.freeze(definitions.flatMap(([, , ids]) => ids.split(",")));
export const EDITORIAL_HEALTH_CHECK_IDS = Object.freeze([
  "answer-first",
  "key-takeaways",
  "question-headings",
  "richer-body-blocks",
  "media-proof",
  "relative-link-handoff",
]);
export const ARTICLE_HEALTH_SEVERITIES = Object.freeze(["blocker", "warning", "suggestion"]);
const groupFor = Object.fromEntries(definitions.flatMap(([group, , ids]) => ids.split(",").map((id) => [id, group])));
const editorialSuggestionChecks = new Set(EDITORIAL_HEALTH_CHECK_IDS);
const inheritedChecks = {
  missing_article_title: "title_missing", empty_heading: "heading_empty",
  unsupported_rich_text_node: "content_unsupported_node", unsupported_body_text: "content_unsupported_node",
  unsupported_mark: "content_unsupported_mark", empty_callout: "content_empty_callout",
  empty_structured_steps: "content_steps_empty", invalid_structured_step: "content_steps_malformed",
  ambiguous_step_instruction: "content_steps_malformed", ambiguous_step_images: "content_steps_malformed",
  unsupported_step_content: "content_steps_malformed", duplicate_nested_identity: "content_steps_malformed",
  invalid_link: "link_destination_missing", unsafe_link_destination: "link_destination_unsafe",
  missing_asset_alt_text: "image_alt_missing", missing_asset_identity: "image_asset_identity_missing",
  unsupported_image_width: "image_layout_unsupported", unsupported_image_wrap: "image_layout_unsupported",
  unsupported_image_crop: "image_layout_unsupported", unsupported_image_focal_point: "image_layout_unsupported",
  summary_card_contract_pending: "mapping_pattern_contract_pending", summary_with_steps_contract_pending: "mapping_pattern_contract_pending",
  expandable_steps_contract_pending: "mapping_pattern_contract_pending", expandable_detail_contract_pending: "mapping_pattern_contract_pending",
  unsupported_pattern_type: "mapping_pattern_contract_pending", unsupported_callout_kind: "mapping_callout_kind_unsupported",
  invalid_macro_value: "mapping_pattern_validation",
  howto_required_field_empty: "mapping_pattern_validation",
  howto_step_count_out_of_bounds: "mapping_pattern_validation",
  howto_structure_mismatch: "mapping_pattern_validation",
  howto_locked_value_mismatch: "mapping_pattern_validation",
  incomplete_mapping_receipt: "mapping_receipt_incomplete", missing_managed_identity: "protected_identity_missing",
  protected_source_drift: "protected_source_drift", protected_integrity_unchecked: "protected_integrity_unchecked",
};
const normalized = (value) => String(value || "").replace(/\s+/gu, " ").trim();
const pathFor = (index) => `doc.content[${index}]`;
const codepointCompare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const counts = () => ({ blocker: 0, warning: 0, suggestion: 0 });

// Also used at serialization: unknown information must never acquire gate authority.
export const assertArticleHealthFinding = (finding) => {
  if (finding.confidence === "unverifiable" && finding.severity === "blocker") {
    throw new TypeError("An unverifiable finding cannot block readiness");
  }
  if (editorialSuggestionChecks.has(finding.check_id)
    && (finding.severity !== "suggestion" || finding.confidence !== "heuristic")) {
    throw new TypeError("An editorial guidance finding cannot block readiness");
  }
};

const wordsIn = (text) => normalized(text).split(" ").filter(Boolean).length;
const QUESTION_HEADING = /^(?:how|what|why|when|where|which|who|can|should|do|does|is|are|will)\b/iu;
const GENERIC_IMAGE_ALT = /^(?:screenshot|image|photo|picture|diagram|graphic|img|media|untitled)$/iu;
const ANSWER_FIRST_WORD_LIMIT = 100;
const KEY_TAKEAWAY_WORD_MINIMUM = 180;
const SHORT_FRAGMENT_WORD_LIMIT = 15;
const FRAGMENT_RUN_MINIMUM = 4;
const MEDIA_PROOF_ALT_WORDS = 3;
const MEDIA_PROOF_NEARBY_WORDS = 8;
const isQuestionHeading = (text) => text.endsWith("?") || QUESTION_HEADING.test(text);
const absoluteLocalHref = (href) => {
  try { return new URL(href).origin === globalThis.location?.origin; }
  catch { return false; }
};

// Editorial suggestions never block review.
const assessEditorialGuidance = (content, nodes) => {
  const textOf = (node) => normalized(articlePlainText(node));
  const meaningful = content
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => textOf(node) || ["heading", "assetBlock", "patternBlock", "bulletList", "orderedList"].includes(node.type));
  const h2s = content
    .map((node, index) => ({ node, index, text: textOf(node) }))
    .filter(({ node, text }) => node.type === "heading" && Number(node.attrs?.level) === 2 && text);
  const totalWords = content.reduce((sum, node) => sum + wordsIn(articlePlainText(node)), 0);
  const nonEmptyParagraphs = content.filter((node) => node.type === "paragraph" && textOf(node));
  const findings = [];
  const suggest = (checkId, path, detail, title) => findings.push({ checkId, path, detail, title });
  if (meaningful.length) {
    const headingIndex = content.findIndex((node) => node.type === "heading" && textOf(node));
    const wordsBeforeHeading = (headingIndex === -1 ? content : content.slice(0, headingIndex))
      .reduce((sum, node) => sum + wordsIn(articlePlainText(node)), 0);
    if (meaningful[0].node.type === "heading") {
      suggest("answer-first", pathFor(meaningful[0].index), "Open with the direct answer before the first section heading.", "Answer first");
    } else if (wordsBeforeHeading > ANSWER_FIRST_WORD_LIMIT) {
      const leadIndex = content.findIndex((node) => wordsIn(articlePlainText(node)) > 0);
      suggest("answer-first", pathFor(leadIndex === -1 ? meaningful[0].index : leadIndex), "The opening is longer than a short skim. Lead with the direct answer, then add setup or background.", "Answer first");
    }
  }
  const hasQuickAnswer = content.some((node) => (
    (node.type === "patternBlock" && node.attrs?.patternType === "quick-answer")
    || (node.type === "heading" && /key takeaways|quick answer/iu.test(textOf(node)))
  ));
  const openingLimit = h2s[1]?.index ?? content.length;
  const hasOpeningList = content.slice(0, openingLimit).some((node) => node.type === "bulletList");
  if ((h2s.length >= 2 || totalWords >= KEY_TAKEAWAY_WORD_MINIMUM) && !hasQuickAnswer && !hasOpeningList) {
    const target = h2s[0]?.index ?? meaningful[0]?.index ?? -1;
    suggest("key-takeaways", target >= 0 ? pathFor(target) : "document.value.content", "Add a short top summary when the article has decisions, risks, or more than one next step.", "Key takeaways");
  }
  if (h2s.length && h2s.filter(({ text }) => isQuestionHeading(text)).length * 2 < h2s.length) {
    const missed = h2s.find(({ text }) => !isQuestionHeading(text));
    suggest("question-headings", pathFor(missed.index), "Phrase major headings as the questions readers ask. This heading does not read as a question.", "Question headings");
  }
  if (nonEmptyParagraphs.length >= FRAGMENT_RUN_MINIMUM) {
    let run = 0;
    let runStart = 0;
    for (let index = 0; index < content.length; index++) {
      const node = content[index];
      const count = wordsIn(articlePlainText(node));
      if (node.type === "paragraph" && count > 0 && count < SHORT_FRAGMENT_WORD_LIMIT) {
        if (run === 0) runStart = index;
        run += 1;
        if (run >= FRAGMENT_RUN_MINIMUM) {
          suggest("richer-body-blocks", pathFor(runStart), "Several short paragraphs in a row read as separate fragments. Use one richer body section before stacking more blocks.", "Fewer richer blocks");
          break;
        }
      } else if (node.type !== "paragraph" || count >= SHORT_FRAGMENT_WORD_LIMIT) {
        run = 0;
      }
    }
  }
  for (const [path, info] of nodes) {
    if (info.node.type !== "assetBlock") continue;
    const alt = normalized(info.node.attrs?.alt);
    if (!alt) continue;
    const position = info.position ?? 0;
    let start = position;
    while (start > 0 && content[start - 1]?.type !== "heading") start -= 1;
    let end = position + 1;
    while (end < content.length && content[end]?.type !== "heading") end += 1;
    let nearby = 0;
    for (let index = start; index < end; index++) {
      if (content[index]?.type === "assetBlock") continue;
      nearby += wordsIn(articlePlainText(content[index]));
    }
    if (GENERIC_IMAGE_ALT.test(alt) || (wordsIn(alt) < MEDIA_PROOF_ALT_WORDS && nearby < MEDIA_PROOF_NEARBY_WORDS)) {
      suggest("media-proof", path, "Add a screenshot or demo only when it proves a task step or product state, with specific alt text and nearby explanation.", "Media earns space");
      break;
    }
  }
  for (const [path, info] of nodes) {
    const marks = info.node.marks || [];
    for (let markIndex = 0; markIndex < marks.length; markIndex++) {
      const mark = marks[markIndex];
      if (mark.type !== "link" || !absoluteLocalHref(String(mark.attrs?.href || ""))) continue;
      suggest("relative-link-handoff", `${path}.marks[${markIndex}]`, "Use a relative Help Center path for this internal link before the article is staged.", "Clean handoff");
      return {
        findings,
        eligible: editorialEligibility({ meaningful, h2s, totalWords, nonEmptyParagraphs, nodes }),
      };
    }
  }
  return {
    findings,
    eligible: editorialEligibility({ meaningful, h2s, totalWords, nonEmptyParagraphs, nodes }),
  };
};

const editorialEligibility = ({ meaningful, h2s, totalWords, nonEmptyParagraphs, nodes }) => ({
  "answer-first": meaningful.length > 0,
  "key-takeaways": h2s.length >= 2 || totalWords >= KEY_TAKEAWAY_WORD_MINIMUM,
  "question-headings": h2s.length > 0,
  "richer-body-blocks": nonEmptyParagraphs.length >= FRAGMENT_RUN_MINIMUM,
  "media-proof": [...nodes.values()].some(({ node }) => node.type === "assetBlock"),
  "relative-link-handoff": [...nodes.values()].some(({ node }) => (node.marks || []).some((mark) => mark.type === "link")),
});

export const compileArticleHealth = ({ articlePackage, previewState, draftState, linkAuthority = { kind: "none" }, assetIndex, revisionSignals, unavailableReason = null } = {}) => {
  const unavailable = unavailableReason || (!articlePackage?.document?.value || !articlePackage?.review || !articlePackage?.mapping_receipt ? "package_unavailable" : null);
  const content = articlePackage?.document?.value?.content || [];
  const findings = [];
  const unknown = new Map();
  let editorialEligible = Object.fromEntries(EDITORIAL_HEALTH_CHECK_IDS.map((id) => [id, false]));
  const anchors = new Map();
  const nodes = new Map();
  let sectionAnchor = null;
  const usedAnchors = new Set(content.filter((n) => n.type === "heading").map((n) => n.attrs?.stableAnchor).filter(Boolean));
  let suffix = 1;
  content.forEach((node, position) => {
    if (node.type === "heading") {
      const candidate = articlePlainText(node).toLowerCase().trim().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "section";
      let anchor = node.attrs?.stableAnchor || candidate;
      if (!node.attrs?.stableAnchor) {
        while (usedAnchors.has(anchor)) anchor = `${candidate}-${suffix++}`;
        usedAnchors.add(anchor);
      }
      anchors.set(position, anchor);
      sectionAnchor = anchor;
    }
    const visit = (current, path) => {
      nodes.set(path, { node: current, position, sectionAnchor });
      (current.content || []).forEach((child, i) => visit(child, `${path}.content[${i}]`));
    };
    visit(node, pathFor(position));
  });
  const subjectFor = (path, kind) => {
    const basePath = path?.replace(/\.marks\[\d+\]$/u, "");
    const info = nodes.get(basePath);
    const node = info?.node;
    const position = info?.position ?? null;
    return {
      kind: kind || (path === "article.title" ? "article_title" : position === null ? "package" : basePath !== path ? "inline_link" : path === pathFor(position) ? "top_level_node" : "nested_node"),
      path: path ?? null, position, node_type: node?.type || null, section_anchor: info?.sectionAnchor || null,
      excerpt: (path === "article.title" ? articlePackage?.article?.title || "" : articlePlainText(node)).slice(0, 120),
      identity: { strategy: node?.attrs?.instanceId ? "instance_id" : "path", value: String(node?.attrs?.instanceId || path || kind || "package") },
    };
  };
  const add = (check, severity, path, detail, { confidence = "verified", kind, origin = "article_health_rule", code = check, title, proposal, stalePattern } = {}) => {
    const subject = subjectFor(path, kind);
    const available = subject.position !== null || subject.kind === "article_title";
    const finding = {
      check_id: check, group: groupFor[check], severity, confidence,
      title: title || check.replaceAll("_", " ").replace(/^./u, (c) => c.toUpperCase()), detail,
      subject, focus: { available, kind: subject.kind, position: subject.position, reason: available ? null : "This finding has no editable content target." },
      source: { origin, code },
      ...(proposal ? { unresolved_pattern: proposal } : {}),
      ...(stalePattern ? { stale_pattern: stalePattern } : {}),
    };
    assertArticleHealthFinding(finding);
    findings.push(finding);
    if (confidence === "unverifiable") unknown.set(check, detail);
  };
  let linksSeen = 0;
  let linksVerified = 0;
  let linksUnverifiable = 0;
  const navigableRoutes = new Set(linkAuthority.navigable_routes || []);
  const availableRoutes = new Set(linkAuthority.routes || []);
  const assetPaths = new Set(linkAuthority.asset_paths || []);
  const coveredNamespaces = linkAuthority.covered_namespaces || [];
  if (!unavailable) {
    for (const [origin, issues] of [["article_package_blocker", articlePackage.review.blockers], ["article_package_warning", articlePackage.review.warnings]]) {
      for (const issue of issues || []) {
        // Retain confidence when supplied: malformed synthetic or future inputs fail closed.
        const check = issue.code === "unsupported_top_level_node"
          ? nodes.get(issue.path)?.node?.type === "heading" ? "heading_level_unsupported" : "content_unsupported_node"
          : inheritedChecks[issue.code];
        if (!check) throw new TypeError("Unmapped package issue code");
        const proposal = check === "mapping_pattern_contract_pending"
          ? articlePackage.target_proposal?.blocks?.find((block) => block.kind === "unresolved_pattern" && block.local_key?.includes(`:c-${subjectFor(issue.path).position}:`)) : null;
        add(check, origin === "article_package_blocker" ? "blocker" : "suggestion", issue.path, issue.message, { origin, code: issue.code, confidence: issue.confidence || "verified", proposal });
      }
    }
    for (const stale of articlePackage.local_change_receipt?.stale_pattern_warnings || []) {
      const receipt = articlePackage.local_change_receipt.pattern_instances.find(
        (candidate) => candidate.instance_id === stale.instance_id,
      );
      add(
        "mapping_pattern_definition_stale",
        "warning",
        receipt?.source_path || null,
        `${receipt?.label || "This pattern"} remains on v${stale.inserted_version}; the library has v${stale.current_version}. Nothing updates automatically. Review the differences before an explicit local update.`,
        {
          title: "Outdated section pattern version",
          stalePattern: stale,
        },
      );
    }
    for (const preserved of articlePackage.local_change_receipt?.source_blocks_preserved || []) {
      if (preserved.byte_identical === false) {
        if (findings.some((finding) => finding.check_id === "protected_source_drift" && finding.subject.path === preserved.source_path)) continue;
        add(
          "protected_source_drift",
          "blocker",
          preserved.source_path || null,
          `${preserved.managed_id || "Protected content"} no longer matches the immutable raw-source baseline.`,
          { title: "Protected source bytes changed" },
        );
      } else if (preserved.byte_identical !== true) {
        if (findings.some((finding) => finding.check_id === "protected_integrity_unchecked" && finding.subject.path === preserved.source_path)) continue;
        add(
          "protected_integrity_unchecked",
          "blocker",
          preserved.source_path || null,
          `${preserved.managed_id || "Protected content"} has no usable immutable raw-source baseline, so byte preservation cannot be verified.`,
          {
            title: "Protected source bytes unavailable",
          },
        );
      }
    }
    const title = articlePackage.article.title;
    if (articlePackage.mapping_receipt.summary.source_units === 0 || content.every((n) => n.type === "paragraph" && !articlePlainText(n))) add("article_empty", "blocker", "document.value.content", "Add article content.");
    if (title.length > 120) add("title_overlong", "suggestion", "article.title", "Consider a title of 120 characters or fewer.");
    if (articlePackage.mapping_receipt.summary.source_units >= 6 && !anchors.size) add("article_no_sections", "suggestion", "document.value.content", "Consider headings to help readers scan this article.");
    const emptyParagraph = (n) => n?.type === "paragraph" && !articlePlainText(n);
    let trailing = content.length;
    while (trailing && emptyParagraph(content[trailing - 1])) trailing--;
    if (trailing < content.length) add("article_trailing_empty_units", "suggestion", pathFor(trailing), "Remove trailing empty paragraphs if they are not needed.");
    let seenH2 = false;
    let seenHeading = false;
    const headingTexts = new Set();
    const managedIds = new Set();
    for (let i = 0; i < content.length; i++) {
      const node = content[i];
      const path = pathFor(i);
      if (node.type === "heading") {
        const text = normalized(articlePlainText(node)).toLowerCase();
        if (!seenHeading && Number(node.attrs?.level) === 3) add("heading_starts_at_h3", "warning", path, "The first heading is an H3. Consider an H2 first.");
        if (!seenH2 && Number(node.attrs?.level) === 3) add("heading_skips_level", "warning", path, "This H3 has no preceding H2.");
        if (Number(node.attrs?.level) === 2) seenH2 = true;
        seenHeading = true;
        if (text && headingTexts.has(text)) add("heading_duplicate_text", "warning", path, "Another heading has the same label.");
        headingTexts.add(text);
        if (!content[i + 1] || content[i + 1].type === "heading") add("heading_section_empty", "warning", path, "This heading has no body units before the next heading or end.");
      }
      if (emptyParagraph(node) && !emptyParagraph(content[i - 1]) && emptyParagraph(content[i + 1])) add("content_empty_paragraph_run", "suggestion", path, "Two or more consecutive paragraphs are empty.");
      if (node.type === "managedBlock" && node.attrs?.managedId) {
        if (managedIds.has(node.attrs.managedId)) add("protected_identity_duplicate", "warning", path, "Another protected unit has the same managed identity.");
        managedIds.add(node.attrs.managedId);
      }
    }
    if (linkAuthority.kind === "none") {
      add("link_authority_absent", "warning", null, "No in-repo route authority is available; internal links cannot be checked.");
      unknown.set("link_internal_route_missing", "No in-repo route authority is available.");
    }
    const anchorSet = new Set(anchors.values());
    for (const [path, { node }] of nodes) {
      if (node.type === "listItem" && !articlePlainText(node)) add("content_empty_list_item", "warning", path, "This list item has no non-empty text.");
      if (node.type === "paragraph" && node.attrs?.templateGuidance === true) {
        add(
          "template_guidance_unreplaced",
          "suggestion",
          path,
          "Replace this template guidance. It stays out of the export until the wording is yours.",
          { title: "Template guidance still in the draft" },
        );
      }
      if (node.type === "assetBlock") {
        const attrs = node.attrs || {};
        const alt = normalized(attrs.alt);
        const asset = assetIndex?.[attrs.assetId];
        if (assetIndex === undefined) {
          for (const id of ["image_alt_diverges_from_catalog", "image_asset_unknown", "image_alt_placeholder"]) unknown.set(id, "The asset catalog is unavailable.");
        }
        if (normalized(asset?.alt) && normalized(asset.alt) !== alt) add("image_alt_diverges_from_catalog", "warning", path, "Draft alt text differs from catalog alt text. Neither was substituted.");
        if (assetIndex && attrs.assetId && !String(attrs.assetId).startsWith("local-") && !asset) add("image_asset_unknown", "warning", path, "This asset identity is not in the demo catalog.");
        if (attrs.localStaged === true) add("image_asset_local_only", "warning", path, "Image bytes exist only in this browser; the saved document omits its blob URL.");
        const stem = String(asset?.filename || "").split("/").at(-1).replace(/\.[^.]+$/u, "");
        const token = (v) => v.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
        if (/^image:/iu.test(alt) || (stem && token(alt) === token(stem))) add("image_alt_placeholder", "suggestion", path, "Alt text resembles a filename or image placeholder.");
        if (alt.length > 250) add("image_alt_overlong", "suggestion", path, "Consider concise alt text of 250 characters or fewer.");
      }
      (node.marks || []).forEach((mark, markIndex) => {
        if (mark.type !== "link") return;
        linksSeen++;
        const markPath = `${path}.marks[${markIndex}]`;
        const href = String(mark.attrs?.href || "");
        if (!normalized(articlePlainText(node))) add("link_anchor_text_empty", "warning", markPath, "This link has no visible anchor text.");
        if (!href || !safeLinkDestination(href)) return; // Package authority owns safety defects.
        if (href.startsWith("#")) {
          linksVerified++;
          let fragment = href.slice(1);
          try { fragment = decodeURIComponent(fragment); } catch { /* unmatched literal remains unresolved */ }
          if (!anchorSet.has(fragment)) add("link_fragment_unresolved", "blocker", markPath, "No heading in this document matches this fragment.");
        } else if (href.startsWith("/") && linkAuthority.kind !== "none") {
          const route = href.split(/[?#]/u)[0];
          const coveredByAssetPath = assetPaths.has(route);
          const coveredByNamespace = route.startsWith("/assets/") || coveredNamespaces.some((namespace) => route.startsWith(namespace));
          if (navigableRoutes.has(route) || coveredByAssetPath || coveredByNamespace) {
            linksVerified++;
            if (!availableRoutes.has(route) && !coveredByAssetPath) add("link_internal_route_missing", "blocker", markPath, "This path is absent from the covered in-repo routes and assets.");
          } else {
            linksUnverifiable++;
            add("link_internal_route_unverifiable", "warning", markPath, "Not checked: this path is outside the covered in-repo namespace.");
            unknown.set("link_internal_route_unverifiable", "Paths outside the covered namespace cannot be checked.");
          }
        } else {
          linksUnverifiable++;
          add("link_status_unverifiable", "suggestion", markPath, "Not checked: destination reachability is unavailable without an external authority.", { confidence: "unverifiable" });
        }
      });
    }
    if (revisionSignals?.protected_source_drift === true && !findings.some((finding) => finding.check_id === "protected_source_drift")) add("protected_source_drift", "blocker", null, "Revision Compare reports protected source drift.");
    const hasProtectedSource = Boolean(articlePackage.local_change_receipt?.source_blocks_preserved?.length)
      || revisionSignals?.protected_source_present === true;
    const protectedBaselineUnavailable = revisionSignals?.baseline_available === false
      && (hasProtectedSource
        || revisionSignals.unavailable_reason === "protected_source_baseline_unavailable");
    if ((protectedBaselineUnavailable || (hasProtectedSource && !revisionSignals)) && !findings.some((finding) => finding.check_id === "protected_integrity_unchecked")) {
      add("protected_integrity_unchecked", "blocker", null, "The immutable revision baseline is unavailable, so protected-source integrity cannot be verified.", { title: "Protected source baseline unavailable" });
    }
    if (hasProtectedSource && !revisionSignals) unknown.set("protected_integrity_unchecked", "Revision signals are unavailable.");
    if (previewState?.state === "stale") add("preview_stale", "blocker", "preview", "Refresh Preview before marking this draft ready.", { kind: "preview" });
    if (previewState?.state === "never_built") add("preview_never_built", "suggestion", "preview", "Open Preview when you want to inspect the rendering.", { kind: "preview" });
    if (!previewState || !["stale", "current", "never_built"].includes(previewState.state)) {
      unknown.set("preview_stale", "Preview state is unavailable."); unknown.set("preview_never_built", "Preview state is unavailable.");
    }
    if (draftState?.review_status === "ready" && findings.some((f) => f.severity === "blocker")) add("draft_marked_ready_with_blockers", "blocker", "draft", "This draft is marked ready but still carries blockers.", { kind: "draft" });
    if (draftState?.has_unsaved_changes === true) add("draft_unsaved_changes", "warning", "draft", "The draft has unsaved changes.", { kind: "draft" });
    if (draftState?.storage_available === false) add("draft_storage_unavailable", "warning", "draft", "Browser-local storage is unavailable.", { kind: "draft" });
    for (const [id, field] of [["draft_marked_ready_with_blockers", "review_status"], ["draft_unsaved_changes", "has_unsaved_changes"], ["draft_storage_unavailable", "storage_available"]]) {
      if (draftState?.[field] === undefined) unknown.set(id, "The required draft signal is unavailable.");
    }
    const editorial = assessEditorialGuidance(content, nodes);
    editorialEligible = editorial.eligible;
    for (const item of editorial.findings) {
      add(item.checkId, "suggestion", item.path, item.detail, { confidence: "heuristic", title: item.title });
    }
  }
  findings.sort((a, b) => (a.subject.position ?? Number.MAX_SAFE_INTEGER) - (b.subject.position ?? Number.MAX_SAFE_INTEGER)
    || ARTICLE_HEALTH_GROUP_IDS.indexOf(a.group) - ARTICLE_HEALTH_GROUP_IDS.indexOf(b.group)
    || ARTICLE_HEALTH_CHECK_IDS.indexOf(a.check_id) - ARTICLE_HEALTH_CHECK_IDS.indexOf(b.check_id)
    || codepointCompare(a.subject.identity.value, b.subject.identity.value));
  findings.forEach((finding, i) => { finding.id = `afh-${String(i + 1).padStart(4, "0")}`; });
  const summary = { ...counts(), total: findings.length, unverifiable: linksUnverifiable, by_group: Object.fromEntries(ARTICLE_HEALTH_GROUP_IDS.map((id) => [id, counts()])) };
  for (const finding of findings) {
    summary[finding.severity]++; summary.by_group[finding.group][finding.severity]++;
    if (finding.confidence === "unverifiable" && finding.group !== "links") summary.unverifiable++;
  }
  summary.review_readiness = { package_status: articlePackage?.review?.status ?? null, blocker_count: summary.blocker, gate: unavailable || summary.blocker ? "blocked" : "clear" };
  // Eligibility describes the coverage denominator only. Keep every check's
  // existing verdict, unknown reason, finding and readiness authority intact.
  const documentNodes = [...nodes.values()].map(({ node }) => node);
  const hasNode = (type) => documentNodes.some((node) => node.type === type);
  const links = documentNodes.flatMap((node) => (node.marks || []).filter((mark) => mark.type === "link"));
  const hasInternalLink = links.some((mark) => {
    const href = String(mark.attrs?.href || "");
    return safeLinkDestination(href) && href.startsWith("/");
  });
  const hasCallout = documentNodes.some((node) => node.type === "patternBlock" && ["note", "warning"].includes(node.attrs?.patternType || "note"));
  const hasStructuredSteps = documentNodes.some((node) => node.type === "orderedList" && Boolean(node.attrs?.sourceGroup));
  const eligibleGroups = {
    identity: true,
    structure: hasNode("heading"),
    content: documentNodes.length > 0,
    links: links.length > 0,
    media: hasNode("assetBlock"),
    mapping: hasNode("patternBlock"),
    protected: hasNode("managedBlock") || Boolean(articlePackage?.local_change_receipt?.source_blocks_preserved?.length)
      || revisionSignals?.protected_source_present === true,
    preview: true,
    draft: true,
    editorial: false,
  };
  const eligibleChecks = {
    content_unsupported_mark: documentNodes.some((node) => node.marks?.length),
    content_empty_callout: hasCallout,
    content_steps_empty: hasStructuredSteps,
    content_steps_malformed: hasStructuredSteps,
    content_empty_list_item: hasNode("listItem"),
    content_empty_paragraph_run: hasNode("paragraph"),
    template_guidance_unreplaced: documentNodes.some((node) => node.type === "paragraph" && node.attrs?.templateGuidance === true),
    link_fragment_unresolved: links.some((mark) => String(mark.attrs?.href || "").startsWith("#")),
    link_internal_route_missing: hasInternalLink,
    link_internal_route_unverifiable: hasInternalLink,
    link_authority_absent: hasInternalLink,
    link_status_unverifiable: links.some((mark) => {
      const href = String(mark.attrs?.href || "");
      return href && safeLinkDestination(href) && !href.startsWith("#") && (!href.startsWith("/") || linkAuthority.kind === "none");
    }),
    mapping_receipt_incomplete: true,
    mapping_callout_kind_unsupported: hasCallout,
    ...editorialEligible,
  };
  const guidanceRemaining = findings.filter((finding) => finding.check_id === "template_guidance_unreplaced").length;
  const report = {
    schema_version: ARTICLE_FORGE_ARTICLE_HEALTH_VERSION, effect: "read-only-browser-local",
    generated_from: { local_document_id: articlePackage?.article?.local_document_id ?? null, entry_mode: articlePackage?.article?.entry_mode ?? null, prototype_version: draftState?.prototype_version ?? null, package_schema_version: articlePackage?.schema_version ?? null, package_fingerprint: articlePackage?.content_fingerprint?.value ?? null },
    status: unavailable ? "unavailable" : summary.blocker ? "blocked" : summary.warning || findings.some((f) => f.severity === "suggestion" && f.confidence === "verified") ? "attention" : "clear",
    unavailable_reason: unavailable, summary,
    groups: definitions.filter(([id]) => Object.values(summary.by_group[id]).some(Boolean)).map(([id, label]) => ({ id, label, ...summary.by_group[id] })),
    findings,
    eligible_check_ids: unavailable ? null : ARTICLE_HEALTH_CHECK_IDS.filter((id) =>
      findings.some((finding) => finding.check_id === id) || (eligibleChecks[id] ?? eligibleGroups[groupFor[id]])),
    coverage: ARTICLE_HEALTH_CHECK_IDS.map((id) => ({
      check_id: id,
      group: groupFor[id],
      verdict: unavailable || unknown.has(id) ? "unknown" : findings.some((finding) => finding.check_id === id) ? "fail" : "pass",
      reason: unavailable || unknown.get(id) || (id === "template_guidance_unreplaced" && guidanceRemaining
        ? `${guidanceRemaining} template guidance ${guidanceRemaining === 1 ? "block remains" : "blocks remain"}.`
        : null),
    })),
    link_authority: { kind: linkAuthority.kind, version: linkAuthority.version ?? null, links_seen: linksSeen, verified: linksVerified, unverifiable: linksUnverifiable },
    write_eligibility: { article: "not_eligible", cms: "not_eligible", external: "not_eligible" },
  };
  return { ...report, content_fingerprint: { algorithm: "fnv1a32-non-security", value: contentFingerprint(report) } };
};
export const serializeArticleHealth = (report) => {
  report.findings.forEach(assertArticleHealthFinding);
  return `${canonicalJSONString(report)}\n`;
};
