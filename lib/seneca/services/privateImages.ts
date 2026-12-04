/**
 * Seneca's photos are private. A Firebase download URL carries a token that
 * lets anyone holding the link fetch the file, so uploads store a token-free
 * URL instead and the app fetches the bytes with the signed-in session
 * (getBlob), which the owner-only Storage rules check on every read.
 */
import { getBlob, ref } from "firebase/storage";
import { getEnv, storage } from "./firebase";

const bucket = () => getEnv("FIREBASE_STORAGE_BUCKET");
const PREFIX = "https://firebasestorage.googleapis.com/v0/b/";

export const privateImageUrl = (path: string) =>
  `${PREFIX}${bucket()}/o/${encodeURIComponent(path)}?alt=media`;

/** The Storage path of a token-free Seneca URL, or null for anything else. */
export function privateImagePath(src: string | null | undefined): string | null {
  if (!src || !src.startsWith(PREFIX)) return null;
  try {
    const url = new URL(src);
    const match = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(url.pathname);
    if (!match || match[1] !== bucket() || url.searchParams.has("token")) return null;
    const path = decodeURIComponent(match[2]);
    return /^users\/[A-Za-z0-9]{20,40}\/(uploads|wealth-receipts)\/[\w-]+\.jpg$/.test(path) ? path : null;
  } catch {
    return null;
  }
}

const loaded = new Map<string, Promise<string>>();

/** A blob: URL for a private image, fetched once per page. */
export function loadPrivateImage(path: string): Promise<string> {
  let pending = loaded.get(path);
  if (!pending) {
    pending = getBlob(ref(storage, path)).then((blob) => URL.createObjectURL(blob));
    pending.catch(() => loaded.delete(path));
    loaded.set(path, pending);
  }
  return pending;
}

/** Point an <img> at the private file it names; leave other images alone. */
export function showPrivateImage(img: HTMLImageElement, src: string) {
  const path = privateImagePath(src);
  if (!path) { if (img.getAttribute("src") !== src) img.setAttribute("src", src); return; }
  img.dataset.privateSrc = src;
  img.removeAttribute("src");
  img.setAttribute("aria-busy", "true");
  loadPrivateImage(path)
    .then((blobUrl) => { if (img.dataset.privateSrc === src) img.src = blobUrl; })
    .catch(() => { if (img.dataset.privateSrc === src) img.alt = img.alt || "This photo couldn't be loaded."; })
    .finally(() => img.removeAttribute("aria-busy"));
}

/** Load private images inside rendered HTML, including ones added later. */
export function watchPrivateImages(root: HTMLElement): () => void {
  const scan = () => root.querySelectorAll<HTMLImageElement>("img[src]").forEach((img) => {
    const src = img.getAttribute("src")!;
    if (privateImagePath(src)) showPrivateImage(img, src);
  });
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  return () => observer.disconnect();
}
