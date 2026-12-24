/**
 * [INPUT]: Private receipts, visible timeline rows and the history boundary.
 * [OUTPUT]: Placement, responsive layout and localized copy for delivered postcards.
 * [POS]: Shared by the web timeline and the native thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { SnoozeLetter, SnoozeReceipt } from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import { msg, type M } from "gt-i18n";

export const receivedLabel = msg({ context: "postal stamp on a received letter" })`Received`;
export const acknowledgeLetterLabel = msg({ context: "acknowledge a snooze letter" })`Got it`;
export const showLetterLabel = msg({ context: "show the full snooze letter" })`Show more`;
export const shortenLetterLabel = msg({ context: "shorten the snooze letter" })`Show less`;
export const expandNoteLabel = msg("Expand note");
export const collapseNoteLabel = msg("Collapse note");

export const postalMark = "BOTTEGA POST";
export const postcardWaves =
  "M0 4q6 4 12 0t12 0t12 0t12 0M0 10q6 4 12 0t12 0t12 0t12 0M0 16q6 4 12 0t12 0t12 0t12 0";
export const POSTCARD_STUB_MIN_WIDTH = 520;

export function letterDeliveryLabel(time: string) {
  return msg`Delivered ${{ time }}`;
}

export function letterTimes(
  sent: Date,
  delivered: Date,
  receivedAt: string | null,
  locale: string | undefined,
  m: M,
) {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const rows = [
    { label: m(msg("Mailed")), time: format.format(sent) },
    { label: m(msg("Delivered")), time: format.format(delivered) },
  ];
  if (receivedAt) {
    rows.push({
      label: m(msg({ context: "receipt time of a snooze letter" })`Received`),
      time: format.format(DateTime.toDateUtc(DateTime.makeUnsafe(receivedAt))),
    });
  }
  return rows;
}

export function calendarDay(date: Date) {
  // Compare the local days even when daylight saving time changes between them.
  return Math.floor((date.getTime() - date.getTimezoneOffset() * 60_000) / 86_400_000);
}

export function letterTitle(sent: Date, delivered: Date, locale: string | undefined) {
  const days = calendarDay(delivered) - calendarDay(sent);
  if (days === 1) return msg`From you yesterday`;
  if (days === 0) {
    const hours = Math.floor((delivered.getTime() - sent.getTime()) / 3_600_000);
    if (hours < 1) return msg`From you a moment ago`;
    if (typeof Intl.RelativeTimeFormat === "function") {
      const elapsed = new Intl.RelativeTimeFormat(locale).format(-hours, "hour");
      return msg`From you ${{ elapsed }}`;
    }
  }
  const date = sent.toLocaleDateString(locale, { month: "short", day: "numeric" });
  return msg`A letter from ${{ date }}`;
}

export function receiptDate(receivedAt: string) {
  const at = DateTime.toDateUtc(DateTime.makeUnsafe(receivedAt));
  const date = at.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${date} · ${time}`;
}

export interface LetterVisit<Delivery> {
  readonly identity: string;
  readonly sentAt: string;
  readonly pending: Delivery | null;
}

// The sidebar and thread detail can arrive in either order. Bridge the gap only
// for a letter seen in this visit, dropping its action once the host signs it.
export function letterVisit<Delivery extends { readonly letter: SnoozeLetter }>(
  previous: LetterVisit<Delivery> | null,
  identity: string | null,
  delivery: Delivery | null | undefined,
  pendingSentAt: string | undefined,
  latest: SnoozeReceipt | undefined,
): LetterVisit<Delivery> | null {
  // A covered native screen stays mounted, but its visit has ended.
  if (identity === null) return null;
  const seen = previous?.identity === identity ? previous : null;
  if (delivery && delivery.letter.sentAt !== latest?.sentAt) {
    const sentAt = delivery.letter.sentAt;
    return seen?.sentAt === sentAt ? seen : { identity, sentAt, pending: delivery };
  }
  if (!seen) return null;
  if (latest?.sentAt === seen.sentAt) return seen.pending ? { ...seen, pending: null } : seen;
  return pendingSentAt === seen.sentAt ? seen : null;
}

export function receiptPositions<
  Row extends { readonly id: string; readonly createdAt: string | null },
>(
  rows: ReadonlyArray<Row>,
  receipts: ReadonlyArray<SnoozeReceipt> | undefined,
  anchorFor: (
    row: Row,
  ) =>
    | string
    | ReadonlyArray<{ readonly questionAnswer?: { readonly requestId: string } | undefined }>
    | undefined,
  hasMoreHistory: boolean,
): ReadonlyMap<string | null, ReadonlyArray<SnoozeReceipt>> {
  const result = new Map<string | null, SnoozeReceipt[]>();
  if (!receipts?.length || (hasMoreHistory && !rows.length)) return result;
  const anchors = new Map<string, string>();
  for (const row of rows) {
    const anchor = anchorFor(row);
    if (typeof anchor === "string") anchors.set(anchor, row.id);
    // Both feeds fold a live reply into the work row containing its question.
    else if (anchor) {
      for (const { questionAnswer } of anchor) {
        if (questionAnswer) anchors.set(`async-answer:${questionAnswer.requestId}`, row.id);
      }
    }
  }

  // Receipts are appended in server order. A manual receipt or a deleted reply
  // falls back to the first subsequent row, without pulling in unloaded history.
  let index = 0;
  for (const receipt of receipts) {
    let anchor = receipt.beforeMessageId && anchors.get(receipt.beforeMessageId);
    if (anchor === undefined) {
      while (index < rows.length && (rows[index]!.createdAt ?? "") < receipt.receivedAt) index++;
      if (index === 0 && hasMoreHistory && (rows[0]?.createdAt ?? "") > receipt.receivedAt)
        continue;
      anchor = rows[index]?.id;
    }
    const key = anchor ?? null;
    const group = result.get(key);
    if (group) group.push(receipt);
    else result.set(key, [receipt]);
  }
  return result;
}
