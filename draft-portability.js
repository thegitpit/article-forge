import { articlePackageFilename, safeLinkDestination } from "./article-package.js";
import { persistableWriterDocumentJSON } from "./local-image-drop.js";

export const IMPORTED_DRAFT_MAX_BYTES = 2 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_NODE_DEPTH = 64;
const MAX_NODE_COUNT = 20_000;

const textString = (value) => String(value ?? "");
const singleLine = (value) => textString(value).replace(/\s+/gu, " ").trim();

const parsePatternData = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const escapeMarkdownText = (value) => value.replace(/([\\`*_{}[\]()#+\-!|>])/gu, "\\$1");
const escapeLinkLabel = (value) => value.replace(/([\\[\]])/gu, "\\$1");
const escapeTableCell = (value) => value.replace(/\|/gu, "\\|").replace(/\n+/gu, " ").trim();

const wrapCodeSpan = (value) => {
  const longestRun = Math.max(0, ...(value.match(/`+/gu) || []).map((run) => run.length));
  const fence = "`".repeat(longestRun + 1);
  const padded = value.startsWith("`") || value.endsWith("`") ? ` ${value} ` : value;
  return `${fence}${padded}${fence}`;
};

const renderTextWithMarks = (node) => {
  const raw = textString(node?.text);
  if (!raw) return "";
  const marks = Array.isArray(node.marks) ? node.marks : [];
  const hasCode = marks.some((mark) => mark?.type === "code");
  let rendered = hasCode ? wrapCodeSpan(raw) : escapeMarkdownText(raw);

  // Preserve leading/trailing whitespace outside emphasis delimiters so CommonMark parses cleanly.
  const wrapEmphasis = (text, delimiter) => {
    const match = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text);
    if (!match || !match[2]) return text;
    return `${match[1]}${delimiter}${match[2]}${delimiter}${match[3]}`;
  };

  for (const mark of marks) {
    if (!mark || typeof mark !== "object") continue;
    if (mark.type === "bold" || mark.type === "strong") {
      rendered = wrapEmphasis(rendered, "**");
    } else if (mark.type === "italic" || mark.type === "em") {
      rendered = wrapEmphasis(rendered, "*");
    } else if (mark.type === "strike") {
      rendered = wrapEmphasis(rendered, "~~");
    } else if (mark.type === "underline") {
      rendered = `<u>${rendered}</u>`;
    } else if (mark.type === "link") {
      const href = singleLine(mark.attrs?.href);
      if (href && safeLinkDestination(href)) {
        const destination = /[\s()]/u.test(href) ? `<${href}>` : href;
        rendered = `[${rendered}](${destination})`;
      }
    }
  }
  return rendered;
};

const renderInline = (nodes = []) => (Array.isArray(nodes) ? nodes : [])
  .map((child) => {
    if (!child || typeof child !== "object") return "";
    if (child.type === "text") return renderTextWithMarks(child);
    if (child.type === "hardBreak") return "  \n";
    return renderInline(child.content);
  })
  .join("");

const quoteLines = (text) => text
  .split("\n")
  .map((line) => (line.trim() ? `> ${line}` : ">"))
  .join("\n");

const renderAssetMarkdown = (attrs = {}, assetById = new Map()) => {
  const asset = assetById.get(String(attrs.assetId || ""));
  const alt = escapeLinkLabel(singleLine(attrs.alt || asset?.alt || attrs.title || asset?.title || "Image"));
  const destination = singleLine(
    asset?.filename || attrs.filename || asset?.src || attrs.src || attrs.assetId || "image",
  );
  const safeDest = /[\s()]/u.test(destination) ? `<${destination}>` : destination;
  const caption = singleLine(attrs.caption);
  const imageLine = `![${alt}](${safeDest})`;
  return caption && caption !== singleLine(attrs.alt)
    ? `${imageLine}\n\n*${escapeMarkdownText(caption)}*`
    : imageLine;
};

