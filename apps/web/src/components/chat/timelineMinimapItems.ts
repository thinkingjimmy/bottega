/**
 * [INPUT]: Timeline rows and shared Markdown and composer reference parsers.
 * [OUTPUT]: Turn metadata, daily minimap markers, and plain-text previews.
 * [POS]: Groups the thread directory without changing the message timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  assistantCitationsToPlainText,
  splitsSurrogatePair,
} from "@t3tools/shared/assistantCitations";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";
import type { Nodes } from "hast";

import { markdownTree } from "~/markdown/wordsHast";

import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

export interface TimelineMinimapItem {
  readonly id: string;
  readonly rowIndex: number;
  readonly createdAt: string;
  readonly userText: string | null;
  readonly assistantText: string | null;
}

export function deriveTimelineMinimapItems(
  rows: ReadonlyArray<MessagesTimelineRow>,
): TimelineMinimapItem[] {
  const items: TimelineMinimapItem[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row?.kind !== "message" || row.message.role !== "user") {
      continue;
    }

    items.push({
      id: row.id,
      rowIndex: index,
      createdAt: row.message.createdAt,
      userText: isAttachmentOnlyBootstrapPrompt(row.message.text) ? "" : row.message.text,
      assistantText: resolveFinalAssistantTextForTurn(rows, index),
    });
  }
  return items;
}

export interface TimelineMinimapMarker {
  readonly id: string;
  readonly day: number | null;
  readonly turnIndices: number[];
}

export function timelineMinimapLocalDay(timestamp: number): number {
  return new Date(timestamp).setHours(0, 0, 0, 0);
}

export function groupTimelineMinimapItems(
  items: ReadonlyArray<TimelineMinimapItem>,
  today: number,
): TimelineMinimapMarker[] {
  const markers: TimelineMinimapMarker[] = [];
  const days = new Map<number, TimelineMinimapMarker>();
  for (const [index, item] of items.entries()) {
    const day = timelineMinimapLocalDay(Date.parse(item.createdAt));
    if (day < today) {
      const existing = days.get(day);
      if (existing) {
        existing.turnIndices.push(index);
      } else {
        const marker = { id: `day:${day}`, day, turnIndices: [index] };
        days.set(day, marker);
        markers.push(marker);
      }
    } else {
      markers.push({ id: item.id, day: null, turnIndices: [index] });
    }
  }
  return markers;
}

function resolveFinalAssistantTextForTurn(
  rows: ReadonlyArray<MessagesTimelineRow>,
  userRowIndex: number,
) {
  let finalAssistantText: string | null = null;
  for (let index = userRowIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    if (row?.kind !== "message") {
      continue;
    }
    if (row.message.role === "user") {
      break;
    }
    if (row.message.role === "assistant" && /\S/.test(row.message.text)) {
      finalAssistantText = row.message.text;
    }
  }
  return finalAssistantText;
}

// Elements whose children run together; every other element is separated by a space.
// A tight list item holds its text bare, without the paragraph a loose one wraps it in.
const INLINE_PARENTS = new Set([
  "p",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "td",
  "th",
  "em",
  "strong",
  "del",
  "a",
  "code",
  "span",
  "sup",
  "sub",
]);

function markdownNodeText(node: Nodes): string {
  if (node.type === "text") return node.value;
  if (node.type === "element" && node.tagName === "br") return " ";
  if (node.type === "element" && node.tagName === "img") return String(node.properties.alt ?? "");
  if (node.type !== "element" && node.type !== "root") return "";
  // Footnote markers and the footnote list are not part of the message's prose.
  if (
    node.type === "element" &&
    (node.properties.dataFootnotes !== undefined || node.properties.dataFootnoteRef !== undefined)
  )
    return "";
  const separator = node.type === "element" && INLINE_PARENTS.has(node.tagName) ? "" : " ";
  const text = node.children.map(markdownNodeText).join(separator);
  // A thread autolink's only text is its URL.
  return node.type === "element" && node.tagName === "a" && parseThreadLinkHref(text) !== null
    ? "a thread"
    : text;
}

/** Markdown as one line of the text it renders, without markup or link targets. */
export function markdownPlainText(markdown: string, options?: { escapeHtml?: boolean }): string {
  return markdownNodeText(markdownTree(markdown, options)).replace(/\s+/g, " ").trim();
}

// The tooltip shows a few lines; bound parsing work for long messages and streaming responses.
function markdownMinimapPreview(markdown: string | null, options?: { escapeHtml?: boolean }) {
  if (markdown === null) return null;
  const compact = markdownPlainText(
    markdown.slice(0, splitsSurrogatePair(markdown, 1_500) ? 1_499 : 1_500),
    options,
  );
  return compact.length > 0 ? compact : null;
}

export function timelineMinimapUserPreview(text: string | null): string | null {
  return text === null
    ? null
    : markdownMinimapPreview(
        assistantCitationsToPlainText(
          replaceComposerContextReferences(text, (reference) => reference.label),
        ),
        { escapeHtml: true },
      );
}

export function resolveTimelineMinimapPreview(
  item: TimelineMinimapItem | null,
): TimelineMinimapItem | null {
  return item === null
    ? null
    : {
        ...item,
        userText: timelineMinimapUserPreview(item.userText),
        assistantText: markdownMinimapPreview(item.assistantText),
      };
}
