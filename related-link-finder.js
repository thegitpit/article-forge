export const RELATED_LINK_FINDER_VERSION = "article-forge-related-link-finder.v1";
export const RELATED_LINK_VALIDITY_STATUS = "link_status_unverifiable";

const HELP_CENTER_ORIGIN = "https://writer.invalid";
const DAY_MS = 24 * 60 * 60 * 1000;
const STOP_WORDS = new Set([
  "a", "about", "an", "and", "are", "as", "at", "be", "by", "can", "do", "for", "from",
  "how", "in", "into", "is", "it",  "of", "on", "or", "the", "to", "using",
  "what", "when", "with", "you", "your",
]);

const stableCompare = (left, right) => left < right ? -1 : left > right ? 1 : 0;
const recencyValue = (value) => {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
};
const titleCaseTaxonomy = (value) => String(value || "")
  .split(/[-_\s]+/u)
  .filter(Boolean)
  .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
  .join(" ");

const meaningfulTokens = (value) => new Set(
  String(value || "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, " ")
    .trim()
    .split(/\s+/u)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token)),
);

const documentText = (value) => {
  const parts = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.text === "string") parts.push(node.text);
    if (Array.isArray(node.content)) node.content.forEach(visit);
  };
  visit(value);
  return parts.join(" ");
};

const linkHrefs = (value) => {
  const hrefs = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.marks)) {
      node.marks.forEach((mark) => {
        if (mark?.type === "link" && typeof mark.attrs?.href === "string") hrefs.push(mark.attrs.href);
      });
    }
    if (Array.isArray(node.content)) node.content.forEach(visit);
  };
  visit(value);
  return hrefs;
};

export const normalizeRelatedLinkPath = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const input = value.trim();
  try {
    const url = new URL(input, `${HELP_CENTER_ORIGIN}/`);
    const hasExplicitOrigin = /^[a-z][a-z0-9+.-]*:|^\/\//iu.test(input);
    if (hasExplicitOrigin && url.origin.toLowerCase() !== HELP_CENTER_ORIGIN) return null;
    const normalized = `/${url.pathname.replaceAll(/\/{2,}/gu, "/").replace(/^\/+|\/+$/gu, "")}`.toLowerCase();
    return normalized === "/" ? "/" : normalized.replace(/\/$/u, "");
  } catch {
    return null;
  }
};

const redirectEntries = (redirects) => {
  if (Array.isArray(redirects)) {
    return redirects.flatMap((entry) => {
      if (Array.isArray(entry) && entry.length >= 2) return [[entry[0], entry[1]]];
      if (entry && typeof entry === "object") {
        const source = entry.source ?? entry.from;
        const destination = entry.destination ?? entry.to;
        return source && destination ? [[source, destination]] : [];
      }
      return [];
    });
  }
  return redirects && typeof redirects === "object" ? Object.entries(redirects) : [];
};

export const resolveRelatedLinkPath = (value, redirects = {}) => {
  let current = normalizeRelatedLinkPath(value);
  if (!current) return null;
  const redirectMap = new Map(
    redirectEntries(redirects).flatMap(([source, destination]) => {
      const from = normalizeRelatedLinkPath(String(source));
      const to = normalizeRelatedLinkPath(String(destination));
      return from && to ? [[from, to]] : [];
    }),
  );
  const seen = new Set();
  while (redirectMap.has(current) && !seen.has(current)) {
    seen.add(current);
    current = redirectMap.get(current);
  }
  return current;
};

export const collectRelatedLinkDestinations = (document, redirects = {}) => [...new Set(
  linkHrefs(document)
    .map((href) => resolveRelatedLinkPath(href, redirects))
    .filter(Boolean),
)].sort(stableCompare);

const candidateTopicTokens = (article) => meaningfulTokens(article.title);

