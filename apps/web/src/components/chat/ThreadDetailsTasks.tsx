// bottega: Keep the header mounted across densities and persist expanded state via Bottega's section.
import { ThreadDetailsTasksSection } from "~/bottega/composer/ThreadDetailsTasksSection";
import { type TaskListPlan } from "../../session-logic";

/** The agent's latest task list; collapsed, or in a short card, it keeps only the current step. */
export function ThreadDetailsTasks({
  plan,
  compact,
}: {
  readonly plan: TaskListPlan;
  readonly compact: boolean;
}) {
  // bottega: Delegate full and compact task presentation to Bottega's unified collapsible section.
  return <ThreadDetailsTasksSection plan={plan} compact={compact} />;
}
