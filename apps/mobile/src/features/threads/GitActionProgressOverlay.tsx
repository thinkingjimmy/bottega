import type { GitActionProgress } from "../../state/use-vcs-action-state";
// bottega: Render Git progress and copy confirmation using the unified top push banner.
import { GitActionTopBanner } from "../apps/notifications/GitActionTopBanner";

export function GitActionProgressOverlay(props: {
  readonly progress: GitActionProgress;
  readonly onDismiss: () => void;
  readonly onOpenPullRequest?: (url: string) => Promise<boolean>;
  // bottega: Render keyboard-shortcut copy success as a compact centered pill.
  readonly compactSuccess?: boolean;
}) {
  return <GitActionTopBanner {...props} />;
}
