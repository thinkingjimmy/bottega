/**
 * [INPUT]: Assistant markdown text, timeline turn rows, PR detail, checks state, stack guard, and PR activity threads/comments.
 * [OUTPUT]: Deduplicated per-message and per-turn PR mentions, check counts, cleaned review thread summaries, and card action states.
 * [POS]: Shared pure logic for inline PR status cards in web, desktop, and mobile chat timelines.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  pullRequestConversationThreads,
  RunId,
  type OrchestrationV2TurnItem,
  type PullRequestAction,
  type PullRequestActivity,
  type PullRequestActor,
  type PullRequestCheck,
  type PullRequestComment,
  type PullRequestConversationThread,
  type PullRequestDetail,
  type PullRequestMergeMethod,
  type SourceControlProviderKind,
} from "@t3tools/contracts";
import { graphemeCutIndex, trimCutPrefix } from "@t3tools/shared/String";

import { sourceControlClients } from "../sourceControlClients.ts";
import { createSubagentWakeMatcher } from "../state/subagentRuntime.ts";

const MAX_MESSAGE_PR_CARDS = 4;

export interface MessagePullRequestMention {
  /** Deduplication key across repeated mentions in the same message. */
  readonly key: string;
  readonly provider: SourceControlProviderKind;
  readonly host: string;
  readonly repository: string;
  readonly number: number;
  /** Canonical base URL of the pull/merge request without comment/diff fragments. */
  readonly url: string;
  /** Original URL text as matched in the message. */
  readonly rawUrl: string;
}

export type TurnPullRequestSourceEntry =
  | {
      readonly kind: "user";
      readonly id: string;
      readonly runId: RunId | null;
      readonly isSteer: boolean;
    }
  | {
      readonly kind: "notification";
      readonly id: string;
      readonly runId: RunId | null;
      readonly item: OrchestrationV2TurnItem | undefined;
    }
  | {
      readonly kind: "subagent";
      readonly runId: RunId | null;
      readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
    }
  | {
      readonly kind: "reply";
      readonly id: string;
      readonly runId: RunId | null;
    }
  | {
      readonly kind: "other";
      readonly runId: RunId | null;
    };

export interface TurnPullRequestReplyInput {
  readonly id: string;
  /** Logical turn key; settled replies with the same key share one consolidated PR card group. */
  readonly turnKey: string;
  readonly text: string;
  /** Skips in-flight replies so streaming text neither extracts nor claims turn cards early. */
  readonly streaming?: boolean;
  /** True when non-text attachments render and can host consolidated cards even with empty text. */
  readonly hasAttachments?: boolean;
}

export type ReviewFindingSeverity = "P0" | "P1" | "P2" | "P3";

export interface MessagePullRequestThreadSummary {
  readonly id: string;
  readonly author: PullRequestActor | null;
  readonly isBot: boolean;
  readonly severity: ReviewFindingSeverity | null;
  /** Cleaned single-line review headline, or null when the caller should render a localized fallback. */
  readonly headline: string | null;
  readonly path: string | null;
  readonly line: number | null;
  readonly shortFile: string | null;
  readonly fullPath: string | null;
  readonly replyCount: number;
  readonly isOutdated: boolean;
  readonly targetUrl: string | null;
  readonly createdAt: string;
}

export interface MessagePullRequestActivitySummary {
  readonly unresolvedThreads: ReadonlyArray<MessagePullRequestThreadSummary>;
  readonly unresolvedCount: number;
  readonly botReceiptCount: number;
  readonly totalCommentCount: number;
  /** True when the provider reported truncated or unreadable review threads. */
  readonly threadsIncomplete: boolean;
}

export type MessagePullRequestReviewsStatus = "unknown" | "incomplete" | "complete";

export type MessagePullRequestStackGuard = "allowed" | "stacked" | "checking" | "error";

export type MessagePullRequestChecksState = "none" | "pending" | "failing" | "passing";

export interface MessagePullRequestCheckCounts {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly pending: number;
}

export type MessagePullRequestCardAction =
  | "merging"
  | "merged"
  | "closed"
  | "resolve-conflicts"
  | "mark-ready"
  | "fix-checks"
  | "auto-merge-armed"
  | "enable-auto-merge"
  | "checks-pending"
  | "address-reviews"
  | "reviews-unknown"
  | "review-required"
  | "checking-stack"
  | "merge-stack"
  | "merge"
  | "readonly";

const TRAILING_PUNCTUATION_RE = /[.,;:!?。，；：！？）\]】」’”*_~]+$/u;
const BARE_URL_STOP_RE =
  /[\s<>"'`[\]\u3000-\u303F\uFF00-\uFFEF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/u;
const HTML_TAG_RE =
  /<\/?(?:a|abbr|b|blockquote|br|center|code|dd|del|details|div|dl|dt|em|font|h[1-6]|hr|i|img|ins|kbd|li|ol|p|picture|pre|s|small|source|span|strike|strong|sub|summary|sup|table|tbody|td|tfoot|th|thead|tr|u|ul)\b[^>]*>/giu;
const HEADLINE_MAX_LENGTH = 160;
const SEVERITY_ORDER: Readonly<Record<ReviewFindingSeverity, number>> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
};

