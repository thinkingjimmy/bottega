/**
 * [INPUT]: A DOM card root Element and the validated AppBrowserObserveManifest config.
 * [OUTPUT]: A sanitized card with canonical paths, text, markers and optional preview references within the 32 KiB limit.
 * [POS]: DOM projector shared by the isolated guest preload observer and jsdom tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  AppBrowserNodeMarker,
  AppBrowserObserveManifest,
  AppBrowserSanitizedNode,
  AppBrowserThumbnail,
} from "@t3tools/contracts/bottega";
import { cardImageSource, type createCardThumbnailCache } from "./cardThumbnails.ts";

const ALLOWED_TAGS = new Set([
  "article",
  "section",
  "div",
  "span",
  "p",
  "a",
  "time",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "li",
  "b",
  "strong",
  "em",
  "br",
  "img",
]);

const FORBIDDEN_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "frame",
  "object",
  "embed",
  "form",
  "input",
  "textarea",
  "select",
  "option",
  "svg",
  "canvas",
  "video",
  "audio",
]);

const MAX_WALK_NODES = 1_500;
const MAX_WALK_DEPTH = 40;
const MAX_IMG_ALT_CHARS = 16;
const MAX_ARIA_LABEL_CHARS = 120;
const MAX_DATETIME_CHARS = 64;
const ENVELOPE_HEADROOM_BYTES = 512;
// Mirror the contract here because the isolated preload does not load the schema runtime.
const MAX_CONTENT_BYTES = 32_768;
const PLACEHOLDER_RE = /^\{([a-z][a-z0-9_]{0,23})\}$/;
const TEXT_ENCODER = new TextEncoder();

export interface CardSnapshotProjectorConfig {
  readonly origin: string;
  readonly allowedLinks: readonly string[];
  readonly exclude?: readonly string[] | undefined;
  readonly nodeMarkers?: readonly AppBrowserNodeMarker[] | undefined;
  readonly maxSnapshotBytes?: number | undefined;
  readonly thumbnails?: AppBrowserObserveManifest["thumbnails"];
  readonly readThumbnail?: ReturnType<typeof createCardThumbnailCache>["read"] | undefined;
}

export interface ProjectedCardSnapshot {
  readonly snapshot: AppBrowserSanitizedNode | null;
  readonly bodyTruncated: boolean;
  readonly structuralTruncated: boolean;
  readonly bytes: number;
}

/** Normalize a pathname to canonical form (leading `/`, no trailing `/` except `/`). */
export function normalizePreloadPathname(pathname: string): string | null {
  if (
    !pathname.startsWith("/") ||
    pathname.includes("\\") ||
    pathname.includes("?") ||
    pathname.includes("#")
  ) {
    return null;
  }
  if (pathname === "/") return "/";
  const segments = pathname.split("/");
  const clean: string[] = [];
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i]!;
    if (seg === "" && i === segments.length - 1 && segments.length > 2) continue;
    if (seg === "" || seg === "." || seg === "..") return null;
    clean.push(seg);
  }
  return "/" + clean.join("/");
}

/** Match a normalized pathname against a validated browser path template without Effect imports. */
function matchPreloadPathTemplate(template: string, rawPathname: string): boolean {
  const pathname = normalizePreloadPathname(rawPathname);
  if (pathname === null) return false;
  if (template === "/") return pathname === "/";
  if (pathname === "/") return false;
  const templateSegments = template.slice(1).split("/");
  const pathSegments = pathname.slice(1).split("/");
  if (templateSegments.length !== pathSegments.length) return false;
  for (let i = 0; i < templateSegments.length; i++) {
    const tSeg = templateSegments[i]!;
    const pSeg = pathSegments[i]!;
    const placeholder = PLACEHOLDER_RE.exec(tSeg);
    if (!placeholder) {
      if (tSeg !== pSeg) return false;
      continue;
    }
    const kind = placeholder[1]!;
    if (kind === "digits") {
      if (!/^\d{1,32}$/.test(pSeg)) return false;
    } else if (kind === "handle") {
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(pSeg)) return false;
    } else if (pSeg.length === 0 || pSeg.length > 128 || /[?#\\/]/.test(pSeg)) {
      return false;
    }
  }
  return true;
}

