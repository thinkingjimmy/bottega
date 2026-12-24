/**
 * [INPUT]: Grouped conversation rows, the current delivery, and the owner's thread detail.
 * [OUTPUT]: Postcards with stable keys through optimistic sends and host acknowledgements.
 * [POS]: Presentation only, after chat history and model-facing entries have been built.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  letterVisit,
  receiptPositions,
  type LetterVisit,
} from "@t3tools/client-runtime/bottega/snooze-timeline";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { SnoozeLetter, SnoozeReceipt } from "@t3tools/contracts/bottega";
import { useState } from "react";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";

export interface LetterDelivery {
  readonly letter: SnoozeLetter;
  readonly wokeAt: string;
  readonly onAcknowledge: () => Promise<boolean>;
}

export interface TimelineLetters {
  readonly delivery: LetterDelivery | null;
  readonly pendingSentAt: string | undefined;
  readonly receipts: ReadonlyArray<SnoozeReceipt> | undefined;
  readonly sending: MessageId | undefined;
}

export interface SnoozeRow {
  readonly kind: "snooze-letter";
  readonly id: string;
  readonly createdAt: string;
  readonly postcard:
    | LetterDelivery
    | {
        readonly letter: SnoozeReceipt;
        readonly wokeAt: string;
        readonly receivedAt: string;
        readonly openOnReceipt: boolean;
      };
}

function userMessageId(row: MessagesTimelineRow) {
  return row.kind === "message" && row.message.role === "user" ? row.message.id : undefined;
}

export function useSnoozeRows(
  rows: MessagesTimelineRow[],
  identity: string,
  letters: TimelineLetters | undefined,
  hasMoreHistory: boolean,
): MessagesTimelineRow[] {
  const [seen, setSeen] = useState<LetterVisit<LetterDelivery> | null>(null);
  const receipts = letters?.receipts;
  const visit = letterVisit(
    seen,
    identity,
    letters?.delivery,
    letters?.pendingSentAt,
    receipts?.at(-1),
  );
  if (visit !== seen) setSeen(visit);
  const pending = visit?.pending ? (letters?.delivery ?? visit.pending) : null;
  if (!pending && !receipts?.length) return rows;
  const positions = receiptPositions(
    rows,
    receipts,
    (row) =>
      row.kind === "work" || row.kind === "work-live" ? row.groupedEntries : userMessageId(row),
    hasMoreHistory,
  );
  const sending =
    pending && letters?.sending
      ? rows.find((row) => userMessageId(row) === letters.sending)
      : undefined;
  const result: MessagesTimelineRow[] = [];
  function insertBefore(row?: MessagesTimelineRow) {
    for (const letter of positions.get(row?.id ?? null) ?? []) {
      result.push({
        kind: "snooze-letter",
        id: `letter:${letter.sentAt}`,
        createdAt: letter.wokeAt,
        postcard: {
          letter,
          wokeAt: letter.wokeAt,
          receivedAt: letter.receivedAt,
          openOnReceipt: !!letter.beforeMessageId && visit?.sentAt === letter.sentAt,
        },
      });
    }
    if (pending && row === sending) {
      result.push({
        kind: "snooze-letter",
        id: `letter:${pending.letter.sentAt}`,
        createdAt: pending.wokeAt,
        postcard: pending,
      });
    }
  }
  for (const row of rows) {
    insertBefore(row);
    result.push(row);
  }
  insertBefore();
  return result;
}
