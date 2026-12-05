// These strings are trusted, bundled editorial copy. Never interpolate draft text here.
export const guides = [
  {
    id: "existing",
    path: "/first-draft",
    title: "Create and save your first draft",
    lead: "Make a change in the opening paragraph to try Article Forge. Your edits save in this browser. You can practice on this guide or start with an empty page.",
    sections: [
      [
        "Where should I start?",
        "Select Choose an article to open the draft picker. Select Start writing for a blank page or Use template for a how-to outline. Each choice reopens its own draft. Type a title at the top. If you chose the template, replace its prompts with your instructions. On this starter guide, choose Rename to edit the title.",
      ],
      [
        "How do I know it saved?",
        "Type a sentence, pause and check the save indicator at the top. Once it says Saved in this browser, reload this page. Your sentence should still be here. Return in the same browser profile at the same address and port.",
      ],
      [
        "How do I start over?",
        "Copy any text you want to keep before resetting. The HTML review report summarizes changes and cannot restore a draft. Open Choose an article, select Reset current draft and confirm. This discards your changes to the open draft. Clearing browser storage can erase all your drafts.",
      ],
    ],
  },
  {
    id: "sections",
    path: "/sections",
    title: "Use reusable sections and Preview",
    lead: "Use a section when several articles need the same structure. Each insertion gives you a copy you can edit in this draft.",
    sections: [
      [
        "How do I add a warning?",
        "In Write, place the cursor after the step that needs a caution. Choose Section in the toolbar and select Warning. Type in the new warning. Explain the consequence and what the reader should do first. For example, before resetting a draft, copy any text you want to keep.",
      ],
      [
        "What will readers see?",
        "Choose Preview. Check that the warning sits beside the instruction it explains. Switch between Desktop and Narrow to check line breaks and image placement. Follow the reading links at the end of this guide in Preview.",
      ],
      [
        "What if the preview is stale?",
        "Return to Write to change the wording. Open Preview again after editing. Use Refresh preview if needed. Preview stays local and does not publish your work.",
      ],
    ],
  },
  {
    id: "review",
    path: "/review",
    title: "Check Article Health and export a review bundle",
    lead: "Before sharing a draft, refresh Preview and open Review. Check the findings, compare changes and download a copy you can read offline.",
    sections: [
      [
        "What needs attention?",
        "Select Article health. Start with blockers, then consider warnings and suggestions. An unavailable check still needs your judgment. Return to Write to fix the draft, refresh Preview and check again.",
      ],
      [
        "What changed?",
        "In Review, select Revision compare. Try it on Create and save your first draft to see how the opening changed. Choose Save checkpoint to compare later edits with the current draft. Comparing leaves the draft alone.",
      ],
      [
        "How do I share the result?",
        "In Review, choose Download review file. Open the downloaded HTML and check the findings and revision summary. Check image availability before sharing. For a ZIP with article data, the report and available images, expand Review data (JSON), choose Open export options and then select Download review file with images (.zip). You decide who receives the file.",
      ],
    ],
  },
];

const capturedAt = "2026-12-05T00:00:00Z";
export const related = {
  schemaVersion: "article-forge-guides.v1",
  capturedAt,
  sourceLabel: "Article Forge Help Center",
  sourceCount: guides.length,
  bundledCount: guides.length,
  redirects: {},
  articles: guides.map(({ id, path, title }) => ({
    id,
    path,
    title,
    category: "guides",
    updatedAt: capturedAt,
  })),
};
export const catalog = {
  mode: "local",
  capturedAt,
  sourceLabel: "Article Forge Help Center",
  sourceCount: 1,
  bundledCount: 1,
  assets: [
    {
      id: "toolbar",
      filename: "toolbar.png",
      src: "assets/toolbar.png",
      originalUrl: "assets/toolbar.png",
      contentType: "image/png",
      bytes: 13118,
      width: 196,
      height: 344,
      alt: "The Writer toolbar includes Image, Section and Links.",
      title: "Writer toolbar",
      tags: ["section", "image", "links"],
      updatedAt: capturedAt,
      articleUse: guides[1].title,
    },
  ],
};
export const sectionExamples = {
  warning: "Copy your text before you reset. Reset discards your edits.",
  "summary-with-steps":
    "Check a draft. Open Review, select Article health and inspect each blocker.",
  "quick-answer": "Use Preview to check the layout before sharing.",
  "faq-group": "Where is my draft? It stays in this browser profile.",
  "navigation-procedure":
    "From Review, open Revision compare to see what changed.",
};
export function earlierRevision(doc) {
  const earlier = structuredClone(doc);
  earlier.content[0].content = [
    {
      type: "text",
      text: "Start typing in Writer. Article Forge saves your changes.",
    },
  ];
  return earlier;
}
export function guideHTML(guide) {
  const links = guides
    .filter((g) => g !== guide)
    .map(
      (g) =>
        '<p class="editable-copy"><a href="' +
        g.path +
        '">' +
        g.title +
        "</a></p>",
    )
    .join("");
  const image = catalog.assets[0];
  const figure =
    '<figure class="article-image" data-image-block data-asset-id="toolbar" data-image-width="25" data-crop="original" data-focal="center"><img data-asset-image src="' +
    image.src +
    '" alt="' +
    image.alt +
    '"><figcaption>' +
    image.alt +
    "</figcaption></figure>";
  const sections = guide.sections.map(([heading, text], i) => [
    heading,
    '<p class="editable-copy" contenteditable="true">' +
      text +
      "</p>" +
      (guide.id === "sections" && !i ? figure : ""),
  ]);
  sections.push(["Read next in Preview", links]);
  return (
    '<p class="editable-copy lead-copy" contenteditable="true">' +
    guide.lead +
    "</p>" +
    sections
      .map(
        ([heading, body], i) =>
          `<section class="article-section" data-section-id="guide-${i}"><header class="section-heading-row"><h2 class="editable-heading" id="guide-${i}" data-stable-anchor="guide-${i}" contenteditable="true">${heading}</h2></header><div class="section-content">${body}</div></section>`,
      )
      .join("")
  );
}
