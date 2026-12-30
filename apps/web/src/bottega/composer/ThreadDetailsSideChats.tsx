/**
 * [INPUT]: The visible side-chat relationships of one thread and its existing paginated list.
 * [OUTPUT]: Current chats and folded history with a persistent disclosure and a visible failure count.
 * [POS]: Side-chat section of the thread details panel.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadRelationshipWalkRow } from "@t3tools/client-runtime/state/thread-relationships";
import * as Arr from "effect/Array";
import { useGT } from "gt-react";
import { useState, type ReactNode } from "react";
import { MessagesSquareIcon } from "~/bottega/icons";
import { ThreadDetailsCollapsibleSection } from "./ThreadDetailsCollapsibleSection";
import { ThreadDetailsFailureCount } from "./ThreadDetailsLineageGroupHeader";
import { useThreadDetailsSectionExpanded } from "./threadDetailsCollapseStore";

type Rows = ReadonlyArray<ThreadRelationshipWalkRow>;

export function isFinishedAgentStatus(status: string | null | undefined) {
  return [
    "completed",
    "idle",
    "cancelled",
    "failed",
    "error",
    "interrupted",
    "rolled_back",
  ].includes(status ?? "");
}

export function ThreadDetailsSideChats({
  rows,
  children,
}: {
  readonly rows: Rows;
  readonly children: (rows: Rows, label: string | null) => ReactNode;
}) {
  const gt = useGT();
  const { current = [], previous = [] } = Arr.groupBy(rows, ({ edge }) =>
    isFinishedAgentStatus(edge.status) ? "previous" : "current",
  );
  const running = current.filter(({ edge }) => edge.status === "running").length;
  const historyOnly = current.length === 0;
  const [expanded, toggle] = useThreadDetailsSectionExpanded("sideChats");
  const [historyOpen, setHistoryOpen] = useState(false);
  // An idle disclosure belongs to this run. Reset it without replacing the focused button.
  if (!historyOnly && historyOpen) setHistoryOpen(false);
  const failed = previous.filter(
    ({ edge }) => edge.status === "failed" || edge.status === "error",
  ).length;
  const summary =
    historyOnly && !historyOpen && failed > 0 ? (
      <ThreadDetailsFailureCount failedCount={failed} />
    ) : running ? (
      gt`${{ count: running }} running`
    ) : (
      rows.length
    );
  return (
    <ThreadDetailsCollapsibleSection
      headingId="thread-details-side-chats-heading"
      bodyId="thread-details-side-chats-body"
      title={gt`Side chats`}
      accessibleTitle={gt`Side chats`}
      icon={<MessagesSquareIcon aria-hidden />}
      summary={summary}
      expanded={historyOnly ? historyOpen : expanded}
      onToggle={historyOnly ? () => setHistoryOpen(!historyOpen) : toggle}
      data-thread-side-chats-panel
    >
      {children(historyOnly ? previous : current, null)}
      {!historyOnly && previous.length > 0 ? children(previous, gt`Previous side chats`) : null}
    </ThreadDetailsCollapsibleSection>
  );
}
