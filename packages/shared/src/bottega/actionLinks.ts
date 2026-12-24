/**
 * [INPUT]: Raw hrefs and assistant Markdown strings containing Bottega action anchor links.
 * [OUTPUT]: `parseBottegaActionHref`, `formatBottegaActionHref`, `markdownHasBottegaActionLink`, `maskStreamingBottegaActionMarkdown`, and `splitBottegaActionMarkdown` for cross-surface P0/P1 parsing.
 * [POS]: Shared zero-dependency link parser and block-level Markdown splitter used by server, web, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

const BOTTEGA_ACTION_CANONICAL_ORIGIN = "http://bottega.localhost";
const CANONICAL_HREF_REGEX = /^http:\/\/bottega\.localhost\/action\/(act_[a-z0-9]{12,32})$/;
const ALIAS_HREF_REGEX = /^bottega-action:\/\/(act_[a-z0-9]{12,32})$/;
const INLINE_ACTION_HREF_REGEX =
  /(?:http:\/\/bottega\.localhost\/action\/|bottega-action:\/\/)(act_[a-z0-9]{12,32})/;

export interface ParsedBottegaActionHref {
  readonly actionId: string;
  readonly format: "canonical" | "alias";
}

export function formatBottegaActionHref(actionId: string): string {
  return `${BOTTEGA_ACTION_CANONICAL_ORIGIN}/action/${actionId}`;
}

/**
 * Strictly parses a raw Bottega action anchor href without URL path/port normalization:
 * - Canonical cross-surface format: `http://bottega.localhost/action/<actionId>`
 * - Chat-compatible short alias: `bottega-action://<actionId>`
 */
export function parseBottegaActionHref(href: string): ParsedBottegaActionHref | null {
  const trimmed = href.trim();
  if (trimmed.length === 0) return null;

  const aliasMatch = ALIAS_HREF_REGEX.exec(trimmed);
  if (aliasMatch?.[1]) {
    return { actionId: aliasMatch[1], format: "alias" };
  }

  const canonicalMatch = CANONICAL_HREF_REGEX.exec(trimmed);
  if (canonicalMatch?.[1]) {
    return { actionId: canonicalMatch[1], format: "canonical" };
  }

  return null;
}

/**
 * Fast check for whether a Markdown string contains any canonical or short Bottega action href
 * (either standalone or inline) so clients can decide whether to subscribe to the thread's actions.
 */
export function markdownHasBottegaActionLink(markdown: string): boolean {
  return INLINE_ACTION_HREF_REGEX.test(markdown);
}

/**
 * Strips leading CommonMark blockquote markers (`>` with optional indentation) and reports
 * whether the remaining line content is an indented code block (`>= 4` spaces or leading tab).
 */
function stripBlockquotePrefix(line: string): {
  readonly content: string;
  readonly contentStart: number;
  readonly isIndentedCode: boolean;
} {
  let pos = 0;
  while (pos < line.length) {
    let spaces = 0;
    while (pos + spaces < line.length && line[pos + spaces] === " " && spaces < 3) {
      spaces += 1;
    }
    if (line[pos + spaces] === ">") {
      pos += spaces + 1;
      if (line[pos] === " " || line[pos] === "\t") {
        pos += 1;
      }
      continue;
    }
    break;
  }
  const rest = line.slice(pos);
  const isIndentedCode = rest.startsWith("    ") || rest.startsWith("\t");
  return { content: rest, contentStart: pos, isIndentedCode };
}

function matchCodeFence(line: string): {
  readonly char: "`" | "~";
  readonly length: number;
  readonly rest: string;
} | null {
  const stripped = stripBlockquotePrefix(line);
  if (stripped.isIndentedCode) return null;
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(stripped.content);
  if (!match) return null;
  const fence = match[1]!;
  return {
    char: fence[0] as "`" | "~",
    length: fence.length,
    rest: match[2] ?? "",
  };
}

/**
 * Detects an unclosed fenced code block (including inside blockquotes) at the end of a markdown
 * prefix so streaming masking and block splitting never touch literal code examples.
 */
function isInsideOpenCodeFence(text: string): boolean {
  let openFenceChar: "`" | "~" | null = null;
  let openFenceLen = 0;
  for (const line of text.split(/\r?\n/)) {
    const fence = matchCodeFence(line);
    if (!fence) continue;
    if (openFenceChar === null) {
      if (fence.char === "`" && fence.rest.includes("`")) continue;
      openFenceChar = fence.char;
      openFenceLen = fence.length;
    } else if (
      fence.char === openFenceChar &&
      fence.length >= openFenceLen &&
      fence.rest.trim() === ""
    ) {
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
  const linePrefix = markdown.slice(lineStart, lastOpen);
  if (stripBlockquotePrefix(linePrefix).isIndentedCode) return markdown;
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
 * blockquote prefix and horizontal whitespace between them). Rejects indented code lines and
 * mixed prose sentences so those stay in the ordinary markdown stream.
 */
function parseStandaloneActionLine(line: string): ReadonlyArray<StandaloneLineAction> | null {
  const { content, contentStart, isIndentedCode } = stripBlockquotePrefix(line);
  if (isIndentedCode) return null;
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
 * Splits standalone Bottega action lines into block segments while keeping exact `sourceOffset`
 * indices, skipping fenced/indented code blocks, and leaving inline prose links in `"markdown"`.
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

    const fence = matchCodeFence(line);
    if (fence) {
      if (openFenceChar === null) {
        if (!(fence.char === "`" && fence.rest.includes("`"))) {
          openFenceChar = fence.char;
          openFenceLen = fence.length;
        }
      } else if (
        fence.char === openFenceChar &&
        fence.length >= openFenceLen &&
        fence.rest.trim() === ""
      ) {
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