export function normalizeAllowedLink(
  rawUrl: string | null,
  origin: string,
  allowedLinks: readonly string[],
): string | null {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, origin);
  } catch {
    return null;
  }
  if (parsed.origin !== origin) return null;
  const canonical = normalizePreloadPathname(parsed.pathname);
  if (!canonical) return null;
  return allowedLinks.some((template) => matchPreloadPathTemplate(template, canonical))
    ? canonical
    : null;
}

function matchesAnyExclude(element: Element, exclude: readonly string[]): boolean {
  for (const selector of exclude) {
    try {
      if (element.matches(selector)) return true;
    } catch {
      // Ignore malformed selectors defensively.
    }
  }
  return false;
}

export function isEditableOrHiddenElement(element: Element, decorative = false): boolean {
  const editable = element.getAttribute("contenteditable");
  if (editable !== null && editable.toLowerCase() !== "false") return true;
  if (!decorative && element.getAttribute("aria-hidden") === "true") return true;
  if (element.hasAttribute("hidden")) return true;
  if (typeof HTMLElement !== "undefined" && element instanceof HTMLElement) {
    if (element.isContentEditable) return true;
    const style = element.style;
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      style.getPropertyValue("content-visibility").trim().toLowerCase() === "hidden"
    )
      return true;
  }
  const view = element.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === "function") {
    try {
      const computed = view.getComputedStyle(element);
      const contentVisibility = (
        computed.getPropertyValue("content-visibility") ||
        (computed as CSSStyleDeclaration & { contentVisibility?: string }).contentVisibility ||
        ""
      )
        .trim()
        .toLowerCase();
      if (
        computed.display === "none" ||
        computed.visibility === "hidden" ||
        computed.visibility === "collapse" ||
        computed.opacity === "0" ||
        contentVisibility === "hidden"
      ) {
        return true;
      }
    } catch {
      // Ignore synthetic elements without style computation support.
    }
  }
  return false;
}

function inViewport(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  if (
    !view ||
    element.checkVisibility?.({
      contentVisibilityAuto: true,
      checkVisibilityCSS: true,
      checkOpacity: true,
    }) === false
  )
    return false;
  const rect = element.getBoundingClientRect();
  return (
    Math.min(rect.right, view.innerWidth) > Math.max(rect.left, 0) &&
    Math.min(rect.bottom, view.innerHeight) > Math.max(rect.top, 0)
  );
}

function hasExcludedHiddenOrEditableAncestor(
  rootElement: Element,
  exclude: readonly string[],
): boolean {
  let parent = rootElement.parentElement;
  while (parent) {
    if (isEditableOrHiddenElement(parent)) return true;
    if (exclude.length > 0 && matchesAnyExclude(parent, exclude)) return true;
    parent = parent.parentElement;
  }
  return false;
}

function matchMarkerTags(
  element: Element,
  markers: readonly AppBrowserNodeMarker[],
): string[] | undefined {
  if (markers.length === 0) return undefined;
  let tags: string[] | undefined;
  for (const marker of markers) {
    const rawValue = element.getAttribute(marker.attr);
    if (typeof rawValue !== "string" || rawValue.length === 0) continue;
    const prefixOk = marker.prefix === undefined || rawValue.startsWith(marker.prefix);
    const suffixOk = marker.suffix === undefined || rawValue.endsWith(marker.suffix);
    if (prefixOk && suffixOk) {
      tags ??= [];
      if (!tags.includes(marker.tag)) tags.push(marker.tag);
    }
  }
  return tags;
}