function trimBalancedUrl(raw: string): string {
  let value = raw.trim();
  let previous = "";
  while (value !== previous) {
    previous = value;
    value = value.replace(TRAILING_PUNCTUATION_RE, "");
    if (value.endsWith(")")) {
      const opens = (value.match(/\(/gu) ?? []).length;
      const closes = (value.match(/\)/gu) ?? []).length;
      if (closes > opens) {
        value = value.slice(0, -1);
      }
    }
  }
  return value;
}

function matchFenceStart(
  markdown: string,
  lineStart: number,
): { readonly char: "`" | "~"; readonly length: number; readonly nextLine: number } | null {
  let cursor = lineStart;
  let spaces = 0;
  while (cursor < markdown.length && markdown[cursor] === " " && spaces < 3) {
    cursor += 1;
    spaces += 1;
  }
  const ch = markdown[cursor];
  if (ch !== "`" && ch !== "~") return null;
  let count = 0;
  while (cursor + count < markdown.length && markdown[cursor + count] === ch) {
    count += 1;
  }
  if (count < 3) return null;
  const lineEnd = markdown.indexOf("\n", cursor + count);
  const infoEnd = lineEnd === -1 ? markdown.length : lineEnd;
  if (ch === "`" && markdown.slice(cursor + count, infoEnd).includes("`")) {
    return null;
  }
  return {
    char: ch,
    length: count,
    nextLine: lineEnd === -1 ? markdown.length : lineEnd + 1,
  };
}

function skipFencedCodeBlock(markdown: string, lineStart: number): number | null {
  const fence = matchFenceStart(markdown, lineStart);
  if (fence === null) return null;
  let cursor = fence.nextLine;
  while (cursor < markdown.length) {
    const lineEnd = markdown.indexOf("\n", cursor);
    const end = lineEnd === -1 ? markdown.length : lineEnd;
    const line = markdown.slice(cursor, end).replace(/\r$/u, "");
    const trimmed = line.replace(/^ {0,3}/u, "");
    let closing = 0;
    while (closing < trimmed.length && trimmed[closing] === fence.char) {
      closing += 1;
    }
    if (closing >= fence.length && trimmed.slice(closing).trim() === "") {
      return lineEnd === -1 ? markdown.length : lineEnd + 1;
    }
    cursor = lineEnd === -1 ? markdown.length : lineEnd + 1;
  }
  return markdown.length;
}

function skipInlineCodeSpan(
  markdown: string,
  start: number,
  unclosedLengths: Set<number>,
): { readonly end: number; readonly closed: boolean } {
  let ticks = 0;
  while (start + ticks < markdown.length && markdown[start + ticks] === "`") {
    ticks += 1;
  }
  if (unclosedLengths.has(ticks)) {
    return { end: start + ticks, closed: false };
  }
  let cursor = start + ticks;
  while (cursor < markdown.length) {
    if (markdown[cursor] === "`") {
      let run = 0;
      while (cursor + run < markdown.length && markdown[cursor + run] === "`") {
        run += 1;
      }
      if (run === ticks) return { end: cursor + run, closed: true };
      cursor += run;
    } else {
      cursor += 1;
    }
  }
  unclosedLengths.add(ticks);
  return { end: start + ticks, closed: false };
}

function parseLinkDestinationAfterParen(
  markdown: string,
  openParen: number,
  limit: number,
): { readonly destination: string; readonly end: number } | null {
  let destCursor = openParen + 1;
  while (destCursor < limit && (markdown[destCursor] === " " || markdown[destCursor] === "\t")) {
    destCursor += 1;
  }
  if (destCursor >= limit) return null;

  let destination = "";
  if (markdown[destCursor] === "<") {
    const closeAngle = markdown.indexOf(">", destCursor + 1);
    if (closeAngle === -1 || closeAngle >= limit) return null;
    destination = markdown.slice(destCursor + 1, closeAngle).trim();
    destCursor = closeAngle + 1;
  } else {
    const destStart = destCursor;
    let parenDepth = 0;
    while (destCursor < limit) {
      const ch = markdown[destCursor];
      if (ch === "\\") {
        destCursor += 2;
        continue;
      }
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") break;
      if (ch === "(") {
        parenDepth += 1;
      } else if (ch === ")") {
        if (parenDepth === 0) break;
        parenDepth -= 1;
      }
      destCursor += 1;
    }
    destination = markdown.slice(destStart, destCursor);
  }

  // Skip optional link title before closing `)`.
  while (destCursor < limit && markdown[destCursor] !== ")") {
    const ch = markdown[destCursor];
    if (ch === "\\") {
      destCursor += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      destCursor += 1;
      while (destCursor < limit && markdown[destCursor] !== quote) {
        destCursor += markdown[destCursor] === "\\" ? 2 : 1;
      }
      if (destCursor < limit) destCursor += 1;
      continue;
    }
    if (ch === "\n") return null;
    destCursor += 1;
  }
  if (destCursor >= limit || markdown[destCursor] !== ")") return null;
  return { destination, end: destCursor + 1 };
}

