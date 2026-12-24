/**
 * [INPUT]: Raw hrefs and assistant Markdown strings containing Bottega action anchor links.
 * [OUTPUT]: `parseBottegaActionHref`, `formatBottegaActionHref`, `maskStreamingBottegaActionMarkdown`, and `splitBottegaActionMarkdown` for cross-surface P0/P1 parsing.
 * [POS]: Shared zero-dependency link parser and block-level Markdown splitter used by server, web, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

const BOTTEGA_ACTION_CANONICAL_ORIGIN = "http://bottega.localhost";
const CANONICAL_PATH_REGEX = /^\/action\/(act_[a-z0-9]{12,32})$/;
const ALIAS_HREF_REGEX = /^bottega-action:\/\/(act_[a-z0-9]{12,32})$/;

export interface ParsedBottegaActionHref {
  readonly actionId: string;
  readonly format: "canonical" | "alias";
}

export function formatBottegaActionHref(actionId: string): string {
  return `${BOTTEGA_ACTION_CANONICAL_ORIGIN}/action/${actionId}`;
}

/**
 * Strictly parses a Bottega action anchor href:
 * - Canonical cross-surface format: `http://bottega.localhost/action/<actionId>` (no port, userinfo, query, or fragment)
 * - Chat-compatible short alias: `bottega-action://<actionId>` (exact id, no path/query/fragment)
 */
export function parseBottegaActionHref(href: string): ParsedBottegaActionHref | null {
  const trimmed = href.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.includes("?") || trimmed.includes("#")) return null;

  const aliasMatch = ALIAS_HREF_REGEX.exec(trimmed);
  if (aliasMatch?.[1]) {
    return { actionId: aliasMatch[1], format: "alias" };
  }

  if (!trimmed.startsWith("http://")) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== "http:" ||
    parsed.hostname !== "bottega.localhost" ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    return null;
  }

  const pathMatch = CANONICAL_PATH_REGEX.exec(parsed.pathname);
  if (!pathMatch?.[1]) return null;
  return { actionId: pathMatch[1], format: "canonical" };
}

/**
 * Detects an unclosed fenced code block at the end of a markdown prefix so streaming masking
 * and block splitting never touch literal code examples.
 */
function isInsideOpenCodeFence(text: string): boolean {
  let openFenceChar: "`" | "~" | null = null;
  let openFenceLen = 0;
  for (const line of text.split(/\r?\n/)) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const fence = match[1]!;
    const char = fence[0] as "`" | "~";
    const rest = match[2] ?? "";
    if (openFenceChar === null) {
      if (char === "`" && rest.includes("`")) continue;
      openFenceChar = char;
      openFenceLen = fence.length;
    } else if (char === openFenceChar && fence.length >= openFenceLen && rest.trim() === "") {
      openFenceChar = null;
      openFenceLen = 0;
    }
  }
  return openFenceChar !== null;
}

const PARTIAL_ACTION_URL_PREFIXES = [
  "http://bottega.localhost/action/",
  "bottega-action://",
] as const;

function looksLikePartialActionHref(fragment: string): boolean {
  if (fragment.length === 0) return false;
  if (/\s/.test(fragment)) return false;
  for (const prefix of PARTIAL_ACTION_URL_PREFIXES) {
    if (fragment.startsWith(prefix)) {
      const rest = fragment.slice(prefix.length);
      return /^[a-z0-9_]*$/.test(rest);
    }
    if (prefix.startsWith(fragment) && fragment.length >= 6) {
      return true;
    }
  }
  return false;
}

/**
 * Masks an incomplete trailing Bottega action markdown link during streaming so partial URIs
 * like `[转发告警](http://bottega.localhost/action/act_01jf` never flash raw URL tails at the end
 * of the message. Once the closing `)` arrives, the full link is left untouched.
 */
export function maskStreamingBottegaActionMarkdown(markdown: string): string {
  if (!markdown.includes("](")) return markdown;
  const lastOpen = markdown.lastIndexOf("](");
  if (lastOpen === -1) return markdown;
  const afterOpen = markdown.slice(lastOpen + 2);
  // Already closed or spans across lines.
  if (afterOpen.includes(")") || afterOpen.includes("\n")) return markdown;
  if (!looksLikePartialActionHref(afterOpen)) return markdown;

  // Locate the matching `[` on the same line.
  const lineStart = markdown.lastIndexOf("\n", lastOpen) + 1;
  const bracketOpen = markdown.lastIndexOf("[", lastOpen - 1);
  if (bracketOpen < lineStart) return markdown;
  // Ignore images `![alt](...)` or nested brackets.
  if (bracketOpen > 0 && markdown[bracketOpen - 1] === "!") return markdown;
  const label = markdown.slice(bracketOpen + 1, lastOpen);
  if (label.includes("[") || label.includes("]")) return markdown;
  if (isInsideOpenCodeFence(markdown.slice(0, bracketOpen))) return markdown;

  return `${markdown.slice(0, bracketOpen)}${label}`;
}

