import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultBuildDirectory = resolve(repositoryRoot, "dist-demo");
const defaultArtifactDirectory = resolve(repositoryRoot, ".artifacts", "demo-package");
const allowlistPath = resolve(repositoryRoot, "demo", "package-allowlist.json");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalizedRelative = (root, path) => relative(root, path).replaceAll("\\", "/");
const listFiles = async (root, current = root) => {
  const entries = await readdir(current, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const path = resolve(current, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(root, path));
    else if (entry.isFile()) files.push(normalizedRelative(root, path));
    else throw new Error(`Unsupported package entry: ${normalizedRelative(root, path)}`);
  }
  return files.sort();
};

export const validateDemoAllowlist = async (buildDirectory, allowlist) => {
  assert.equal(allowlist?.schema_version, "article-forge-preservation-allowlist.v1", "recognized demo allowlist schema");
  assert.ok(Array.isArray(allowlist.files) && allowlist.files.length > 0, "demo allowlist has files");
  const expected = [...allowlist.files].sort();
  assert.equal(new Set(expected).size, expected.length, "demo allowlist has no duplicate paths");
  expected.forEach((path) => assert.match(path, /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/u));
  const actual = await listFiles(buildDirectory);
  assert.deepEqual(actual, expected, `demo output differs from the reviewed allowlist\nexpected: ${expected.join("\n")}\nactual: ${actual.join("\n")}`);
  return actual;
};

const writeOctal = (buffer, offset, length, value) => {
  const octal = Math.max(0, Number(value)).toString(8).padStart(length - 1, "0").slice(-(length - 1));
  buffer.write(`${octal}\0`, offset, length, "ascii");
};

const tarHeader = (name, size, modifiedAtSeconds) => {
  const header = Buffer.alloc(512);
  let filename = name;
  let prefix = "";
  if (Buffer.byteLength(filename) > 100) {
    const slash = filename.lastIndexOf("/");
    prefix = filename.slice(0, slash);
    filename = filename.slice(slash + 1);
  }
  if (Buffer.byteLength(filename) > 100 || Buffer.byteLength(prefix) > 155) {
    throw new Error(`Archive path is too long: ${name}`);
  }
  header.write(filename, 0, 100, "utf8");
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, modifiedAtSeconds);
  header.fill(0x20, 148, 156);
  header.write("0", 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  header.write("root", 265, 4, "ascii");
  header.write("root", 297, 4, "ascii");
  header.write(prefix, 345, 155, "utf8");
  writeOctal(header, 148, 8, [...header].reduce((total, byte) => total + byte, 0));
  return header;
};

const createTarGzip = async (root, packageDirectoryName, files, modifiedAtSeconds) => {
  const chunks = [];
  for (const path of files) {
    const bytes = await readFile(resolve(root, path));
    chunks.push(tarHeader(`${packageDirectoryName}/${path}`, bytes.length, modifiedAtSeconds), bytes);
    const padding = (512 - (bytes.length % 512)) % 512;
    if (padding) chunks.push(Buffer.alloc(padding));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks), { level: 9, mtime: 0 });
};

export const packageDemo = async ({
  buildDirectory = defaultBuildDirectory,
  artifactDirectory = defaultArtifactDirectory,
  runBuild = true,
  buildTimestamp = new Date().toISOString(),
} = {}) => {
  if (runBuild) {
    const build = spawnSync(process.execPath, ["build.mjs"], { cwd: repositoryRoot, encoding: "utf8" });
    if (build.status !== 0) throw new Error(`Preservation build failed.\n${build.stdout}${build.stderr}`);
  }
  const allowlist = JSON.parse(await readFile(allowlistPath, "utf8"));
  const files = await validateDemoAllowlist(buildDirectory, allowlist);
  const packageConfig = JSON.parse(await readFile(resolve(repositoryRoot, "package.json"), "utf8"));
  const gitCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const gitStatus = execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const dirty = gitStatus.length > 0;
  if (dirty) process.stderr.write("WARNING: preservation package provenance records git_dirty=true.\n");
  const pnpmVersion = execFileSync("corepack", ["pnpm", "--version"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    shell: process.platform === "win32",
  }).trim();
  const shortCommit = gitCommit.slice(0, 12);
  const baseName = `article-forge-demo-${packageConfig.version}-${shortCommit}`;
  const archiveName = `${baseName}.tar.gz`;
  const modifiedAtSeconds = Math.floor(Date.parse(buildTimestamp) / 1000);
  assert.ok(Number.isFinite(modifiedAtSeconds), "build timestamp is a valid ISO date");
  const fileRecords = [];
  for (const path of files) {
    const bytes = await readFile(resolve(buildDirectory, path));
    const details = await stat(resolve(buildDirectory, path));
    fileRecords.push({ path, sha256: sha256(bytes), bytes: details.size });
  }
  const archive = await createTarGzip(buildDirectory, baseName, files, modifiedAtSeconds);
  await rm(artifactDirectory, { recursive: true, force: true });
  await mkdir(artifactDirectory, { recursive: true });
  await writeFile(resolve(artifactDirectory, archiveName), archive);
  const archiveSha256 = sha256(archive);
  const provenance = {
    schema_version: "article-forge-preservation-provenance.v1",
    package_version: packageConfig.version,
    git_commit: gitCommit,
    git_dirty: dirty,
    node_version: process.version,
    pnpm_version: pnpmVersion,
    build_timestamp: buildTimestamp,
    build_command: "corepack pnpm package:demo",
    archive: archiveName,
    archive_sha256: archiveSha256,
    files: fileRecords,
  };
  await writeFile(resolve(artifactDirectory, "PROVENANCE.json"), `${JSON.stringify(provenance, null, 2)}\n`, "utf8");
  const sums = [
    `${archiveSha256}  ${archiveName}`,
    ...fileRecords.map(({ path, sha256: digest }) => `${digest}  ${baseName}/${path}`),
  ];
  await writeFile(resolve(artifactDirectory, "SHA256SUMS"), `${sums.join("\n")}\n`, "utf8");
  return { archiveName, archiveSha256, artifactDirectory, packageDirectoryName: baseName, provenance };
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await packageDemo();
  process.stdout.write(`${JSON.stringify({
    status: "packaged",
    archive: result.archiveName,
    sha256: result.archiveSha256,
    git_dirty: result.provenance.git_dirty,
  }, null, 2)}\n`);
}