interface MarkdownSpanToken {
  readonly start: number;
  readonly end: number;
  readonly destination: string | null;
}

/**
 * Finds fenced code blocks, inline code spans, Markdown images, and Markdown links in strict O(n)
 * time using an open-bracket stack so unmatched `[` characters never trigger quadratic rescans.
 */
function scanMarkdownProtectedSpans(markdown: string): ReadonlyArray<MarkdownSpanToken> {
  const spans: MarkdownSpanToken[] = [];
  const bracketStack: Array<{ readonly start: number; readonly isImage: boolean }> = [];
  const unclosedBacktickLengths = new Set<number>();
  let i = 0;
  let atLineStart = true;

  const pushSpan = (token: MarkdownSpanToken) => {
    // Supersede any nested spans contained inside this outer link/image span.
    while (spans.length > 0 && spans.at(-1)!.start >= token.start) {
      spans.pop();
    }
    spans.push(token);
  };

  while (i < markdown.length) {
    if (atLineStart) {
      const afterFence = skipFencedCodeBlock(markdown, i);
      if (afterFence !== null) {
        bracketStack.length = 0;
        pushSpan({ start: i, end: afterFence, destination: null });
        i = afterFence;
        atLineStart = true;
        continue;
      }
    }

    const ch = markdown[i]!;
    if (ch === "\n") {
      if (markdown[i + 1] === "\n" || (markdown[i + 1] === "\r" && markdown[i + 2] === "\n")) {
        bracketStack.length = 0;
      }
      i += 1;
      atLineStart = true;
      continue;
    }
    if (ch === "\\") {
      i += 2;
      atLineStart = false;
      continue;
    }
    if (ch === "`") {
      const code = skipInlineCodeSpan(markdown, i, unclosedBacktickLengths);
      if (code.closed) {
        pushSpan({ start: i, end: code.end, destination: null });
      }
      i = code.end;
      atLineStart = false;
      continue;
    }
    if (ch === "!" && markdown[i + 1] === "[") {
      bracketStack.push({ start: i, isImage: true });
      i += 2;
      atLineStart = false;
      continue;
    }
    if (ch === "[") {
      bracketStack.push({ start: i, isImage: false });
      i += 1;
      atLineStart = false;
      continue;
    }
    if (ch === "]" && bracketStack.length > 0) {
      const open = bracketStack.pop()!;
      if (markdown[i + 1] === "(") {
        const lineEnd = markdown.indexOf("\n", i + 2);
        const destLimit = lineEnd === -1 ? markdown.length : lineEnd;
        const parsedDest = parseLinkDestinationAfterParen(markdown, i + 1, destLimit);
        if (parsedDest !== null) {
          pushSpan({
            start: open.start,
            end: parsedDest.end,
            destination: open.isImage ? null : parsedDest.destination,
          });
          if (!open.isImage) {
            // CommonMark disallows links inside links; clear enclosing non-image brackets only on match.
            while (bracketStack.length > 0 && !bracketStack.at(-1)!.isImage) {
              bracketStack.pop();
            }
          }
          i = parsedDest.end;
          atLineStart = false;
          continue;
        }
      }
    }

    i += 1;
    atLineStart = false;
  }

  return spans;
}

/**
 * Extracts unique pull/merge request URLs mentioned in a markdown message in O(n) time,
 * skipping fenced/inline code and markdown images while cleanly separating link destinations
 * from surrounding Markdown syntax and adjacent CJK prose.
 */