export type BottegaActionMarkdownSegment =
  | {
      readonly kind: "markdown";
      readonly markdown: string;
      readonly sourceOffset: number;
    }
  | {
      readonly kind: "action-card";
      readonly actionId: string;
      readonly fallbackLabel: string;
      readonly href: string;
      readonly sourceOffset: number;
    };

const STANDALONE_LINK_TOKEN_REGEX = /\[([^\]\r\n]+)\]\(([^)\s\r\n]+)\)/g;

interface StandaloneLineAction {
  readonly actionId: string;
  readonly fallbackLabel: string;
  readonly href: string;
  readonly offsetInLine: number;
}

/**
 * Parses a line that consists solely of 1-2 Bottega action links (with optional leading `>`
 * blockquote prefix and horizontal whitespace between them). Returns null for ordinary prose
 * or mixed sentences so those stay in the inline markdown stream.
 */
function parseStandaloneActionLine(line: string): ReadonlyArray<StandaloneLineAction> | null {
  const quotePrefixMatch = /^ {0,3}(?:>[ \t]*)?/.exec(line);
  const contentStart = quotePrefixMatch ? quotePrefixMatch[0].length : 0;
  const content = line.slice(contentStart);
  if (!content.includes("](")) return null;

  const actions: StandaloneLineAction[] = [];
  let cursor = 0;
  STANDALONE_LINK_TOKEN_REGEX.lastIndex = 0;
  for (
    let match = STANDALONE_LINK_TOKEN_REGEX.exec(content);
    match !== null;
    match = STANDALONE_LINK_TOKEN_REGEX.exec(content)
  ) {
    const start = match.index;
    const between = content.slice(cursor, start);
    if (actions.length === 0 ? between.trim().length > 0 : !/^[\s·•|,/]*$/.test(between)) {
      return null;
    }
    // Reject image links `![label](href)`.
    if (start > 0 && content[start - 1] === "!") return null;

    const label = match[1]?.trim() ?? "";
    const href = match[2] ?? "";
    const parsed = parseBottegaActionHref(href);
    if (!parsed || label.length === 0) return null;
    actions.push({
      actionId: parsed.actionId,
      fallbackLabel: label,
      href,
      offsetInLine: contentStart + start,
    });
    cursor = start + match[0].length;
  }

  if (actions.length === 0 || actions.length > 2) return null;
  if (content.slice(cursor).trim().length > 0) return null;
  return actions;
}

/**
 * Splits standalone Bottega action link lines out of Markdown into block-level segments while
 * preserving exact `sourceOffset` indices and skipping fenced code blocks.
 *
 * Inline action links embedded inside ordinary prose sentences remain in `"markdown"` segments
 * so mobile can fall back to `onLinkPress` without polluting ReadAloud or citation offsets.
 */
export function splitBottegaActionMarkdown(
  markdown: string,
): ReadonlyArray<BottegaActionMarkdownSegment> {
  if (!markdown.includes("bottega.localhost/action/") && !markdown.includes("bottega-action://")) {
    return [{ kind: "markdown", markdown, sourceOffset: 0 }];
  }

  const segments: BottegaActionMarkdownSegment[] = [];
  let openFenceChar: "`" | "~" | null = null;
  let openFenceLen = 0;
  let markdownStart = 0;
  let pos = 0;
  let foundAnyAction = false;

  const pushMarkdownRange = (end: number) => {
    if (end <= markdownStart) return;
    const slice = markdown.slice(markdownStart, end);
    if (slice.length > 0) {
      segments.push({
        kind: "markdown",
        markdown: slice,
        sourceOffset: markdownStart,
      });
    }
  };

  while (pos < markdown.length) {
    const newlineIndex = markdown.indexOf("\n", pos);
    const lineEnd = newlineIndex === -1 ? markdown.length : newlineIndex;
    const nextPos = newlineIndex === -1 ? markdown.length : newlineIndex + 1;
    const rawLine = markdown.slice(pos, lineEnd);
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;

    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      const fence = fenceMatch[1]!;
      const char = fence[0] as "`" | "~";
      const rest = fenceMatch[2] ?? "";
      if (openFenceChar === null) {
        if (!(char === "`" && rest.includes("`"))) {
          openFenceChar = char;
          openFenceLen = fence.length;
        }
      } else if (char === openFenceChar && fence.length >= openFenceLen && rest.trim() === "") {
        openFenceChar = null;
        openFenceLen = 0;
      }
      pos = nextPos;
      continue;
    }

    if (openFenceChar === null) {
      const actions = parseStandaloneActionLine(line);
      if (actions !== null) {
        foundAnyAction = true;
        pushMarkdownRange(pos);
        for (const action of actions) {
          segments.push({
            kind: "action-card",
            actionId: action.actionId,
            fallbackLabel: action.fallbackLabel,
            href: action.href,
            sourceOffset: pos + action.offsetInLine,
          });
        }
        markdownStart = nextPos;
      }
    }

    pos = nextPos;
  }

  if (!foundAnyAction) {
    return [{ kind: "markdown", markdown, sourceOffset: 0 }];
  }

  pushMarkdownRange(markdown.length);
  return segments;
}
