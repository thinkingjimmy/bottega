// bottega: Delegate home environment filtering to the unified grouped environment section inside ThreadFilterSheet.
import {
  ThreadFilterEnvironmentSection,
  type ThreadFilterEnvironmentSectionProps,
} from "../apps/workspace/ThreadFilterEnvironmentSection";

export function ThreadEnvironmentFilters(props: ThreadFilterEnvironmentSectionProps) {
  return <ThreadFilterEnvironmentSection {...props} />;
}