interface MutableSanitizedNode {
  tag?: string;
  text?: string;
  role?: string;
  testId?: string;
  ariaLabel?: string;
  dateTime?: string;
  alt?: string;
  thumbnail?: AppBrowserThumbnail;
  path?: string;
  tags?: string[];
  children?: MutableSanitizedNode[];
}

function utf8Bytes(value: unknown): number {
  return TEXT_ENCODER.encode(JSON.stringify(value)).byteLength;
}

function truncateTextNodes(
  node: MutableSanitizedNode,
  maxChars: number,
  bodyOnly: boolean,
  inBody: boolean,
): boolean {
  const taggedBody = inBody || Boolean(node.tags?.includes("text") || node.tags?.includes("body"));
  let changed = false;
  if (typeof node.text === "string" && (!bodyOnly || taggedBody) && node.text.length > maxChars) {
    node.text = node.text.slice(0, maxChars);
    changed = true;
  }
  if (node.children) {
    for (const child of node.children) {
      if (truncateTextNodes(child, maxChars, bodyOnly, taggedBody)) changed = true;
    }
  }
  return changed;
}

/**
 * Project a DOM card element into a sanitized, bounded snapshot tree.
 * Strips forbidden/hidden/editable/excluded subtrees, raw `id`, `src`, `style`, `class`, and query/hash params.
 * Enforces fail-closed truncation: trims body text first (`bodyTruncated: true`), and drops the card
 * (`structuralTruncated: true, snapshot: null`) if structural size still exceeds the byte budget.
 */
