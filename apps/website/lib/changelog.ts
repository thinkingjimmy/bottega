/**
 * [INPUT]: Uses node:fs/node:path, one locale-specific content/changelog.*.md snapshot, and static changelog image files under public/changelog/
 * [OUTPUT]: Exports Entry, parseImageSize(), readEntries(locale), and renderInline() for milestone lists, release-context paragraphs, image dimensions and motion, and safe inline formatting
 * [POS]: Build-time Changelog data layer; every locale reads an independent static snapshot
 * [PROTOCOL]: Update this header when making changes.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locale } from "./i18n/locale";
import { websiteRoot } from "./website-root.ts";

export type EntryImage = {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  animated?: boolean;
};

export type EntryItem = {
  text: string;
  images: EntryImage[];
};

export type Entry = {
  date: string;
  title: string;
  items: EntryItem[];
  paragraphs: string[];
};

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** Reads pixel dimensions from PNG, WebP (VP8/VP8L/VP8X), GIF, or JPEG headers without external dependencies. */
export function parseImageSize(bytes: Buffer): { width: number; height: number } | null {
  // PNG: big-endian IHDR width/height at bytes 16-24.
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }

  // GIF87a / GIF89a: little-endian logical screen dimensions at bytes 6-10.
  if (
    bytes.length >= 10 &&
    (bytes.subarray(0, 6).toString("ascii") === "GIF87a" ||
      bytes.subarray(0, 6).toString("ascii") === "GIF89a")
  ) {
    return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }

  // WebP: RIFF....WEBP followed by VP8X, VP8 , or VP8L chunk.
  if (
    bytes.length >= 25 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    const chunk = bytes.subarray(12, 16).toString("ascii");
    if (chunk === "VP8X" && bytes.length >= 30) {
      const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
      const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
      return { width, height };
    }
    if (
      chunk === "VP8 " &&
      bytes.length >= 30 &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      return {
        width: bytes.readUInt16LE(26) & 0x3fff,
        height: bytes.readUInt16LE(28) & 0x3fff,
      };
    }
    if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      const bits = bytes.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
  }

  // JPEG: scan marker segments until Start of Frame (SOF).
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 1 < bytes.length) {
      while (offset < bytes.length && bytes[offset] !== 0xff) offset += 1;
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) break;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (JPEG_SOF_MARKERS.has(marker)) {
        if (offset + 7 > bytes.length) break;
        return {
          height: bytes.readUInt16BE(offset + 3),
          width: bytes.readUInt16BE(offset + 5),
        };
      }
      offset += length;
    }
  }

  return null;
}

function imageInfo(path: string) {
  try {
    const bytes = readFileSync(path);
    const dimensions = parseImageSize(bytes);
    // The animation flag lives in the extended WebP header. Still WebPs need no controls.
    const animated =
      bytes.toString("ascii", 0, 3) === "GIF" ||
      (bytes.toString("ascii", 12, 16) === "VP8X" && (bytes[20] & 2) !== 0);
    return { ...dimensions, animated };
  } catch {
    return null;
  }
}

/** Keeps milestone lists unchanged and collects plain release context without a Markdown dependency. */
export function readEntries(locale: Locale): Entry[] {
  const root = websiteRoot();
  const raw = readFileSync(join(root, "content", `changelog.${locale}.md`), "utf8");
  const entries: Entry[] = [];
  let current: Entry | null = null;
  let paragraph: string[] = [];
  let fence: string | null = null;
  const flushParagraph = () => {
    if (current && paragraph.length) current.paragraphs.push(paragraph.join(" "));
    paragraph = [];
  };

  for (const line of raw.split("\n")) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !line.slice(marker[0].length).trim()
      )
        fence = null;
      continue;
    }
    if (marker) {
      flushParagraph();
      fence = marker[1];
      continue;
    }
    const head = line.match(/^##\s+(.+)$/);
    if (head) {
      flushParagraph();
      const [date, ...rest] = head[1].split(/\s+[—-]\s+/);
      current = { date: date.trim(), title: rest.join(" — ").trim(), items: [], paragraphs: [] };
      entries.push(current);
      continue;
    }
    if (/^#{1,6}\s+/.test(line)) {
      flushParagraph();
      continue;
    }
    const item = line.match(/^[-*]\s+(.+)$/);
    if (item) {
      flushParagraph();
      if (current) current.items.push({ text: item[1].trim(), images: [] });
      continue;
    }
    const image = line.match(/^\s*!\[([^\]]*)\]\((\/changelog\/[^)\s]+)\)\s*$/);
    if (image && current && current.items.length > 0) {
      flushParagraph();
      const info = imageInfo(join(root, "public", image[2]));
      current.items[current.items.length - 1].images.push({
        src: image[2],
        alt: image[1],
        ...info,
      });
      continue;
    }
    if (!line.trim()) flushParagraph();
    else if (current) paragraph.push(line.trim());
  }
  flushParagraph();
  return entries.filter((e) => e.items.length > 0 || e.paragraphs.length > 0);
}

/**
 * `**粗体**` 与 `` `代码` `` 两种行内标记，其余原样输出。
 *
 * 第三条是链接，但它只取文字、丢掉地址——上游那份 Changelog 里的链接指的
 * 是 docs 仓里的相对路径（`../getting-started/README.md`），这个网站上没有
 * 那个地方。渲染成 <a> 等于当场造一个死链；原样输出则把整串 markdown 漏到
 * 页面上（v0.1.0 那条就是这么漏的）。留文字是唯一一个两头都不撒谎的选择。
 */
export function renderInline(text: string): { kind: "text" | "strong" | "code"; value: string }[] {
  const out: { kind: "text" | "strong" | "code"; value: string }[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\([^)]*\)/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push({ kind: "text", value: text.slice(last, match.index) });
    if (match[1] !== undefined) out.push({ kind: "strong", value: match[1] });
    else if (match[2] !== undefined) out.push({ kind: "code", value: match[2] });
    else out.push({ kind: "text", value: match[3] });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ kind: "text", value: text.slice(last) });
  return out;
}