export function extractMessagePullRequestMentions(
  markdown: string,
  limit = MAX_MESSAGE_PR_CARDS,
): ReadonlyArray<MessagePullRequestMention> {
  if (limit <= 0 || (!markdown.includes("http://") && !markdown.includes("https://"))) {
    return [];
  }
  const seen = new Set<string>();
  const mentions: MessagePullRequestMention[] = [];

  const tryAddCandidate = (candidate: string): boolean => {
    const rawUrl = trimBalancedUrl(candidate);
    if (rawUrl.length === 0) return false;
    const parsed = sourceControlClients.parseChangeRequestUrl(rawUrl);
    if (parsed === null) return false;
    const host = parsed.link.authority ?? parsed.link.host;
    const key = `${parsed.definition.kind}:${host.toLowerCase()}:${parsed.link.repository.toLowerCase()}#${parsed.link.number}`;
    if (seen.has(key)) return true;
    seen.add(key);
    const canonicalUrl =
      parsed.definition.changeRequestUrl({
        host,
        repository: parsed.link.repository,
        number: parsed.link.number,
        webUrl: parsed.link.repositoryUrl,
      }) ?? rawUrl;
    mentions.push({
      key,
      provider: parsed.definition.kind,
      host,
      repository: parsed.link.repository,
      number: parsed.link.number,
      url: canonicalUrl,
      rawUrl,
    });
    return true;
  };

  const scanProseSegment = (start: number, end: number) => {
    let i = start;
    while (i < end && mentions.length < limit) {
      const ch = markdown[i]!;
      if (ch === "<") {
        const rest = markdown.slice(i + 1, Math.min(end, i + 9)).toLowerCase();
        if (rest.startsWith("http://") || rest.startsWith("https://")) {
          const close = markdown.indexOf(">", i + 1);
          if (close !== -1 && close < end) {
            const inner = markdown.slice(i + 1, close);
            if (!/\s/u.test(inner)) {
              tryAddCandidate(inner);
              i = close + 1;
              continue;
            }
          }
        }
      }
      if (
        (ch === "h" || ch === "H") &&
        (i === 0 || !/[A-Za-z0-9]/u.test(markdown[i - 1]!)) &&
        (markdown.slice(i, Math.min(end, i + 7)).toLowerCase() === "http://" ||
          markdown.slice(i, Math.min(end, i + 8)).toLowerCase() === "https://")
      ) {
        let urlEnd = i + 7;
        while (urlEnd < end && !BARE_URL_STOP_RE.test(markdown[urlEnd]!)) {
          urlEnd += 1;
        }
        tryAddCandidate(markdown.slice(i, urlEnd));
        i = urlEnd;
        continue;
      }
      i += 1;
    }
  };

  const spans = scanMarkdownProtectedSpans(markdown);
  let cursor = 0;
  for (const span of spans) {
    if (mentions.length >= limit) break;
    if (span.start > cursor) {
      scanProseSegment(cursor, span.start);
    }
    if (mentions.length >= limit) break;
    if (span.destination !== null) {
      tryAddCandidate(span.destination);
    }
    cursor = Math.max(cursor, span.end);
  }
  if (mentions.length < limit && cursor < markdown.length) {
    scanProseSegment(cursor, markdown.length);
  }

  return mentions;
}

/**
 * Resolves the canonical turn key for each reply in a raw timeline/feed using the same response
 * boundary, steer-continuation, and subagent-wake folding rules as web and mobile timelines.
 */
export function deriveTurnPullRequestKeys(
  entries: ReadonlyArray<TurnPullRequestSourceEntry>,
  separateWakeRunIds: ReadonlySet<RunId> = new Set(),
): ReadonlyMap<string, string> {
  const promptIndexByRunId = new Map<RunId, number>();
  for (const [index, entry] of entries.entries()) {
    if ((entry.kind === "user" && !entry.isSteer) || entry.kind === "notification") {
      if (entry.runId !== null && !promptIndexByRunId.has(entry.runId)) {
        promptIndexByRunId.set(entry.runId, index);
      }
    }
  }

  const turnKeyByReplyId = new Map<string, string>();
  const wakeTargetByRunId = new Map<RunId, RunId>();
  const wakes = createSubagentWakeMatcher();
  let runlessKey: RunId | null = RunId.make("runless:initial");
  let responseKey: RunId | null = null;
  let previousKey: RunId | null = null;

  for (const [index, entry] of entries.entries()) {
    if (entry.kind === "notification") {
      const mappedRunId =
        entry.runId === null ? null : (wakeTargetByRunId.get(entry.runId) ?? entry.runId);
      if (previousKey !== null && mappedRunId === previousKey) {
        continue;
      }
      if (
        previousKey !== null &&
        entry.runId !== null &&
        entry.runId !== previousKey &&
        !separateWakeRunIds.has(entry.runId) &&
        wakes.matches(entry.item, previousKey)
      ) {
        wakeTargetByRunId.set(entry.runId, previousKey);
        continue;
      }
      runlessKey = entry.runId === null ? RunId.make(`runless:${entry.id}`) : null;
      responseKey = entry.runId ?? runlessKey;
      previousKey = responseKey;
      continue;
    }
    if (entry.kind === "user") {
      if (entry.isSteer) {
        // Steers continue the active response rather than starting a new turn.
        continue;
      }
      runlessKey = entry.runId === null ? RunId.make(`runless:${entry.id}`) : null;
      responseKey = entry.runId ?? runlessKey;
      previousKey = responseKey;
      continue;
    }
    if (entry.kind === "other") {
      if (entry.runId === null) continue;
      const resolvedRunId =
        responseKey !== null && (promptIndexByRunId.get(entry.runId) ?? -1) > index
          ? responseKey
          : entry.runId;
      previousKey = wakeTargetByRunId.get(resolvedRunId) ?? resolvedRunId;
      continue;
    }
    const ownRunId = entry.runId ?? runlessKey ?? responseKey;
    if (ownRunId === null) continue;
    const resolvedRunId =
      responseKey !== null && (promptIndexByRunId.get(ownRunId) ?? -1) > index
        ? responseKey
        : ownRunId;
    const turnRunId = wakeTargetByRunId.get(resolvedRunId) ?? resolvedRunId;
    if (entry.kind === "subagent") {
      for (const item of entry.items) wakes.record(item, turnRunId);
    }
    previousKey = turnRunId;
    if (entry.kind === "reply") {
      turnKeyByReplyId.set(entry.id, turnRunId);
    }
  }

  return turnKeyByReplyId;
}