const compileRankedRelatedArticles = ({
  bridge,
  currentArticle = {},
  document = null,
  redirects = {},
} = {}) => {
  if (!bridge || !Array.isArray(bridge.articles)) return { eligibleCount: 0, availableCount: 0, suggestions: [] };
  const currentId = String(currentArticle.id || "");
  const currentPath = resolveRelatedLinkPath(currentArticle.path, redirects);
  const currentCategory = String(currentArticle.category || "").toLowerCase();
  const titleTopics = meaningfulTokens(currentArticle.title);
  const bodyTopics = meaningfulTokens(documentText(document));
  const existingDestinations = new Set(collectRelatedLinkDestinations(document, redirects));
  if (!currentCategory) return { eligibleCount: 0, availableCount: 0, suggestions: [] };

  const eligibleCandidates = bridge.articles.flatMap((article) => {
    const id = String(article?.id || "");
    const path = resolveRelatedLinkPath(article?.path, redirects);
    const category = String(article?.category || "").toLowerCase();
    if (!id || !path || !article?.title) return [];
    if ((currentId && id === currentId) || (currentPath && path === currentPath)) return [];
    const sharedTag = category === currentCategory;
    if (!sharedTag) return [];
    const candidateTopics = candidateTopicTokens(article);
    const topicMatches = [...candidateTopics]
      .flatMap((topic) => {
        if (titleTopics.has(topic)) return [{ topic, points: 12, source: "title" }];
        if (bodyTopics.has(topic)) return [{ topic, points: 4, source: "draft" }];
        return [];
      });
    if (topicMatches.length === 0) return [];

    return [{
      article,
      id,
      path,
      category,
      sharedTag,
      candidateTopics,
      topicMatches,
      alreadyLinked: existingDestinations.has(path),
    }];
  });

  const candidateCount = eligibleCandidates.length;
  const candidateTitleFrequency = new Map();
  eligibleCandidates.forEach(({ candidateTopics }) => {
    candidateTopics.forEach((topic) => {
      candidateTitleFrequency.set(topic, (candidateTitleFrequency.get(topic) || 0) + 1);
    });
  });

  const availableCandidateCount = eligibleCandidates.filter(({ alreadyLinked }) => !alreadyLinked).length;
  const ranked = eligibleCandidates.filter(({ alreadyLinked }) => !alreadyLinked).map(({ article, id, path, category, sharedTag, topicMatches }) => {
    // Scoring remains behaviorally equivalent to v1: points first, then
    // alphabetical selection, capped at four. The separate evidence list is
    // presentation-only and can therefore prefer more useful explanations.
    const scoringMatches = [...topicMatches]
      .sort((left, right) => right.points - left.points || stableCompare(left.topic, right.topic))
      .slice(0, 4);
    const evidenceReasons = topicMatches
      .map(({ topic, points, source }) => ({
        component: "matched_topic",
        value: topic,
        points,
        source,
        titleFrequency: candidateTitleFrequency.get(topic) || 0,
        candidateCount,
      }))
      .filter(({ titleFrequency }) => titleFrequency <= candidateCount / 2)
      .sort((left, right) => {
        const sourceOrder = (left.source === "title" ? 0 : 1) - (right.source === "title" ? 0 : 1);
        return sourceOrder
          || left.titleFrequency - right.titleFrequency
          || stableCompare(left.value, right.value);
      })
      .slice(0, 4)
      .map((reason) => Object.freeze({
        ...reason,
        label: reason.source === "title"
          ? `Title match: ${reason.value}`
          : `Mentioned in your draft: ${reason.value}`,
      }));

    const reasons = [];
    if (sharedTag) {
      reasons.push(Object.freeze({
        component: "shared_tag",
        value: category,
        points: 40,
        label: `Shared topic: ${titleCaseTaxonomy(category)}`,
      }));
    }
    scoringMatches.forEach(({ topic, points, source }) => reasons.push(Object.freeze({
      component: "matched_topic",
      value: topic,
      points,
      label: `Matched topic: ${topic} (${source})`,
    })));
    const score = reasons.reduce((total, reason) => total + reason.points, 0);
    const primaryEvidence = evidenceReasons[0];
    const relevanceStatement = primaryEvidence?.source === "title"
      ? `Same topic · title match: ${primaryEvidence.value}`
      : primaryEvidence
        ? `Same topic · mentioned in your draft: ${primaryEvidence.value}`
        : "Same topic · related to this draft";
    return Object.freeze({
      id,
      path,
      href: path,
      title: String(article.title),
      updatedAt: String(article.updatedAt || ""),
      category,
      score,
      sharedTags: sharedTag ? Object.freeze([category]) : Object.freeze([]),
      matchedTopics: Object.freeze(scoringMatches.map(({ topic }) => topic)),
      reasons: Object.freeze(reasons),
      evidenceReasons: Object.freeze(evidenceReasons),
      relevanceStatement,
      eligibleCandidateCount: candidateCount,
      availableCandidateCount,
      linkStatus: RELATED_LINK_VALIDITY_STATUS,
    });
  })
    .sort((left, right) => right.score - left.score
      || recencyValue(right.updatedAt) - recencyValue(left.updatedAt)
      || stableCompare(left.id, right.id));

  return { eligibleCount: candidateCount, availableCount: availableCandidateCount, suggestions: ranked };
};

