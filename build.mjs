import {
  readFile,
  writeFile,
  copyFile,
  mkdir,
  rm,
  readdir,
  realpath,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { guides } from "./guides.js";
import { createArticleHealthLinkAuthority } from "./article-health-link-authority.js";
import { validateDemoAllowlist } from "./scripts/package-demo.mjs";
const out = "dist-demo";
await rm(out, { recursive: true, force: true });
await mkdir(out + "/assets", { recursive: true });
const paths = guides.map((g) => g.path);
await writeFile(
  out + "/routes.mjs",
  "export const guidePaths = " + JSON.stringify(paths) + ";\n",
);
const assets = [
  "af-mark-square.svg",
  "af-mark.svg",
  "af-mark-128.png",
  "af-lockup-320.png",
  "af-wordmark-320.png",
  "toolbar.png",
];
for (const f of [
  "LICENSE",
  "index.html",
  "styles.css",
  "brand-tokens.css",
  "robots.txt",
  ...assets.map((a) => "assets/" + a),
])
  await copyFile(f, out + "/" + f);
for (const f of ["serve.mjs", "README.txt"])
  await copyFile("demo/" + f, out + "/" + f);
const font = "node_modules/@fontsource-variable/atkinson-hyperlegible-next/";
await copyFile(font + "LICENSE", out + "/assets/atkinson-hyperlegible-next-OFL.txt");
await copyFile(
  font + "files/atkinson-hyperlegible-next-latin-wght-normal.woff2",
  out + "/assets/atkinson-hyperlegible-next-latin-wght-normal.woff2",
);
await copyFile(
  font + "files/atkinson-hyperlegible-next-latin-wght-italic.woff2",
  out + "/assets/atkinson-hyperlegible-next-latin-wght-italic.woff2",
);
const authority = createArticleHealthLinkAuthority({
  rewrites: ["/", ...paths].map((source) => ({ source })),
  assetPaths: assets.map((a) => "assets/" + a),
  coveredNamespaces: ["/"],
});
const png = await readFile("assets/toolbar.png");
const { version: packageVersion } = JSON.parse(await readFile("package.json", "utf8"));
let revision = "unversioned";
try {
  revision = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch {
  // Source archives can build without Git metadata.
}
const digest = createHash("sha256")
  .update(await readFile("guides.js"))
  .update(png)
  .digest("hex");
const result = await build({
  entryPoints: ["app.js"],
  bundle: true,
  outfile: out + "/app.js",
  metafile: true,
  minifySyntax: true,
  legalComments: "inline",
  target: ["chrome120", "safari17"],
  define: {
    __PACKAGE_VERSION__: JSON.stringify(packageVersion),
    __SOURCE_REVISION__: JSON.stringify(revision),
    __CATALOG_DIGEST__: JSON.stringify(digest),
    __TOOLBAR_PNG__: JSON.stringify(png.toString("base64")),
    __ARTICLE_HEALTH_LINK_AUTHORITY__: JSON.stringify(authority),
  },
});
// Follow the actual browser bundle, including transitive packages and nested pnpm links.
const roots = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  if (!input.replaceAll("\\", "/").includes("node_modules/")) continue;
  const file = (await realpath(input)).replaceAll("\\", "/");
  const marker = "/node_modules/";
  const markerIndex = file.lastIndexOf(marker);
  if (markerIndex === -1) continue;
  const parts = file.slice(markerIndex + marker.length).split("/");
  roots.add(
    file.slice(0, markerIndex + marker.length) +
      parts.slice(0, parts[0].startsWith("@") ? 2 : 1).join("/"),
  );
}
const notices = [];
for (const root of roots) {
  const pkg = JSON.parse(await readFile(root + "/package.json"));
  const files = (await readdir(root))
    .filter((f) => /^(licen[cs]e|notice|copying)(\.|$)/i.test(f))
    .sort();
  if (!files.length) throw Error("Missing license: " + pkg.name);
  notices.push(
    pkg.name +
      " " +
      pkg.version +
      "\n" +
      (
        await Promise.all(files.map((f) => readFile(root + "/" + f, "utf8")))
      ).join("\n"),
  );
}
await writeFile(out + "/NOTICES.txt", notices.sort().join("\n\n"));
await validateDemoAllowlist(
  out,
  JSON.parse(await readFile("demo/package-allowlist.json")),
);

// Keep the notices in source distributions synchronized with shipped dependencies.
for (const file of ["NOTICES.txt", "assets/atkinson-hyperlegible-next-OFL.txt"]) {
  if (!(await readFile(file)).equals(await readFile(out + "/" + file))) {
    throw Error("Review the generated notices and update " + file);
  }
}