/**
 * Deduplicates pull/merge request mentions across all settled visible reply rows sharing the same
 * turn key and assigns the consolidated list (up to 4 distinct PRs in first-seen order) to that
 * turn's last visible settled reply row.
 */
export function collectTurnPullRequestMentions(
  replies: ReadonlyArray<TurnPullRequestReplyInput>,
): ReadonlyMap<string, ReadonlyArray<MessagePullRequestMention>> {
  const byRowId = new Map<string, ReadonlyArray<MessagePullRequestMention>>();
  if (replies.length === 0) return byRowId;

  const turns = new Map<
    string,
    { anchorId: string | null; mentions: MessagePullRequestMention[]; seen: Set<string> | null }
  >();

  for (const reply of replies) {
    if (reply.streaming === true) continue;
    const trimmedNonEmpty = reply.text.trim().length > 0;
    const canAnchor = trimmedNonEmpty || reply.hasAttachments === true;
    let turn = turns.get(reply.turnKey);
    if (turn === undefined) {
      if (!canAnchor) continue;
      turn = { anchorId: null, mentions: [], seen: null };
      turns.set(reply.turnKey, turn);
    }
    if (canAnchor) {
      turn.anchorId = reply.id;
    }
    if (turn.mentions.length >= MAX_MESSAGE_PR_CARDS || !trimmedNonEmpty) {
      continue;
    }
    const rowMentions = extractMessagePullRequestMentions(reply.text, MAX_MESSAGE_PR_CARDS);
    if (rowMentions.length === 0) {
      continue;
    }
    turn.seen ??= new Set<string>();
    for (const mention of rowMentions) {
      if (turn.mentions.length >= MAX_MESSAGE_PR_CARDS) break;
      if (turn.seen.has(mention.key)) continue;
      turn.seen.add(mention.key);
      turn.mentions.push(mention);
    }
  }

  for (const turn of turns.values()) {
    if (turn.anchorId !== null && turn.mentions.length > 0) {
      byRowId.set(turn.anchorId, turn.mentions);
    }
  }

  return byRowId;
}

export function sameMessagePullRequestMentions(
  a: ReadonlyArray<MessagePullRequestMention> | undefined,
  b: ReadonlyArray<MessagePullRequestMention> | undefined,
): boolean {
  if (a === b) return true;
  const aLen = a?.length ?? 0;
  const bLen = b?.length ?? 0;
  if (aLen === 0 && bLen === 0) return true;
  if (!a || !b || aLen !== bLen) return false;
  return a.every(
    (mention, index) =>
      mention.key === b[index]?.key &&
      mention.url === b[index]?.url &&
      mention.rawUrl === b[index]?.rawUrl,
  );
}

/** Builds a provider-aware files/diff URL so `parsePullRequestAnchor` routes straight to the Code tab. */
export function pullRequestCodeTabUrl(prUrl: string, provider?: string): string {
  try {
    const parsed = new URL(prUrl);
    parsed.hash = "";
    const trimmedPath = parsed.pathname.replace(/\/+$/u, "");
    if (provider === "azure-devops" || /\/pullrequest\/\d+$/iu.test(trimmedPath)) {
      parsed.pathname = trimmedPath;
      parsed.searchParams.set("_a", "files");
      return parsed.toString();
    }
    parsed.search = "";
    if (provider === "gitlab" || /\/-\/merge_requests\/\d+$/iu.test(trimmedPath)) {
      parsed.pathname = `${trimmedPath}/diffs`;
    } else if (provider === "bitbucket" || /\/pull-requests\/\d+$/iu.test(trimmedPath)) {
      parsed.pathname = `${trimmedPath}/diff`;
    } else {
      parsed.pathname = `${trimmedPath}/files`;
    }
    return parsed.toString();
  } catch {
    return prUrl;
  }
}

export function shortFileLocation(
  path: string | null,
  line: number | null,
): { readonly shortFile: string | null; readonly fullPath: string | null } {
  if (path === null || path.trim() === "") return { shortFile: null, fullPath: null };
  const normalized = path.trim();
  const base = normalized.split("/").at(-1) ?? normalized;
  const suffix = line !== null && line > 0 ? `:${line}` : "";
  return {
    shortFile: `${base}${suffix}`,
    fullPath: `${normalized}${suffix}`,
  };
}

