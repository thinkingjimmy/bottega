/**
 * [INPUT]: Uses HTTP Accept headers, canonical site URL helpers, and exported HTML page bodies
 * [OUTPUT]: Exports prefersMarkdown, appendVaryAccept, htmlToMarkdown, and notFoundMarkdown for edge Markdown content negotiation
 * [POS]: Zero-dependency HTML-to-Markdown serializer shared by the Cloudflare Worker and website tests
 * [PROTOCOL]: Update this header when making changes.
 */

import { SITE_URL, absoluteUrl } from "./site.ts";

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const SKIP_ELEMENTS = new Set(["nav", "noscript", "script", "style", "svg", "template"]);
const CHROME_ELEMENTS = new Set(["footer", "header"]);

const RAW_TEXT_ELEMENTS = new Set(["script", "style"]);

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  copy: "©",
  gt: ">",
  larr: "←",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  middot: "·",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rarr: "→",
  rdquo: "”",
  rsquo: "’",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of raw.matchAll(attrRe)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function parseQuality(params: readonly string[]): number {
  for (const param of params) {
    const [key, rawValue] = param.split("=").map((part) => part.trim());
    if (key?.toLowerCase() !== "q") continue;
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return 0;
    return Math.min(1, Math.max(0, parsed));
  }
  return 1;
}

// Returns true when the client explicitly asks for `text/markdown` with a non-zero
// quality weight at least as high as the most specific range matching `text/html`
// (`text/html` > `text/*` > `*/*`). Standard browser Accept headers return false.
export function prefersMarkdown(acceptHeader: string | null): boolean {
  if (!acceptHeader) return false;
  let markdownQ = 0;
  let htmlExactQ = -1;
  let htmlTypeQ = -1;
  let htmlAnyQ = -1;

  for (const entry of acceptHeader.split(",")) {
    const parts = entry.split(";").map((part) => part.trim());
    const mediaType = parts[0]?.toLowerCase();
    if (!mediaType) continue;
    const q = parseQuality(parts.slice(1));
    if (mediaType === "text/markdown") {
      markdownQ = Math.max(markdownQ, q);
    } else if (mediaType === "text/html") {
      htmlExactQ = Math.max(htmlExactQ, q);
    } else if (mediaType === "text/*") {
      htmlTypeQ = Math.max(htmlTypeQ, q);
    } else if (mediaType === "*/*") {
      htmlAnyQ = Math.max(htmlAnyQ, q);
    }
  }

  const htmlQ = htmlExactQ >= 0 ? htmlExactQ : htmlTypeQ >= 0 ? htmlTypeQ : htmlAnyQ;
  return markdownQ > 0 && (htmlQ < 0 || markdownQ >= htmlQ);
}

export function appendVaryAccept(headers: Headers): void {
  const current = headers.get("vary");
  if (!current) {
    headers.set("vary", "Accept");
    return;
  }
  const tokens = current
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.some((token) => token === "*" || token.toLowerCase() === "accept")) {
    return;
  }
  headers.set("vary", [...tokens, "Accept"].join(", "));
}

