/**
 * [INPUT]: Visible feed rows, the current wake action and the owner's thread detail.
 * [OUTPUT]: Private postcards above their replies or at the end of the feed.
 * [POS]: Keeps letters outside the provider's message and turn grouping.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useIsFocused } from "@react-navigation/native";
import {
  letterVisit,
  receiptPositions,
  type LetterVisit,
} from "@t3tools/client-runtime/bottega/snooze-timeline";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useState, type ReactNode } from "react";
import { useQuietThreadStructure } from "../../../state/use-thread-detail";
import type { GroupedThreadFeedRow } from "../../threads/pending-thread-feed";
import type { ThreadStatusLineModel } from "../../threads/thread-context-divider";
import { MobileSnoozeLetterNotice } from "./MobileSnoozeLetter";

type Delivery = NonNullable<ThreadStatusLineModel["delivery"]> & {
  action: NonNullable<ThreadStatusLineModel["action"]>;
};
const emptyCards: ReadonlyMap<string | null, ReactNode[]> = new Map();

function userMessageId(row: GroupedThreadFeedRow) {
  return row.type === "message" && row.message.role === "user" ? row.message.id : undefined;
}

export function useMobileSnoozeTimeline(
  ref: ScopedThreadRef | null,
  identity: string,
  rows: ReadonlyArray<GroupedThreadFeedRow>,
  statusLines: ReadonlyArray<ThreadStatusLineModel> | undefined,
  hasMoreHistory: boolean,
  width: number,
) {
  const focused = useIsFocused();
  const thread = useQuietThreadStructure(ref)?.projection.thread;
  const receipts = thread?.snoozeReceipts;
  const line = statusLines?.find((item) => item.delivery);
  const delivery = line?.delivery && line.action ? { ...line.delivery, action: line.action } : null;
  const [seen, setSeen] = useState<LetterVisit<Delivery> | null>(null);
  const visit = letterVisit(
    seen,
    focused ? identity : null,
    delivery,
    thread?.snoozeLetter?.sentAt,
    receipts?.at(-1),
  );
  if (visit !== seen) setSeen(visit);
  const pending = visit?.pending ? (delivery ?? visit.pending) : null;
  const next = pending
    ? rows.find((row) => row.type === "message" && row.pendingMessage && userMessageId(row))
    : undefined;
  // A reply moves the postcard from the footer into a different list cell.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  if (!focused && expanded.size) setExpanded(new Set());
  if (!receipts?.length && !pending) return { cards: emptyCards, statusLines };
  function presentation(sentAt: string) {
    const id = identity + ":" + sentAt;
    return {
      width,
      expanded: expanded.has(id),
      onToggle: () =>
        setExpanded((current) => {
          const next = new Set(current);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
    };
  }
  const positions = receiptPositions(
    rows,
    receipts,
    (row) =>
      row.type === "activity-group"
        ? row.activities.map((activity) => activity.workEntry)
        : userMessageId(row),
    hasMoreHistory,
  );
  const cards = new Map<string | null, ReactNode[]>();
  for (const [key, letters] of positions) {
    cards.set(
      key,
      letters.map((letter) => (
        <MobileSnoozeLetterNotice
          key={focused ? letter.sentAt : `covered:${letter.sentAt}`}
          {...presentation(letter.sentAt)}
          letter={letter}
          time={letter.wokeAt}
          receivedAt={letter.receivedAt}
          openOnReceipt={!!letter.beforeMessageId && visit?.sentAt === letter.sentAt}
        />
      )),
    );
  }

  // Keep the pending card above the local echo until the host accepts the send.
  if (pending) {
    const key = next?.id ?? null;
    const card = (
      <MobileSnoozeLetterNotice
        key={pending.letter.sentAt}
        {...pending}
        {...presentation(pending.letter.sentAt)}
      />
    );
    cards.set(key, [...(cards.get(key) ?? []), card]);
  }
  return {
    cards,
    statusLines: delivery ? statusLines?.filter((item) => item !== line) : statusLines,
  };
}