function truncateGraphemes(text: string, maxUnits: number): string {
  if (text.length <= maxUnits) return text;
  const characters = Array.from(text);
  let end = 0;
  for (let units = 0; end < characters.length; end++) {
    units += characters[end]!.length;
    if (units > maxUnits - 1) break;
  }
  end = graphemeCutIndex(characters, end);
  const kept = trimCutPrefix(characters.slice(0, end).join(""), characters[end] ?? "");
  return `${kept}…`;
}

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'");
}

function extractSeverityBadge(raw: string): {
  readonly severity: ReviewFindingSeverity | null;
  readonly withoutBadge: string;
} {
  // Match bot badges such as `![P1 Badge](https://...)` or leading `[P1]` / `**P1**` tokens.
  const imgBadge = raw.match(/!\[(P[0-3])(?:\s+badge)?\]\([^)]*\)/iu);
  if (imgBadge?.[1]) {
    const severity = imgBadge[1].toUpperCase() as ReviewFindingSeverity;
    return {
      severity,
      withoutBadge: raw.replace(imgBadge[0], " "),
    };
  }
  const htmlImgBadge = raw.match(/<img\b[^>]*\balt=["'](P[0-3])(?:\s+badge)?["'][^>]*>/iu);
  if (htmlImgBadge?.[1]) {
    const severity = htmlImgBadge[1].toUpperCase() as ReviewFindingSeverity;
    return {
      severity,
      withoutBadge: raw.replace(htmlImgBadge[0], " "),
    };
  }
  const stripped = raw
    .replace(/<!--[\s\S]*?-->/gu, " ")
    .replace(/<\/?(?:sub|sup|strong|b|em|i|span)\b[^>]*>/giu, "")
    .trimStart();
  const leadingToken = stripped.match(
    /^(?:\*{1,2}|\[)?(P[0-3])(?:\*{1,2}|\])?(?:\s*[:—–-]\s*|\s+)/u,
  );
  if (leadingToken?.[1]) {
    const severity = leadingToken[1].toUpperCase() as ReviewFindingSeverity;
    return {
      severity,
      withoutBadge: stripped.slice(leadingToken[0].length),
    };
  }
  return { severity: null, withoutBadge: raw };
}

function stripInlineEmphasis(text: string): string {
  return text
    .replace(/\*\*([^*\n]+)\*\*/gu, "$1")
    .replace(/(?<![\p{L}\p{N}_])__([^_\n]+)__(?![\p{L}\p{N}_])/gu, "$1")
    .replace(/~~([^~\n]+)~~/gu, "$1")
    .replace(/(?<!\*)\*([^*\s](?:[^*\n]*[^*\s])?)\*(?!\*)/gu, "$1")
    .replace(/(?<![\p{L}\p{N}_])_([^_\s](?:[^_\n]*[^_\s])?)_(?![\p{L}\p{N}_])/gu, "$1");
}

function protectInlineCodeSpans(text: string): {
  readonly masked: string;
  readonly spans: ReadonlyArray<string>;
} {
  const spans: string[] = [];
  let result = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "`") {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === "`") {
        ticks += 1;
      }
      let cursor = i + ticks;
      let closing = -1;
      while (cursor < text.length) {
        if (text[cursor] === "`") {
          let run = 0;
          while (cursor + run < text.length && text[cursor + run] === "`") {
            run += 1;
          }
          if (run === ticks) {
            closing = cursor;
            break;
          }
          cursor += run;
        } else {
          cursor += 1;
        }
      }
      if (closing !== -1) {
        let content = text.slice(i + ticks, closing);
        if (
          content.length >= 2 &&
          content.startsWith(" ") &&
          content.endsWith(" ") &&
          /[^ ]/u.test(content)
        ) {
          content = content.slice(1, -1);
        }
        const token = `\u0000CODE${spans.length}\u0000`;
        spans.push(content);
        result += token;
        i = closing + ticks;
        continue;
      }
      result += text.slice(i, i + ticks);
      i += ticks;
      continue;
    }
    result += text[i];
    i += 1;
  }
  return { masked: result, spans };
}

function restoreInlineCodeSpans(text: string, spans: ReadonlyArray<string>): string {
  if (spans.length === 0) return text;
  return text.replace(/\u0000CODE(\d+)\u0000/gu, (_, index: string) => spans[Number(index)] ?? "");
}

/**
 * Strips bot badges, HTML comments, `<details>` boilerplate, and markdown formatting from a
 * real review comment while preserving inline code identifiers and JSX/generic syntax.
 */