function resolveHref(href: string, baseUrl: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (/^(?:javascript|data|vbscript):/i.test(trimmed)) return null;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

function extractHeadMeta(html: string, fallbackUrl: string) {
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
  const head = headMatch?.[1] ?? "";
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  const title = titleMatch?.[1] ? decodeEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";

  let description = "";
  let canonical = fallbackUrl;

  for (const match of head.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = parseAttributes(match[1] ?? "");
    if (attrs.name?.toLowerCase() === "description" && attrs.content) {
      description = attrs.content.replace(/\s+/g, " ").trim();
      break;
    }
  }
  for (const match of head.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = parseAttributes(match[1] ?? "");
    if (attrs.rel?.toLowerCase() === "canonical" && attrs.href) {
      canonical = resolveHref(attrs.href, fallbackUrl) ?? fallbackUrl;
      break;
    }
  }

  return { title, description, canonical };
}

function extractPrimarySlice(html: string): { source: string; scopedToMain: boolean } {
  const mainOpen = /<main\b[^>]*>/i.exec(html);
  if (mainOpen) {
    let depth = 1;
    let cursor = mainOpen.index + mainOpen[0].length;
    const tagRe = /<\/?main\b[^>]*>/gi;
    tagRe.lastIndex = cursor;
    for (let match = tagRe.exec(html); match; match = tagRe.exec(html)) {
      if (match[0].startsWith("</")) {
        depth -= 1;
        if (depth === 0) {
          return { source: html.slice(cursor, match.index), scopedToMain: true };
        }
      } else {
        depth += 1;
      }
    }
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return { source: bodyMatch?.[1] ?? html, scopedToMain: false };
}

function formatTableRow(cells: readonly string[]): string {
  const clean = cells.map((cell) => cell.replace(/\s+/g, " ").replaceAll("|", "\\|").trim());
  return `| ${clean.join(" | ")} |`;
}

export function htmlToMarkdown(html: string, requestUrl: string): string {
  const { title, description, canonical } = extractHeadMeta(html, requestUrl);
  const { source, scopedToMain } = extractPrimarySlice(html);

  const output: string[] = [];
  let skipDepth = 0;
  let preDepth = 0;
  let activeSummary: string[] | null = null;
  let activeLink: { href: string | null; parts: string[] } | null = null;
  let activeCell: string[] | null = null;
  let activeRow: string[] | null = null;
  let tableHeaderEmitted = false;
  let sawH1 = false;
  let prevWasLink = false;

  const pushText = (chunk: string) => {
    if (activeLink) {
      activeLink.parts.push(chunk);
    } else if (activeSummary) {
      activeSummary.push(chunk);
    } else if (activeCell) {
      activeCell.push(chunk);
    } else {
      output.push(chunk);
    }
    if (chunk.trim()) prevWasLink = false;
  };

  const emitBreak = (value: string) => {
    if (activeLink) {
      activeLink.parts.push(" ");
    } else if (activeSummary) {
      activeSummary.push(" ");
    } else if (activeCell) {
      activeCell.push(" ");
    } else {
      output.push(value);
    }
    prevWasLink = false;
  };

  let index = 0;
  const length = source.length;

  while (index < length) {
    const nextLt = source.indexOf("<", index);
    if (nextLt === -1) {
      if (skipDepth === 0) {
        const text = decodeEntities(source.slice(index));
        pushText(preDepth > 0 ? text : text.replace(/\s+/g, " "));
      }
      break;
    }

    if (nextLt > index && skipDepth === 0) {
      const text = decodeEntities(source.slice(index, nextLt));
      pushText(preDepth > 0 ? text : text.replace(/\s+/g, " "));
    }

    // HTML comment
    if (source.startsWith("<!--", nextLt)) {
      const endComment = source.indexOf("-->", nextLt + 4);
      index = endComment === -1 ? length : endComment + 3;
      continue;
    }

    const closeGt = source.indexOf(">", nextLt + 1);
    if (closeGt === -1) {
      break;
    }

    const rawTag = source.slice(nextLt + 1, closeGt).trim();
    index = closeGt + 1;

    if (!rawTag || rawTag.startsWith("!") || rawTag.startsWith("?")) {
      continue;
    }

    const isClosing = rawTag.startsWith("/");
    const selfClosing = !isClosing && rawTag.endsWith("/");
    const body = rawTag.slice(isClosing ? 1 : 0, selfClosing ? -1 : rawTag.length).trim();
    const spaceIdx = body.search(/\s/);
    const tagName = (spaceIdx === -1 ? body : body.slice(0, spaceIdx)).toLowerCase();
    const attrsText = spaceIdx === -1 ? "" : body.slice(spaceIdx + 1);

    if (!tagName) continue;

    // Raw-text elements (<script>, <style>) jump straight to their closing tag.
    if (!isClosing && !selfClosing && RAW_TEXT_ELEMENTS.has(tagName)) {
      const endTagRe = new RegExp(`</${tagName}\\s*>`, "i");
      const rest = source.slice(index);
      const endMatch = endTagRe.exec(rest);
      index = endMatch ? index + endMatch.index + endMatch[0].length : length;
      continue;
    }

    const isVoid = selfClosing || VOID_ELEMENTS.has(tagName);

    if (skipDepth > 0) {
      if (isClosing) {
        skipDepth -= 1;
      } else if (!isVoid) {
        skipDepth += 1;
      }
      continue;
    }

    if (!isClosing) {
      const attrs = attrsText ? parseAttributes(attrsText) : {};
      const shouldSkip =
        SKIP_ELEMENTS.has(tagName) ||
        (!scopedToMain && CHROME_ELEMENTS.has(tagName)) ||
        attrs["aria-hidden"]?.toLowerCase() === "true" ||
        attrs["data-markdown-ignore"]?.toLowerCase() === "true" ||
        "hidden" in attrs;

      if (shouldSkip) {
        if (attrs["aria-hidden"]?.toLowerCase() === "true") {
          emitBreak(" ");
        }
        if (!isVoid) skipDepth = 1;
        continue;
      }

      if (/^h[1-6]$/.test(tagName)) {
        const level = Number(tagName[1]);
        if (level === 1) sawH1 = true;
        emitBreak(`\n\n${"#".repeat(level)} `);
      } else if (tagName === "p" || tagName === "dt" || tagName === "dd") {
        emitBreak("\n\n");
      } else if (tagName === "div" || tagName === "section" || tagName === "article") {
        emitBreak("\n");
      } else if (tagName === "ul" || tagName === "ol") {
        emitBreak("\n\n");
      } else if (tagName === "summary" && !activeSummary) {
        activeSummary = [];
      } else if (tagName === "li") {
        emitBreak("\n- ");
      } else if (tagName === "blockquote") {
        emitBreak("\n\n> ");
      } else if (tagName === "br") {
        emitBreak("\n");
      } else if (tagName === "hr") {
        emitBreak("\n\n---\n\n");
      } else if (tagName === "pre") {
        preDepth += 1;
        emitBreak("\n\n```\n");
      } else if (tagName === "code" && preDepth === 0) {
        pushText("`");
      } else if (tagName === "a" && !activeLink) {
        if (prevWasLink) emitBreak(" ");
        activeLink = {
          href: attrs.href ? resolveHref(attrs.href, canonical) : null,
          parts: [],
        };
      } else if (tagName === "table") {
        tableHeaderEmitted = false;
        emitBreak("\n\n");
      } else if (tagName === "tr") {
        activeRow = [];
      } else if (tagName === "th" || tagName === "td") {
        activeCell = [];
      }
    } else {
      if (
        /^h[1-6]$/.test(tagName) ||
        tagName === "p" ||
        tagName === "dt" ||
        tagName === "dd" ||
        tagName === "ul" ||
        tagName === "ol"
      ) {
        emitBreak("\n\n");
      } else if (tagName === "div" || tagName === "section" || tagName === "article") {
        emitBreak("\n");
      } else if (tagName === "summary" && activeSummary) {
        const text = activeSummary.join("").replace(/\s+/g, " ").trim();
        activeSummary = null;
        if (text) {
          emitBreak("\n\n");
          pushText(`**${text}**`);
          emitBreak("\n\n");
        }
      } else if (tagName === "blockquote") {
        emitBreak("\n\n");
      } else if (tagName === "pre" && preDepth > 0) {
        preDepth -= 1;
        emitBreak("\n```\n\n");
      } else if (tagName === "code" && preDepth === 0) {
        pushText("`");
      } else if (tagName === "a" && activeLink) {
        const { href, parts } = activeLink;
        activeLink = null;
        const label = parts.join("").replace(/\s+/g, " ").trim();
        if (label) {
          pushText(href ? `[${label}](${href})` : label);
          prevWasLink = true;
        }
      } else if ((tagName === "th" || tagName === "td") && activeCell && activeRow) {
        activeRow.push(activeCell.join(""));
        activeCell = null;
      } else if (tagName === "tr" && activeRow) {
        if (activeRow.length > 0) {
          output.push(`${formatTableRow(activeRow)}\n`);
          if (!tableHeaderEmitted) {
            output.push(`| ${activeRow.map(() => "---").join(" | ")} |\n`);
            tableHeaderEmitted = true;
          }
        }
        activeRow = null;
      } else if (tagName === "table") {
        emitBreak("\n");
      }
    }
  }

  const normalizedBody = output
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+(?![-*>\s`])/g, "\n")
    .replace(/^- {2,}/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^(#{1,6})\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const sections: string[] = [];
  if (!sawH1 && title) {
    sections.push(`# ${title}`);
    if (description) sections.push(`> ${description}`);
  }
  if (normalizedBody) {
    sections.push(normalizedBody);
  } else if (description) {
    sections.push(description);
  }
  sections.push(
    [
      "---",
      "",
      `- Canonical: ${canonical}`,
      `- Agent index: ${absoluteUrl("/llms.txt")}`,
      `- Sitemap: ${absoluteUrl("/sitemap.xml")}`,
    ].join("\n"),
  );

  return `${sections.join("\n\n")}\n`;
}

export function notFoundMarkdown(pathname: string): string {
  const safePath = pathname.replace(/[\r\n\t`]/g, "").slice(0, 200) || "/";
  return [
    "# 404 — Page Not Found",
    "",
    `The requested path \`${safePath}\` does not exist on Bottega (${SITE_URL}).`,
    "",
    "## Where to go next",
    "",
    `- [Bottega Home](${absoluteUrl("/")})`,
    `- [Agent Index (llms.txt)](${absoluteUrl("/llms.txt")})`,
    `- [XML Sitemap](${absoluteUrl("/sitemap.xml")})`,
    `- [Pricing](${absoluteUrl("/pricing/")})`,
    `- [Blog](${absoluteUrl("/blog/")})`,
    "",
  ].join("\n");
}
