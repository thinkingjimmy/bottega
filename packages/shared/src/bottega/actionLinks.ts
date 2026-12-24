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

function leadingIndentColumns(text: string, initialColumn = 0): number {
  let col = initialColumn;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === " ") {
      col += 1;
    } else if (ch === "\t") {
      col += 4 - (col % 4);
    } else {
      break;
    }
  }
  return col - initialColumn;
}

/**
 * Strips leading CommonMark blockquote markers (`>`), tracking quote depth and column-aware
 * indentation (`>= 4` columns, including space+tab combinations, counts as indented code)
 * while keeping `contentStart` aligned to original string indices.
 */
function stripBlockquotePrefix(line: string): {
  readonly quoteDepth: number;
  readonly content: string;
  readonly contentStart: number;
  readonly isIndentedCode: boolean;
} {
  let pos = 0;
  let quoteDepth = 0;
  let col = 0;
  let pendingSpaces = 0;

  while (pos < line.length || pendingSpaces > 0) {
    let probePos = pos;
    let probeCol = col + pendingSpaces;
    let indent = pendingSpaces;
    if (indent <= 3) {
      while (probePos < line.length && (line[probePos] === " " || line[probePos] === "\t")) {
        const ch = line[probePos];
        const step = ch === "\t" ? 4 - (probeCol % 4) : 1;
        if (indent + step > 3) break;
        indent += step;
        probeCol += step;
        probePos += 1;
      }
    }
    if (indent <= 3 && probePos < line.length && line[probePos] === ">") {
      quoteDepth += 1;
      pos = probePos + 1;
      col = probeCol + 1;
      pendingSpaces = 0;
      if (line[pos] === " ") {
        pos += 1;
        col += 1;
      } else if (line[pos] === "\t") {
        // CommonMark §2.2: optional space after `>` consumes 1 column of a tab; remaining
        // virtual columns stay separate so `contentStart` matches raw string offsets.
        const tabWidth = 4 - (col % 4);
        pos += 1;
        col += 1;
        pendingSpaces = tabWidth - 1;
      }
      continue;
    }
    break;
  }

  const content = line.slice(pos);
  const leadingSpaces = pendingSpaces + leadingIndentColumns(content, col + pendingSpaces);
  const isIndentedCode = leadingSpaces >= 4;
  return { quoteDepth, content, contentStart: pos, isIndentedCode };
}

interface OpenCodeFenceState {
  char: "`" | "~" | null;
  length: number;
  quoteDepth: number;
}

function advanceCodeFenceState(line: string, state: OpenCodeFenceState): boolean {
  const stripped = stripBlockquotePrefix(line);
  if (state.char !== null && stripped.quoteDepth < state.quoteDepth) {
    state.char = null;
    state.length = 0;
    state.quoteDepth = 0;
  }
  if (stripped.isIndentedCode) return false;
  // Indentation < 4 columns is already verified by `stripped.isIndentedCode`.
  const match = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(stripped.content);
  if (!match) return false;
  const fence = match[1]!;
  const char = fence[0] as "`" | "~";
  const length = fence.length;
  const rest = match[2] ?? "";

  if (state.char === null) {
    if (char === "`" && rest.includes("`")) return false;
    state.char = char;
    state.length = length;
    state.quoteDepth = stripped.quoteDepth;
    return true;
  }
  if (
    stripped.quoteDepth === state.quoteDepth &&
    char === state.char &&
    length >= state.length &&
    rest.trim() === ""
  ) {
    state.char = null;
    state.length = 0;
    state.quoteDepth = 0;
    return true;
  }
  return false;
}

/**
 * Detects an unclosed fenced code block (tracking blockquote depth and column-aware indentation)
 * at the end of a markdown prefix so streaming masking never alters literal code examples.
 */
function isInsideOpenCodeFence(text: string): boolean {
  const state: OpenCodeFenceState = { char: null, length: 0, quoteDepth: 0 };
  for (const line of text.split(/\r?\n/)) {
    advanceCodeFenceState(line, state);
  }
  return state.char !== null;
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
  const fenceState: OpenCodeFenceState = { char: null, length: 0, quoteDepth: 0 };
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

    if (advanceCodeFenceState(line, fenceState)) {
      pos = nextPos;
      continue;
    }

    if (fenceState.char === null) {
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
