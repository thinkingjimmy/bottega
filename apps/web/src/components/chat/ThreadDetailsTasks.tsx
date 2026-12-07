import { useGT } from "gt-react";
import { useState } from "react";

// bottega: Keep the header mounted across states and collapse the all-done state into one row.
import { ThreadDetailsTasksSection } from "~/bottega/composer/ThreadDetailsTasksSection";
import { cn } from "../../lib/utils";
import { type TaskListPlan } from "../../session-logic";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

/** The agent's latest task list; collapsed, or in a short card, it keeps only the current step. */
export function ThreadDetailsTasks({
  plan,
  compact,
}: {
  readonly plan: TaskListPlan;
  readonly compact: boolean;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const done = plan.steps.filter((step) => step.status === "completed").length;
  const current =
    plan.steps.find((step) => step.status === "running") ??
    plan.steps.find((step) => step.status === "pending");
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

  if (compact) {
    return (
      <ThreadDetailsSection
        headingId="thread-details-tasks-heading"
        title={gt`Tasks`}
        showHeading={false}
        data-thread-details-compact-rows
      >
        <div className="flex h-6 min-w-0 items-center gap-2 px-2.5 text-xs">
          <span className="shrink-0 text-muted-foreground">{gt`Tasks`}</span>
          <span className="min-w-0 flex-1 truncate text-foreground/80">
            {current?.text ?? gt`All done`}
          </span>
          {count}
        </div>
      </ThreadDetailsSection>
    );
  }

  // bottega: Delegate full-density task presentation to Bottega's module.
  return (
    <ThreadDetailsTasksSection
      plan={plan}
      done={done}
      current={current}
      count={count}
      expanded={expanded}
      onToggleExpanded={() => setExpanded((value) => !value)}
    />
  );
}
