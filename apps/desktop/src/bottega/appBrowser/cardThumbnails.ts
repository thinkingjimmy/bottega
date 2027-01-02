/**
 * [INPUT]: Eligible image elements in a visible card and the approved thumbnail origin and paths.
 * [OUTPUT]: Small WebP fallbacks and optional host cache references. Source URLs stay in the guest.
 * [POS]: Isolated App Browser preload, outside the App iframe and its network sandbox.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { AppBrowserObserveManifest, AppBrowserThumbnail } from "@t3tools/contracts/bottega";

type ThumbnailRules = NonNullable<AppBrowserObserveManifest["thumbnails"]>;
type Kind = AppBrowserThumbnail["kind"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function cardImageSource(element: Element, rules: ThumbnailRules) {
  let source: string | undefined;
  if (element.localName === "img") {
    source = (element as HTMLImageElement).currentSrc || element.getAttribute("src") || undefined;
  } else if (element.localName === "video") {
    source = element.getAttribute("poster") ?? undefined;
  }
  if (!source && element instanceof HTMLElement && element.hasAttribute("style")) {
    // Feeds may paint a cover directly on a player or beside an accessibility image.
    const background = element.style.backgroundImage;
    source = /^url\("([^"]+)"\)$/.exec(background)?.[1];
  }
  if (!source || source.length > 2048) return null;
  const url = URL.parse(source);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.origin !== rules.origin ||
    url.username ||
    url.password
  ) {
    return null;
  }
  const rule = rules.paths.find(({ prefix }) => url.pathname.startsWith(prefix + "/"));
  if (!rule) return null;
  url.hash = "";
  return { url: url.href, kind: rule.kind };
}

type SavePreview = (bytes: Uint8Array) => Promise<string | null>;
type Preview = Pick<AppBrowserThumbnail, "dataUrl" | "ref">;

// Rasterize before handing pixels to the host. Do not preserve EXIF, animation or embedded data.
async function cachePreview(
  image: ImageBitmap,
  mime: string,
  save: SavePreview,
  signal: AbortSignal,
) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context || signal.aborted) return;
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const limit = 1024 * 1024;
  let blob: Blob | null = null;
  for (const edge of [2048, 1280]) {
    if (signal.aborted) return;
    const scale = Math.min(1, edge / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Preserve screenshot text and pixel dimensions before reducing the long edge.
    if (mime === "image/png" && edge === 2048) {
      blob = await encode("image/png", 1);
      if (blob && blob.size <= limit) break;
      if (signal.aborted) return;
    }
    blob = await encode("image/webp", edge === 2048 ? 0.94 : 0.86);
    if (edge === 2048 && blob && blob.size > limit && !signal.aborted) {
      blob = await encode("image/webp", 0.84);
    }
    if (blob && blob.size <= limit) break;
  }
  if (!blob || blob.size > limit || signal.aborted) return;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return signal.aborted ? undefined : ((await save(bytes)) ?? undefined);
}

async function thumbnail(
  url: string,
  kind: Kind,
  budget: number,
  signal: AbortSignal,
  publish: (preview: Preview | null) => void,
  save?: SavePreview,
): Promise<Preview | null> {
  // oxlint-disable-next-line effecttsgo/global-fetch -- The isolated preload uses the page cache and CORS, without a Node runtime.
  const response = await fetch(url, {
    cache: "force-cache",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  });
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (
    !response.ok ||
    !mime ||
    !/^image\/(jpeg|png|webp|avif|gif)$/.test(mime) ||
    Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES
  ) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_IMAGE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const image = await createImageBitmap(new Blob(chunks, { type: mime }));
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return null;
    const edge = kind === "avatar" ? 96 : 480;
    let scale = Math.min(1, edge / Math.max(image.width, image.height));
    for (const quality of [0.86, 0.8, 0.72, 0.65]) {
      if (signal.aborted) return null;
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const preview = canvas.toDataURL("image/webp", quality);
      if (preview.length <= budget) {
        if (!save || kind === "avatar") return { dataUrl: preview };
        // The player may lose its poster before the sharper copy reaches disk.
        publish({ dataUrl: preview });
        const ref = await cachePreview(image, mime, save, signal).catch(() => undefined);
        return { dataUrl: preview, ref };
      }
      scale *= Math.sqrt(budget / preview.length) * 0.9;
    }
    return null;
  } finally {
    image.close();
  }
}

export function createCardThumbnailCache(onReady: () => void, save?: SavePreview) {
  // A late avatar or a change in grid size only affects the small inline copy.
  const cache = new Map<string, { preview: Preview | null; failedBudget: number }>();
  const loading = new Set<string>();
  const controller = new AbortController();
  const { signal } = controller;
  return {
    read(url: string, kind: Kind, budget: number) {
      const key = kind + ":" + url;
      const cached = cache.get(key);
      const previous = cached?.preview;
      if (previous?.dataUrl && previous.dataUrl.length <= budget) return previous;
      if (cached && budget <= cached.failedBudget) return undefined;
      if (loading.has(key) || loading.size >= 6 || signal.aborted) return undefined;
      loading.add(key);
      const publish = (data: Preview | null) => {
        if (signal.aborted) return;
        if (cache.size >= 128 && !cache.has(key)) cache.delete(cache.keys().next().value!);
        const preview = data && previous?.ref ? { ...data, ref: previous.ref } : data;
        cache.set(key, { preview: preview ?? previous ?? null, failedBudget: data ? 0 : budget });
        // Reproject the current visible cards, never send a captured or recycled node.
        onReady();
      };
      void thumbnail(url, kind, budget, signal, publish, previous?.ref ? undefined : save)
        .catch(() => null)
        .then((data) => {
          loading.delete(key);
          publish(data);
        });
      return undefined;
    },
    dispose() {
      controller.abort();
      cache.clear();
    },
  };
}
