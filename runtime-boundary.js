export const WRITER_RUNTIME_BOUNDARY_VERSION = "article-forge-writer-runtime-boundary.v1";
export const WRITER_RUNTIME_MODES = Object.freeze({
  demo: "demo",
  production: "production",
});
export const DEMO_STORAGE_PREFIX = "af.demo.";
export const WRITER_DEMO_STORAGE_PREFIX = `${DEMO_STORAGE_PREFIX}guides.`;

export const DEMO_STORAGE_KINDS = new Set([
  "html",
  "workflow",
  "tiptap-v1",
  "title",
  "revision-baseline",
  "revision-checkpoint",
]);

export const writerRuntimeMode = () => WRITER_RUNTIME_MODES.demo;
export const demoStorageKey = (documentId, kind) => {
  const safeDocumentId = String(documentId || "").trim();
  if (!/^[a-z0-9-]+$/u.test(safeDocumentId)) {
    throw new Error("Demo storage requires a stable document id.");
  }
  if (!DEMO_STORAGE_KINDS.has(kind)) {
    throw new Error("Demo storage kind is not owned by Writer.");
  }
  return `${WRITER_DEMO_STORAGE_PREFIX}${safeDocumentId}.${kind}`;
};

const createScopedDemoStorage = (storage, assertOwnedKey) => {
  if (!storage) return null;
  return Object.freeze({
    getItem(key) {
      assertOwnedKey(key);
      return storage.getItem(key);
    },
    setItem(key, value) {
      assertOwnedKey(key);
      storage.setItem(key, value);
    },
    removeItem(key) {
      assertOwnedKey(key);
      storage.removeItem(key);
    },
  });
};

const assertWriterStorageKey = (key) => {
  const candidate = String(key);
  const ownedPath = candidate.startsWith(WRITER_DEMO_STORAGE_PREFIX)
    ? candidate.slice(WRITER_DEMO_STORAGE_PREFIX.length)
    : "";
  const ownedKind = [...DEMO_STORAGE_KINDS].find((kind) => ownedPath.endsWith(`.${kind}`));
  const documentId = ownedKind ? ownedPath.slice(0, -(`.${ownedKind}`.length)) : "";
  if (!ownedKind || !/^[a-z0-9-]+$/u.test(documentId)) {
    throw new Error("Writer may access only Writer document browser-storage keys.");
  }
};

export const createDemoStorage = storage => createScopedDemoStorage(storage, assertWriterStorageKey);