export function projectCardSnapshot(
  rootElement: Element,
  config: CardSnapshotProjectorConfig,
): ProjectedCardSnapshot {
  const exclude = config.exclude ?? [];
  const markers = config.nodeMarkers ?? [];
  const maxBytes = Math.min(
    MAX_CONTENT_BYTES,
    Math.max(1_024, config.maxSnapshotBytes ?? MAX_CONTENT_BYTES),
  );
  const treeBudget = maxBytes - ENVELOPE_HEADROOM_BYTES;

  let walkedNodes = 0;
  let walkOverflow = false;
  const images = new Map<
    string,
    { node: MutableSanitizedNode; kind: AppBrowserThumbnail["kind"] }
  >();
  let avatars = 0;
  let media = 0;
  let hasPreviewNodes = false;
  // Match covers through layout wrappers, but never across nested article or link boundaries.
  const videoGroups = new Map<Element, { players: MutableSanitizedNode[]; covers: number }>();
  const rules = config.readThumbnail && config.thumbnails;
  const videos = rules?.paths.some(({ kind }) => kind === "video");

  function walk(
    node: Node,
    isRoot: boolean,
    depth: number,
    decorative = false,
  ): MutableSanitizedNode | null {
    if (walkOverflow) return null;
    if (depth > MAX_WALK_DEPTH) {
      walkOverflow = true;
      return null;
    }
    if (node.nodeType === 3) {
      if (decorative) return null;
      const value = node.nodeValue;
      if (!value || value.trim().length === 0) return null;
      walkedNodes++;
      if (walkedNodes > MAX_WALK_NODES) {
        walkOverflow = true;
        return null;
      }
      return { text: value };
    }
    if (node.nodeType !== 1) return null;
    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    const poster = tag === "video" && videos;
    if (FORBIDDEN_TAGS.has(tag) && !poster) return null;
    // aria-hidden suppresses accessibility text, but the page may still paint an avatar or cover.
    // Only visible preview slots can leave such a subtree, never its labels, links or text.
    const imagesOnly =
      decorative || (!!rules && !isRoot && element.getAttribute("aria-hidden") === "true");
    if (isEditableOrHiddenElement(element, imagesOnly)) return null;
    if (!isRoot && exclude.length > 0 && matchesAnyExclude(element, exclude)) return null;

    if (++walkedNodes > MAX_WALK_NODES) {
      walkOverflow = true;
      return null;
    }

    const emitTag = !imagesOnly && ALLOWED_TAGS.has(tag) ? tag : "span";
    const out: MutableSanitizedNode = { tag: emitTag };
    const source = rules && cardImageSource(element, rules);
    const kind = poster ? "video" : source?.kind;
    const visible = !imagesOnly || (!!(source || poster) && inViewport(element));
    // A playing video can lose its poster. Pair each bare player with at most one
    // separate cover, in either DOM order. Never inspect the stream or its children.
    if (kind === "video" && visible && (poster ? !source : source && !images.has(source.url))) {
      const group =
        element.closest('article, [role="article"], [role="link"], [role="group"], figure') ??
        rootElement;
      let slots = videoGroups.get(group);
      if (!slots) {
        slots = { players: [], covers: 0 };
        videoGroups.set(group, slots);
      }
      if (poster) {
        if (slots.covers > 0) {
          slots.covers--;
          return null;
        }
        if (media >= 4) return null;
        out.thumbnail = { kind: "video" };
        slots.players.push(out);
        media++;
      } else {
        const player = slots.players.pop();
        if (player) {
          delete player.thumbnail;
          media--;
        } else {
          slots.covers++;
        }
      }
    }
    const include =
      visible && source && !images.has(source.url) && (kind === "avatar" ? avatars < 1 : media < 4);
    if (include && kind) {
      images.set(source.url, { node: out, kind });
      if (kind === "avatar") avatars++;
      else media++;
    }
    if (poster) {
      if (!include && !out.thumbnail) return null;
      hasPreviewNodes = true;
      return out;
    }
    if (imagesOnly) {
      const children = walkChildren(element, depth, true);
      if (!include && children.length === 0) return null;
      hasPreviewNodes = true;
      if (children.length > 0) out.children = children;
      return out;
    }

    const role = element.getAttribute("role")?.trim();
    if (role) out.role = role.slice(0, 64);

    const testId = element.getAttribute("data-testid")?.trim();
    if (testId) out.testId = testId.slice(0, 80);

    const ariaLabel = element.getAttribute("aria-label")?.trim();
    if (ariaLabel) out.ariaLabel = ariaLabel.slice(0, MAX_ARIA_LABEL_CHARS);

    if (tag === "time") {
      const dateTime = element.getAttribute("datetime")?.trim();
      if (dateTime) out.dateTime = dateTime.slice(0, MAX_DATETIME_CHARS);
    }

    if (tag === "img") {
      const alt = element.getAttribute("alt");
      if (alt && alt.trim().length > 0 && alt.length <= MAX_IMG_ALT_CHARS) {
        out.alt = alt;
      }
    }

    const matchedTags = matchMarkerTags(element, markers);
    if (matchedTags && matchedTags.length > 0) {
      out.tags = matchedTags;
    }

    const rawHref = isRoot
      ? (element.getAttribute("data-href") ?? (tag === "a" ? element.getAttribute("href") : null))
      : tag === "a"
        ? element.getAttribute("href")
        : null;
    const normalizedPath = normalizeAllowedLink(rawHref, config.origin, config.allowedLinks);
    if (normalizedPath) out.path = normalizedPath;

    if (tag !== "img" && tag !== "br") {
      const children = walkChildren(element, depth, false);
      if (children.length > 0) out.children = children;
    }
    return out;
  }

  function walkChildren(element: Element, depth: number, decorative: boolean) {
    const children: MutableSanitizedNode[] = [];
    for (let child = element.firstChild; child && !walkOverflow; child = child.nextSibling) {
      const projected = walk(child, false, depth + 1, decorative);
      if (projected) children.push(projected);
    }
    return children;
  }

  if (
    (exclude.length > 0 && matchesAnyExclude(rootElement, exclude)) ||
    hasExcludedHiddenOrEditableAncestor(rootElement, exclude)
  ) {
    return { snapshot: null, bodyTruncated: false, structuralTruncated: false, bytes: 0 };
  }

  const tree = walk(rootElement, true, 0);
  if (walkOverflow) {
    if (rules) return projectCardSnapshot(rootElement, { ...config, readThumbnail: undefined });
    return {
      snapshot: null,
      bodyTruncated: false,
      structuralTruncated: true,
      bytes: maxBytes + 1,
    };
  }
  if (!tree) {
    return { snapshot: null, bodyTruncated: false, structuralTruncated: false, bytes: 0 };
  }

  let bytes = utf8Bytes(tree);
  if (hasPreviewNodes && bytes > treeBudget) {
    // A synthetic preview node must never displace a post that fits without it.
    return projectCardSnapshot(rootElement, { ...config, readThumbnail: undefined });
  }
  if (bytes <= treeBudget) {
    // Images use spare space only. Do not lose text or structural markers to a preview.
    const available = Math.max(0, treeBudget - bytes - images.size * (rules?.cache ? 128 : 64));
    const avatarBudget = Math.min(4096, Math.floor(available / 1024) * 1024);
    const perImage = (available - avatars * avatarBudget) / Math.max(1, media);
    const mediaBudget = Math.min(18_432, Math.floor(perImage / 1024) * 1024);
    for (const [url, { node, kind }] of images) {
      const budget = kind === "avatar" ? avatarBudget : mediaBudget;
      const preview = budget >= 1024 ? config.readThumbnail?.(url, kind, budget) : undefined;
      const thumbnail: AppBrowserThumbnail =
        preview?.dataUrl && preview.dataUrl.length <= budget
          ? {
              kind,
              dataUrl: preview.dataUrl,
              ...(rules?.cache && preview.ref && { ref: preview.ref }),
            }
          : { kind };
      const size = utf8Bytes(thumbnail) + ',"thumbnail":'.length;
      if (bytes + size <= treeBudget) {
        node.thumbnail = thumbnail;
        bytes += size;
      }
    }
    return { snapshot: tree, bodyTruncated: false, structuralTruncated: false, bytes };
  }

  let bodyTruncated = false;
  if (truncateTextNodes(tree, 400, true, false)) {
    bodyTruncated = true;
    bytes = utf8Bytes(tree);
    if (bytes <= treeBudget) {
      return { snapshot: tree, bodyTruncated, structuralTruncated: false, bytes };
    }
  }

  for (const cap of [400, 160, 80]) {
    if (truncateTextNodes(tree, cap, false, false)) {
      bodyTruncated = true;
      bytes = utf8Bytes(tree);
      if (bytes <= treeBudget) {
        return { snapshot: tree, bodyTruncated, structuralTruncated: false, bytes };
      }
    }
  }

  // Fail-closed: structural tree itself exceeds the budget; never deliver a half-stripped card.
  return {
    snapshot: null,
    bodyTruncated,
    structuralTruncated: true,
    bytes,
  };
}

/** Compute a stable content/identity key signature to detect virtual-list DOM node reuse. */
export function snapshotCardIdentitySignature(snapshot: AppBrowserSanitizedNode): string {
  if (snapshot.path) return `root:${snapshot.path}`;
  const paths: string[] = [];
  const dates: string[] = [];
  const queue: AppBrowserSanitizedNode[] = [snapshot];
  while (queue.length > 0 && paths.length < 3) {
    const node = queue.shift()!;
    if (node.path) paths.push(node.path);
    if (node.dateTime) dates.push(node.dateTime);
    if (node.children) {
      for (const child of node.children) queue.push(child);
    }
  }
  if (paths.length > 0) return `links:${paths.join("|")}`;
  if (dates.length > 0) return `time:${dates[0]}`;
  return "";
}

export function configFromObserveManifest(
  origin: string,
  observe: AppBrowserObserveManifest,
): CardSnapshotProjectorConfig {
  return {
    origin,
    allowedLinks: observe.allowedLinks,
    exclude: observe.exclude,
    nodeMarkers: observe.nodeMarkers,
    thumbnails: observe.thumbnails,
    maxSnapshotBytes: observe.maxSnapshotBytes,
  };
}