export const rankRelatedArticles = (options = {}) => {
  const limit = Object.hasOwn(options, "limit") ? options.limit : 6;
  const report = compileRankedRelatedArticles(options);
  if (limit === null) return report.suggestions;
  return report.suggestions.slice(0, Math.max(0, Number.isFinite(limit) ? Math.trunc(limit) : 6));
};

export const compileRelatedLinkFinder = ({
  bridge,
  currentArticle = {},
  document = null,
  redirects = {},
  limit = 6,
  now = null,
} = {}) => {
  const sourceCount = Number(bridge?.sourceCount || 0);
  const bundledCount = Number(bridge?.bundledCount || 0);
  const capturedAt = String(bridge?.capturedAt || "");
  const staleAfterDays = Number(bridge?.refresh?.staleAfterDays || 0);
  const captureMs = Date.parse(capturedAt);
  const nowMs = typeof now === "string" ? Date.parse(now) : Number.NaN;
  const ageDays = Number.isFinite(captureMs) && Number.isFinite(nowMs)
    ? Math.max(0, Math.floor((nowMs - captureMs) / DAY_MS))
    : null;
  const freshness = ageDays === null || !staleAfterDays
    ? "unknown"
    : ageDays > staleAfterDays ? "stale" : "current";
  const ranking = compileRankedRelatedArticles({ bridge, currentArticle, document, redirects });
  const suggestions = limit === null
    ? ranking.suggestions
    : ranking.suggestions.slice(0, Math.max(0, Number.isFinite(limit) ? Math.trunc(limit) : 6));
  const eligibleCount = ranking.eligibleCount;
  const availableCount = ranking.availableCount;
  return Object.freeze({
    version: RELATED_LINK_FINDER_VERSION,
    provenance: Object.freeze({
      schemaVersion: String(bridge?.schemaVersion || ""),
      capturedAt,
      sourceLabel: String(bridge?.sourceLabel || ""),
    }),
    coverage: Object.freeze({
      sourceCount,
      bundledCount,
      excludedRedirectSourceCount: Number(bridge?.reconciliation?.excludedRedirectSourceCount || 0),
      partial: bundledCount < sourceCount,
    }),
    freshness: Object.freeze({
      state: freshness,
      ageDays,
      staleAfterDays,
      behavior: String(bridge?.refresh?.staleBehavior || "warn"),
    }),
    linkValidity: Object.freeze({
      status: RELATED_LINK_VALIDITY_STATUS,
      statement: "These paths existed when the snapshot was captured; current availability was not checked.",
    }),
    eligibleCount,
    availableCount,
    suggestions: Object.freeze(suggestions),
  });
};
