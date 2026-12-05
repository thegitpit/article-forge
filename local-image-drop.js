export const WRITER_LOCAL_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const WRITER_LOCAL_GIF_NOTE_BYTES = 2 * 1024 * 1024;
export const WRITER_LOCAL_ASSET_DRAG_TYPE = "application/x-article-forge-asset-id";
export const WRITER_LOCAL_IMAGE_DB_NAME = "af.demo.guides-local-images-v1";
export const WRITER_LOCAL_IMAGE_STORE = "staged";

const MIME_BY_EXTENSION = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
});

const MEDIA_KIND_BY_MIME = Object.freeze({
  "image/png": "image",
  "image/jpeg": "image",
  "image/jpg": "image",
  "image/webp": "image",
  "image/gif": "gif",
});

const ACCEPTED_LABEL = "PNG, JPEG, WebP, or GIF";

const extensionOf = (filename = "") => {
  const match = /\.([a-z0-9]+)$/i.exec(String(filename).trim());
  return match ? match[1].toLowerCase() : "";
};

const normalizeContentType = (contentType = "", filename = "") => {
  const trimmed = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (trimmed && trimmed !== "application/octet-stream") return trimmed;
  return MIME_BY_EXTENSION[extensionOf(filename)] || trimmed;
};

export const writerLocalImageDragHasFiles = (dataTransfer) => {
  if (!dataTransfer) return false;
  const types = Array.from(dataTransfer.types || []);
  return types.includes("Files") || Boolean(dataTransfer.files && dataTransfer.files.length > 0);
};

export const writerLocalAssetDragActive = (dataTransfer) => {
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types || []).includes(WRITER_LOCAL_ASSET_DRAG_TYPE);
};

export const writerLocalAssetDragId = (dataTransfer) => {
  if (!writerLocalAssetDragActive(dataTransfer)) return "";
  return dataTransfer.getData(WRITER_LOCAL_ASSET_DRAG_TYPE) || "";
};

export const inspectWriterLocalImageFile = (fileLike = {}) => {
  const filename = String(fileLike.name || fileLike.filename || "image").trim() || "image";
  const byteLength = Number(fileLike.size ?? fileLike.byteLength ?? 0);
  const contentType = normalizeContentType(fileLike.type || fileLike.contentType, filename);
  const extension = extensionOf(filename);

  if (contentType === "image/svg+xml" || extension === "svg") {
    return {
      ok: false,
      code: "rejected_svg",
      filename,
      byteLength,
      contentType: contentType || "image/svg+xml",
      reason: "SVG files cannot be placed in the article. Use PNG, JPEG, WebP, or GIF instead.",
    };
  }

  const mediaKind = MEDIA_KIND_BY_MIME[contentType];
  if (!mediaKind) {
    return {
      ok: false,
      code: "rejected_type",
      filename,
      byteLength,
      contentType,
      reason: `This file type cannot be placed in the article. Use ${ACCEPTED_LABEL}.`,
    };
  }

  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return {
      ok: false,
      code: "rejected_empty",
      filename,
      byteLength,
      contentType,
      reason: "That file is empty, so it was not placed.",
    };
  }

  if (byteLength > WRITER_LOCAL_IMAGE_MAX_BYTES) {
    return {
      ok: false,
      code: "rejected_size",
      filename,
      byteLength,
      contentType,
      reason: "This image is larger than 10 MB, so it was not placed.",
    };
  }

  return {
    ok: true,
    code: "accepted",
    filename,
    byteLength,
    contentType,
    mediaKind,
    gifOverThreshold: mediaKind === "gif" && byteLength > WRITER_LOCAL_GIF_NOTE_BYTES,
  };
};

const bytesToHex = (buffer) =>
  Array.from(new Uint8Array(buffer), (value) => value.toString(16).padStart(2, "0")).join("");

export const writerLocalImageContentHash = async (bytes) => {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", view);
  return bytesToHex(digest);
};

export const writerLocalImageAssetId = (contentHash) => `local-${String(contentHash).slice(0, 16)}`;

export const writerLocalImageAssetFromStage = ({
  contentHash,
  filename,
  contentType,
  byteLength,
  mediaKind,
  objectUrl,
  createdAt,
}) => ({
  id: writerLocalImageAssetId(contentHash),
  filename,
  contentType,
  bytes: byteLength,
  createdAt: createdAt || new Date().toISOString(),
  mediaKind,
  alt: "",
  title: filename,
  tags: ["local-staged"],
  src: objectUrl,
  localStaged: true,
  contentHash,
});

export const persistableWriterDocumentJSON = (documentJSON) => {
  if (!documentJSON) return documentJSON;
  const visit = (node) => {
    if (!node || typeof node !== "object") return node;
    const next = { ...node };
    if (node.type === "assetBlock" && (node.attrs?.localStaged || String(node.attrs?.src || "").startsWith("blob:"))) {
      const attrs = { ...node.attrs, localStaged: true };
      if (String(attrs.src || "").startsWith("blob:")) delete attrs.src;
      next.attrs = attrs;
    }
    if (Array.isArray(node.content)) next.content = node.content.map(visit);
    return next;
  };
  return visit(documentJSON);
};

let writerLocalImageDbPromise = null;

const openWriterLocalImageDb = () => {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  if (!writerLocalImageDbPromise) {
    writerLocalImageDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(WRITER_LOCAL_IMAGE_DB_NAME, 1);
      request.onerror = () => reject(request.error || new Error("Unable to open local image storage."));
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(WRITER_LOCAL_IMAGE_STORE)) {
          db.createObjectStore(WRITER_LOCAL_IMAGE_STORE, { keyPath: "contentHash" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          writerLocalImageDbPromise = null;
        };
        resolve(db);
      };
    });
    writerLocalImageDbPromise.catch(() => {
      writerLocalImageDbPromise = null;
    });
  }
  return writerLocalImageDbPromise;
};

const withWriterLocalImageDb = async (run) => {
  try {
    return await run(await openWriterLocalImageDb());
  } catch (error) {
    if (error?.name !== "InvalidStateError") throw error;
    writerLocalImageDbPromise = null;
    return run(await openWriterLocalImageDb());
  }
};

export const putWriterLocalImageBytes = async (record) => {
  await withWriterLocalImageDb((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(WRITER_LOCAL_IMAGE_STORE, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Unable to save the local image."));
    tx.onabort = () => reject(tx.error || new Error("Unable to save the local image."));
    tx.objectStore(WRITER_LOCAL_IMAGE_STORE).put(record);
  }));
};

export const getWriterLocalImageBytes = async (contentHash) => withWriterLocalImageDb((db) => new Promise((resolve, reject) => {
  const tx = db.transaction(WRITER_LOCAL_IMAGE_STORE, "readonly");
  tx.onerror = () => reject(tx.error || new Error("Unable to read the local image."));
  tx.onabort = () => reject(tx.error || new Error("Unable to read the local image."));
  const request = tx.objectStore(WRITER_LOCAL_IMAGE_STORE).get(contentHash);
  request.onsuccess = () => resolve(request.result || null);
  request.onerror = () => reject(request.error || new Error("Unable to read the local image."));
}));