export function cleanPullRequestCommentHeadline(rawBody: string): {
  readonly severity: ReviewFindingSeverity | null;
  readonly headline: string | null;
} {
  if (rawBody.trim() === "") return { severity: null, headline: null };
  // Strip fenced code blocks first, then protect inline code spans before removing HTML comments,
  // severity badges, details sections, or tags so inline code like `<details>source</details>` stays intact.
  const withoutFences = rawBody.replace(/```[\s\S]*?```/gu, " ").replace(/~~~[\s\S]*?~~~/gu, " ");
  const { masked, spans } = protectInlineCodeSpans(withoutFences);
  const withoutComments = masked.replace(/<!--[\s\S]*?-->/gu, " ");
  const { severity, withoutBadge } = extractSeverityBadge(withoutComments);
  const cleaned = withoutBadge
    .replace(/<details\b[\s\S]*?<\/details>/giu, "\n")
    // Replace markdown images with empty string, and links `[label](url)` with `label`.
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
    // Drop known HTML tags without erasing JSX components or generic type parameters.
    .replace(HTML_TAG_RE, " ");

  const rawLines = cleaned.split(/\r?\n/u);
  const normalizeLine = (line: string) => {
    const prose = stripInlineEmphasis(
      decodeBasicHtmlEntities(line).replace(/^\s*(?:>+\s*|#{1,6}\s+|[-*+]\s+|\d+\.\s+)/u, ""),
    );
    return restoreInlineCodeSpans(prose, spans).replace(/\s+/gu, " ").trim();
  };

  // Prefer the first non-quoted prose line over leading quoted context lines.
  const proseLines = rawLines
    .filter((line) => !/^\s*>/u.test(line))
    .map(normalizeLine)
    .filter((line) => line.length > 0 && !/^[-_=*]{3,}$/u.test(line));
  const fallbackLines =
    proseLines.length > 0
      ? proseLines
      : rawLines
          .map(normalizeLine)
          .filter((line) => line.length > 0 && !/^[-_=*]{3,}$/u.test(line));

  const firstLine = fallbackLines[0];
  if (!firstLine) return { severity, headline: null };
  return {
    severity,
    headline: truncateGraphemes(firstLine, HEADLINE_MAX_LENGTH),
  };
}

/**
 * Detects automated bot status/review-summary receipts (such as Codex review summary blocks or
 * Vercel/Netlify deploy tables) that should not be counted as actionable unresolved reviews.
 */
export function isBotReviewSummaryComment(
  comment: Pick<PullRequestComment, "kind" | "author" | "body">,
): boolean {
  if (comment.kind !== "issue-comment") return false;
  const body = comment.body;
  if (/<!--\s*codex-pull-request-review-summary\s*-->/iu.test(body)) return true;
  const login = comment.author?.login.toLowerCase() ?? "";
  const isBot = comment.author?.isBot === true || login.endsWith("[bot]") || login.endsWith("-bot");
  if (!isBot) return false;
  if (/<details\b[\s\S]*?<summary\b/iu.test(body)) return true;
  if (/review summary|walkthrough|deployment/iu.test(body)) return true;
  return false;
}

function isActorBot(actor: PullRequestActor | null): boolean {
  if (actor === null) return false;
  if (actor.isBot === true) return true;
  const login = actor.login.toLowerCase();
  return login.endsWith("[bot]") || login.endsWith("-bot");
}

function summarizeConversationThread(
  thread: PullRequestConversationThread,
): MessagePullRequestThreadSummary | null {
  if (thread.isResolved || thread.comments.length === 0) return null;
  let root = thread.comments[0]!;
  for (const candidate of thread.comments) {
    if (Date.parse(candidate.createdAt) < Date.parse(root.createdAt)) {
      root = candidate;
    }
  }
  const { severity, headline } = cleanPullRequestCommentHeadline(root.body);
  const { shortFile, fullPath } = shortFileLocation(thread.path, thread.line);
  const targetUrl =
    thread.comments.find((comment) => comment.url !== null)?.url ?? root.url ?? null;
  const replyCount = Math.max(thread.comments.length, thread.commentCount ?? 0);
  return {
    id: thread.id,
    author: root.author,
    isBot: isActorBot(root.author),
    severity,
    headline,
    path: thread.path,
    line: thread.line,
    shortFile,
    fullPath,
    replyCount,
    isOutdated: thread.isOutdated,
    targetUrl,
    createdAt: root.createdAt,
  };
}

export function summarizeMessagePullRequestActivity(
  activity: PullRequestActivity | null,
): MessagePullRequestActivitySummary | null {
  if (activity === null) return null;
  const threads = pullRequestConversationThreads(activity);
  const unresolved: MessagePullRequestThreadSummary[] = [];
  for (const thread of threads) {
    const summary = summarizeConversationThread(thread);
    if (summary !== null) unresolved.push(summary);
  }
  unresolved.sort((left, right) => {
    const outdatedDiff = Number(left.isOutdated) - Number(right.isOutdated);
    if (outdatedDiff !== 0) return outdatedDiff;
    const leftRank = left.severity === null ? 99 : SEVERITY_ORDER[left.severity];
    const rightRank = right.severity === null ? 99 : SEVERITY_ORDER[right.severity];
    if (leftRank !== rightRank) return leftRank - rightRank;
    return (Date.parse(left.createdAt) || 0) - (Date.parse(right.createdAt) || 0);
  });

  const botReceiptCount = activity.comments.filter((comment) =>
    isBotReviewSummaryComment(comment),
  ).length;
  const threadCommentCount = threads.reduce(
    (sum, thread) => sum + Math.max(thread.comments.length, thread.commentCount ?? 0),
    0,
  );
  const totalCommentCount = Math.max(
    activity.commentCount,
    activity.comments.length,
    threadCommentCount,
  );
  const threadsIncomplete =
    activity.reviewThreadsTruncated === true ||
    (activity.reviewThreadsTruncated === undefined && activity.commentsTruncated === true);
  return {
    unresolvedThreads: unresolved,
    unresolvedCount: unresolved.length,
    botReceiptCount,
    totalCommentCount,
    threadsIncomplete,
  };
}

export function resolveMessagePullRequestReviewsStatus(
  summary: MessagePullRequestActivitySummary | null,
): MessagePullRequestReviewsStatus {
  if (summary === null) return "unknown";
  return summary.threadsIncomplete ? "incomplete" : "complete";
}

/** Counts checks using the same semantics as detail views: only `success` counts as passed. */
export function summarizeMessagePullRequestCheckCounts(
  checks: ReadonlyArray<PullRequestCheck>,
): MessagePullRequestCheckCounts {
  let passed = 0;
  let failed = 0;
  let pending = 0;
  for (const check of checks) {
    if (check.status === "success") passed += 1;
    else if (check.status === "failure" || check.status === "cancelled") failed += 1;
    else if (check.status === "pending" || check.status === "action-required") pending += 1;
  }
  return { total: checks.length, passed, failed, pending };
}

export function classifyMessagePullRequestChecks(
  checks: ReadonlyArray<PullRequestCheck>,
): MessagePullRequestChecksState {
  if (checks.length === 0) return "none";
  const counts = summarizeMessagePullRequestCheckCounts(checks);
  if (counts.failed > 0) return "failing";
  if (counts.pending > 0) return "pending";
  return counts.passed > 0 ? "passing" : "none";
}

export function resolveMessagePullRequestCardAction(input: {
  readonly detail: Pick<
    PullRequestDetail,
    | "state"
    | "isDraft"
    | "mergeability"
    | "reviewDecision"
    | "headSha"
    | "autoMergeEnabled"
    | "mergeQueue"
    | "capabilities"
    | "viewerPermissions"
  > | null;
  readonly checksState: MessagePullRequestChecksState;
  readonly unresolvedCount: number;
  readonly reviewsStatus: MessagePullRequestReviewsStatus;
  readonly stackGuard?: MessagePullRequestStackGuard;
  readonly canWrite: boolean;
  readonly canHandoff: boolean;
  readonly allowedMergeMethods: ReadonlyArray<PullRequestMergeMethod>;
  readonly pendingAction: PullRequestAction | null;
}): MessagePullRequestCardAction {
  const {
    detail,
    checksState,
    unresolvedCount,
    reviewsStatus,
    stackGuard = "allowed",
    canWrite,
    canHandoff,
    allowedMergeMethods,
  } = input;
  if (input.pendingAction === "merge") return "merging";
  if (detail === null) return "readonly";
  if (detail.state === "merged") return "merged";
  if (detail.state === "closed") return "closed";

  const canAction = (action: PullRequestAction) =>
    canWrite &&
    detail.capabilities.actions.includes(action) &&
    detail.viewerPermissions.actions.includes(action);

  if (detail.mergeability === "conflicting") {
    return canHandoff ? "resolve-conflicts" : "readonly";
  }
  if (detail.isDraft) {
    return canAction("ready") ? "mark-ready" : "readonly";
  }
  if (checksState === "failing") {
    return canHandoff ? "fix-checks" : "readonly";
  }
  if (detail.autoMergeEnabled === true || detail.mergeQueue !== undefined) {
    return "auto-merge-armed";
  }
  if (checksState === "pending") {
    if (unresolvedCount > 0 || detail.reviewDecision === "changes-requested") {
      return canHandoff ? "address-reviews" : "checks-pending";
    }
    if (reviewsStatus !== "complete") {
      return "reviews-unknown";
    }
    if (
      detail.autoMergeEnabled === false &&
      canAction("enable-auto-merge") &&
      allowedMergeMethods.length > 0 &&
      Boolean(detail.headSha)
    ) {
      if (stackGuard === "stacked" || stackGuard === "error") return "merge-stack";
      if (stackGuard === "checking") return "checking-stack";
      return "enable-auto-merge";
    }
    return "checks-pending";
  }
  if (unresolvedCount > 0 || detail.reviewDecision === "changes-requested") {
    return canHandoff ? "address-reviews" : "readonly";
  }
  if (reviewsStatus !== "complete") {
    return "reviews-unknown";
  }
  if (detail.reviewDecision === "review-required") {
    return "review-required";
  }
  if (canAction("merge") && allowedMergeMethods.length > 0 && Boolean(detail.headSha)) {
    if (stackGuard === "stacked" || stackGuard === "error") return "merge-stack";
    if (stackGuard === "checking") return "checking-stack";
    return "merge";
  }
  return "readonly";
}