const renderPatternMarkdown = (attrs = {}, assetById = new Map()) => {
  const type = singleLine(attrs.patternType || "warning");
  const message = textString(attrs.message).trim();
  const data = parsePatternData(attrs.patternData);

  if (type === "warning" || type === "note") {
    const body = message || singleLine(data.body || data.message);
    return body ? quoteLines(`**Warning:** ${body}`) : "";
  }

  if (type === "summary-with-steps") {
    const parts = [];
    const cards = Array.isArray(data.summaryCards) ? data.summaryCards : [];
    for (const card of cards) {
      const heading = singleLine(card?.heading);
      const body = textString(card?.body).trim();
      if (heading) parts.push(`### ${heading}`);
      if (body) parts.push(body);
      if (card?.assetId) parts.push(renderAssetMarkdown({ assetId: card.assetId }, assetById));
    }
    const steps = Array.isArray(data.steps) ? data.steps : [];
    const renderedSteps = steps
      .map((step, index) => {
        const instruction = textString(step?.instruction).trim();
        const image = step?.assetId ? `\n\n   ${renderAssetMarkdown({ assetId: step.assetId }, assetById)}` : "";
        return instruction || image ? `${index + 1}. ${instruction || "Step"}${image}` : "";
      })
      .filter(Boolean);
    if (renderedSteps.length) parts.push(renderedSteps.join("\n"));
    return parts.join("\n\n");
  }

  if (type === "quick-answer") {
    const parts = ["### Quick answer"];
    const feature = singleLine(data.featureName);
    const outcome = textString(data.readerOutcome).trim();
    const limit = textString(data.importantLimit).trim();
    if (feature && outcome) parts.push(`**${feature}:** ${outcome}`);
    else if (outcome) parts.push(outcome);
    if (limit) parts.push(`- **Important limit:** ${limit}`);
    return parts.join("\n\n");
  }

  if (type === "faq-group") {
    const entries = Array.isArray(data.entries) ? data.entries : [];
    const blocks = entries
      .map((entry) => {
        const question = singleLine(entry?.question);
        const answer = textString(entry?.answer).trim();
        if (!question && !answer) return "";
        return [question ? `**${question}**` : "", answer].filter(Boolean).join("\n\n");
      })
      .filter(Boolean);
    return blocks.length ? ["### Frequently asked questions", ...blocks].join("\n\n") : "";
  }

  if (type === "navigation-procedure") {
    const steps = [
      singleLine(data.startingArea) ? `Open ${singleLine(data.startingArea)}` : "",
      singleLine(data.destination) ? `Choose ${singleLine(data.destination)}` : "",
      textString(data.action).trim(),
    ].filter(Boolean);
    const parts = ["### Navigate there"];
    if (steps.length) parts.push(steps.map((step, index) => `${index + 1}. ${step}`).join("\n"));
    if (singleLine(data.screenshot)) {
      parts.push(renderAssetMarkdown({ assetId: data.screenshot }, assetById));
    }
    if (singleLine(data.relatedArticle)) {
      parts.push(`Related: ${singleLine(data.relatedArticle)}`);
    }
    return parts.join("\n\n");
  }

  if (type === "summary-card") {
    const parts = [];
    if (singleLine(data.heading)) parts.push(`### ${singleLine(data.heading)}`);
    if (textString(data.body).trim()) parts.push(textString(data.body).trim());
    if (data.assetId) parts.push(renderAssetMarkdown({ assetId: data.assetId }, assetById));
    return parts.join("\n\n");
  }

  if (type === "expandable-detail") {
    const parts = [];
    if (singleLine(data.title || data.summary)) parts.push(`### ${singleLine(data.title || data.summary)}`);
    if (textString(data.body).trim()) parts.push(textString(data.body).trim());
    if (textString(data.purpose).trim()) parts.push(textString(data.purpose).trim());
    if (textString(data.whatToAdd).trim()) parts.push(textString(data.whatToAdd).trim());
    return parts.join("\n\n");
  }

  if (type === "step-by-step") {
    const steps = Array.isArray(data.steps) ? data.steps : [];
    return steps
      .map((step, index) => (textString(step?.instruction).trim() ? `${index + 1}. ${textString(step.instruction).trim()}` : ""))
      .filter(Boolean)
      .join("\n");
  }

  return message;
};

