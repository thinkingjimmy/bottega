/**
 * [INPUT]: The thread's latest task list plan, completed count, current step, count badge, and expanded toggle state.
 * [OUTPUT]: Bottega's full-density Tasks section with a persistent header and single-row collapsed all-done layout.
 * [POS]: Extracted Bottega presentation for ThreadDetailsTasks in the thread details panel.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { OrchestrationV2PlanStep } from "@t3tools/contracts";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import { CheckIcon, ChevronDownIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import type { TaskListPlan } from "~/session-logic";

const STATUS_LABEL = {
  pending: msg({ context: "task step that has not started" })`Pending`,
  running: msg("Running"),
  completed: msg("Completed"),
} satisfies Record<OrchestrationV2PlanStep["status"], string | Msg>;

/** Bottega's full-density task list: keeps the header mounted and collapses all-done into one row. */
export function ThreadDetailsTasksSection({
  plan,
  done,
  current,
  count,
  expanded,
  onToggleExpanded,
}: {
  readonly plan: TaskListPlan;
  readonly done: number;
  readonly current: OrchestrationV2PlanStep | undefined;
  readonly count: ReactNode;
  readonly expanded: boolean;
  readonly onToggleExpanded: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const collapsedAllDone = !expanded && !current;
  const toggleButton = (
    <Button
      variant="ghost-muted"
      size="micro"
      className="group/tasks-toggle"
      aria-expanded={expanded}
      aria-label={
        expanded
          ? gt`Collapse tasks, ${{ done }} of ${{ total: plan.steps.length }} completed`
          : gt`Expand tasks, ${{ done }} of ${{ total: plan.steps.length }} completed`
      }
      onClick={onToggleExpanded}
    >
      {collapsedAllDone ? (
        <span className="me-0.5 font-normal text-muted-foreground/60 transition-colors group-hover/tasks-toggle:text-muted-foreground">
          {gt`All done`}
        </span>
      ) : null}
      {count}
      <ChevronDownIcon
        aria-hidden
        className={cn("size-3 shrink-0 transition-transform", !expanded && "-rotate-90")}
      />
    </Button>
  );

  return (
    <ThreadDetailsSection
      headingId="thread-details-tasks-heading"
      title={gt`Tasks`}
      showHeading={false}
    >
      <div
        className={cn(
          "flex min-w-0 items-center justify-between gap-2 px-2.5",
          collapsedAllDone ? "h-6" : "mb-1 min-h-8",
        )}
      >
        <h3 className="min-w-0 truncate text-2xs font-medium text-muted-foreground select-none">
          {gt`Tasks`}
        </h3>
        <div className="flex shrink-0 items-center gap-1">{toggleButton}</div>
      </div>
      {collapsedAllDone ? null : (
        <ul
          data-thread-details-task-list
          className="flex max-h-48 flex-col overflow-y-auto text-xs"
        >
          {(expanded ? plan.steps : current ? [current] : []).map((step) => (
            <li key={step.id} className="flex min-w-0 items-start gap-2 px-2.5 py-1">
              <span
                aria-hidden
                className={cn(
                  "flex h-4 shrink-0 items-center [&>svg]:size-3.5",
                  step.status === "completed"
                    ? "text-success"
                    : step.status === "running"
                      ? "text-primary"
                      : "text-muted-foreground/40",
                )}
              >
                {step.status === "completed" ? (
                  <CheckIcon />
                ) : step.status === "running" ? (
                  <CircleDotIcon />
                ) : (
                  <CircleIcon />
                )}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 wrap-anywhere",
                  step.status === "completed"
                    ? "text-muted-foreground/60"
                    : step.status === "running"
                      ? "text-foreground/90"
                      : "text-muted-foreground",
                )}
              >
                <span className="sr-only">{m(STATUS_LABEL[step.status])}: </span>
                {step.text}
              </span>
              {step.durationMs !== undefined ? (
                <span className="shrink-0 text-3xs/4 text-muted-foreground/50 tabular-nums">
                  {formatDuration(step.durationMs, m)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </ThreadDetailsSection>
  );
}
