/**
 * [INPUT]: The thread's latest task list plan and card density mode.
 * [OUTPUT]: Bottega's Tasks section with a unified full-row 32px collapsible header and persisted toggle across all densities.
 * [POS]: Extracted Bottega presentation for ThreadDetailsTasks in the thread details panel.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import { CheckIcon, CircleDotIcon, CircleIcon, ListChecksIcon } from "~/bottega/icons";

import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { cn } from "~/lib/utils";
import type { TaskListPlan } from "~/session-logic";
import { textDirection } from "~/textDirection";
import { ThreadDetailsCollapsibleHeader } from "./ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "./threadDetailsCollapseStore";

const STATUS_LABEL = {
  pending: msg({ context: "task step that has not started" })`Pending`,
  running: msg("Running"),
  completed: msg("Completed"),
} satisfies Record<OrchestrationV2PlanStep["status"], string | Msg>;

/** Bottega's task list: full-row 32px collapsible header using the persisted toggle at every density. */
export function ThreadDetailsTasksSection({
  plan,
  compact,
}: {
  readonly plan: TaskListPlan;
  readonly compact: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const [expanded, toggleExpanded] = useThreadDetailsSectionExpanded("tasks", false);

  const done = plan.steps.filter((step) => step.status === "completed").length;
  const current =
    plan.steps.find((step) => step.status === "running") ??
    plan.steps.find((step) => step.status === "pending");
  const collapsedAllDone = !expanded && !current;
  const showStepList = expanded || (!compact && current !== undefined);
  const compactSummaryLabel = compact && !expanded ? (current?.text ?? gt`All done`) : null;

  const count = (
    <span
      className={cn(
        "text-2xs font-medium tabular-nums",
        done === plan.steps.length ? "text-success-foreground" : "text-muted-foreground",
      )}
    >
      {done}/{plan.steps.length}
    </span>
  );

  return (
    <ThreadDetailsSection
      headingId="thread-details-tasks-heading"
      title={gt`Tasks`}
      showHeading={false}
      {...(compact ? { "data-thread-details-compact-rows": true } : {})}
    >
      <ThreadDetailsCollapsibleHeader
        headingId="thread-details-tasks-heading"
        accessibleTitle={gt`Tasks`}
        bodyId="thread-details-tasks-list"
        icon={<ListChecksIcon aria-hidden />}
        title={gt`Tasks`}
        summary={
          <>
            {compactSummaryLabel ? (
              <span
                className="max-w-28 truncate text-left text-2xs font-normal text-muted-foreground"
                dir={textDirection(compactSummaryLabel)}
              >
                {compactSummaryLabel}
              </span>
            ) : collapsedAllDone ? (
              <span className="text-2xs font-normal text-muted-foreground">{gt`All done`}</span>
            ) : null}
            {count}
          </>
        }
        expanded={expanded}
        onToggle={toggleExpanded}
        ariaLabel={
          expanded
            ? gt`Collapse tasks, ${{ done }} of ${{ total: plan.steps.length }} completed`
            : gt`Expand tasks, ${{ done }} of ${{ total: plan.steps.length }} completed`
        }
      />
      {showStepList ? (
        <ul
          id="thread-details-tasks-list"
          data-thread-details-task-list
          className="relative flex max-h-48 flex-col overflow-y-auto pt-0.5 text-xs"
        >
          {(expanded ? plan.steps : current ? [current] : []).map((step) => (
            <li key={step.id} className="flex min-w-0 items-start gap-2.5 px-2.5 py-1">
              <span
                aria-hidden
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center [&>svg]:size-3.5",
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
      ) : null}
    </ThreadDetailsSection>
  );
}