const renderTableMarkdown = (node) => {
  const rows = (Array.isArray(node.content) ? node.content : [])
    .filter((row) => row?.type === "tableRow")
    .map((row) => (Array.isArray(row.content) ? row.content : [])
      .map((cell) => escapeTableCell(
        (Array.isArray(cell?.content) ? cell.content : [])
          .map((child) => renderInline(child?.content))
          .filter(Boolean)
          .join(" "),
      )));
  if (!rows.length) return "";
  const columnCount = Math.max(...rows.map((row) => row.length), 1);
  const padRow = (cells) => `| ${Array.from({ length: columnCount }, (_, i) => cells[i] || "").join(" | ")} |`;
  const separator = `| ${Array.from({ length: columnCount }, () => "---").join(" | ")} |`;
  return [padRow(rows[0]), separator, ...rows.slice(1).map(padRow)].join("\n");
};

const renderListMarkdown = (node, assetById, ordered, depth) => {
  const items = Array.isArray(node.content) ? node.content : [];
  const start = Number.isInteger(Number(node.attrs?.start)) && Number(node.attrs?.start) > 0
    ? Number(node.attrs.start)
    : 1;
  const indent = "  ".repeat(depth);
  return items
    .map((item, index) => {
      if (!item || item.type !== "listItem") return "";
      const marker = ordered ? `${start + index}. ` : "- ";
      const children = Array.isArray(item.content) ? item.content : [];
      const chunks = [];
      for (const child of children) {
        if (child?.type === "bulletList" || child?.type === "orderedList") {
          const nested = renderListMarkdown(child, assetById, child.type === "orderedList", depth + 1);
          if (nested) chunks.push({ kind: "list", text: nested });
        } else {
          const rendered = renderBlockMarkdown(child, assetById, depth);
          if (rendered) chunks.push({ kind: "block", text: rendered });
        }
      }
      if (!chunks.length) return "";
      const continuationIndent = `${indent}${" ".repeat(marker.length)}`;
      return chunks
        .map((chunk, chunkIndex) => {
          if (chunk.kind === "list") return chunk.text;
          const lines = chunk.text.split("\n");
          if (chunkIndex === 0) {
            return [
              `${indent}${marker}${lines[0]}`,
              ...lines.slice(1).map((line) => `${continuationIndent}${line}`),
            ].join("\n");
          }
          return lines.map((line) => `${continuationIndent}${line}`).join("\n");
        })
        .join("\n");
    })
    .filter(Boolean)
    .join("\n");
};

const renderBlockMarkdown = (node, assetById, depth = 0) => {
  if (!node || typeof node !== "object") return "";
  switch (node.type) {
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 2));
      const text = renderInline(node.content).trim();
      return text ? `${"#".repeat(level)} ${text}` : "";
    }
    case "paragraph": {
      if (node.attrs?.templateGuidance === true) return "";
      return renderInline(node.content).trim();
    }
    case "bulletList":
      return renderListMarkdown(node, assetById, false, depth);
    case "orderedList":
      return renderListMarkdown(node, assetById, true, depth);
    case "blockquote": {
      const inner = (Array.isArray(node.content) ? node.content : [])
        .map((child) => renderBlockMarkdown(child, assetById, depth))
        .filter(Boolean)
        .join("\n\n");
      return inner ? quoteLines(inner) : "";
    }
    case "codeBlock": {
      const language = singleLine(node.attrs?.language).replace(/[^a-z0-9_+-]/giu, "");
      const code = (Array.isArray(node.content) ? node.content : [])
        .map((child) => textString(child?.text))
        .join("");
      const longestFence = Math.max(2, ...(code.match(/`+/gu) || []).map((run) => run.length));
      const fence = "`".repeat(longestFence + 1);
      return `${fence}${language}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table":
      return renderTableMarkdown(node);
    case "assetBlock":
      return renderAssetMarkdown(node.attrs, assetById);
    case "patternBlock":
      return renderPatternMarkdown(node.attrs, assetById);
    case "managedBlock": {
      const label = singleLine(node.attrs?.title || node.attrs?.managedId || "Protected content");
      return `<!-- Protected block: ${label.replaceAll("-->", "-- >")} -->`;
    }
    default:
      return (Array.isArray(node.content) ? node.content : [])
        .map((child) => renderBlockMarkdown(child, assetById, depth))
        .filter(Boolean)
        .join("\n\n");
  }
};

export const compileArticleMarkdown = ({ title = "", document = null, assets = [] } = {}) => {
  const assetById = new Map(
    (Array.isArray(assets) ? assets : [])
      .filter((asset) => asset && asset.id !== undefined)
      .map((asset) => [String(asset.id), asset]),
  );
  const blocks = [];
  const cleanTitle = singleLine(title);
  if (cleanTitle) blocks.push(`# ${cleanTitle}`);
  const content = Array.isArray(document?.content) ? document.content : [];
  for (const node of content) {
    const rendered = renderBlockMarkdown(node, assetById, 0);
    if (rendered) blocks.push(rendered);
  }
  return blocks.length ? `${blocks.join("\n\n")}\n` : "";
};

export const articleMarkdownFilename = (title, fallbackId = "untitled-article") => articlePackageFilename({
  article: { title, local_document_id: fallbackId },
}).replace(/-v1\.json$/u, ".md");

const sanitizePlainObject = (value, depth = 0) => {
  if (depth > MAX_NODE_DEPTH) throw new Error("Document nesting is too deep.");
  if (Array.isArray(value)) return value.map((item) => sanitizePlainObject(item, depth + 1));
  if (!value || typeof value !== "object") return value;
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    clean[key] = sanitizePlainObject(entry, depth + 1);
  }
  return clean;
};

const validateDocumentTree = (doc) => {
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || doc.type !== "doc") {
    return "Expected a Tiptap document with type \"doc\".";
  }
  if (!Array.isArray(doc.content)) {
    return "The document must include a content array.";
  }
  let count = 0;
  const walk = (node, depth) => {
    if (depth > MAX_NODE_DEPTH) return "Document nesting exceeds the supported limit.";
    count += 1;
    if (count > MAX_NODE_COUNT) return "Document exceeds the maximum supported node count.";
    if (!node || typeof node !== "object" || Array.isArray(node) || typeof node.type !== "string" || !node.type.trim()) {
      return "Every document node must be an object with a string type.";
    }
    if (node.marks !== undefined) {
      if (!Array.isArray(node.marks)) return "Node marks must be an array.";
      for (const mark of node.marks) {
        if (!mark || typeof mark !== "object" || typeof mark.type !== "string" || !mark.type.trim()) {
          return "Every mark must be an object with a string type.";
        }
      }
    }
    if (node.content !== undefined) {
      if (!Array.isArray(node.content)) return "Node content must be an array.";
      for (const child of node.content) {
        const error = walk(child, depth + 1);
        if (error) return error;
      }
    }
    return null;
  };
  for (const child of doc.content) {
    const error = walk(child, 1);
    if (error) return error;
  }
  return null;
};

export const parseImportedDraftJSON = (rawText, { maxBytes = IMPORTED_DRAFT_MAX_BYTES } = {}) => {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return { ok: false, error: "The selected file is empty." };
  }
  const byteLength = new TextEncoder().encode(rawText).length;
  if (byteLength > maxBytes) {
    return { ok: false, error: "This JSON file is larger than 2 MB and cannot be imported." };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "That file is not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Expected a JSON object exported from Article Forge or Tiptap." };
  }

  let documentValue = null;
  let title = "";
  let documentId = null;
  let sourceFormat = "tiptap-json";

  if (parsed.type === "doc" && Array.isArray(parsed.content)) {
    documentValue = parsed;
    sourceFormat = "tiptap-doc";
  } else if (parsed.document?.format === "tiptap-json" && parsed.document?.value) {
    documentValue = parsed.document.value;
    title = typeof parsed.article?.title === "string" ? parsed.article.title.trim().slice(0, 240) : "";
    const rawId = typeof parsed.article?.local_document_id === "string" ? parsed.article.local_document_id.trim() : "";
    documentId = /^[a-z0-9-]+$/u.test(rawId) ? rawId : null;
    sourceFormat = typeof parsed.schema_version === "string" ? parsed.schema_version : "article-forge-json";
  } else {
    return {
      ok: false,
      error: "This JSON file does not contain an Article Forge review export or Tiptap document.",
    };
  }

  let sanitized;
  try {
    sanitized = sanitizePlainObject(documentValue);
  } catch (error) {
    return { ok: false, error: error.message || "The document structure could not be read." };
  }

  const validationError = validateDocumentTree(sanitized);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const normalizedDoc = persistableWriterDocumentJSON(
    sanitized.content.length ? sanitized : { type: "doc", content: [{ type: "paragraph" }] },
  );

  return {
    ok: true,
    sourceFormat,
    title,
    documentId,
    document: normalizedDoc,
  };
};
