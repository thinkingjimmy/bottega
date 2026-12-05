import type { OpenThread } from "./HostPressurePill";
// bottega: Move thread undo, connection fallback, and host pressure into the top push banner and native sheet.
import { WorkspaceTopNoticeOverlay } from "../apps/notifications/WorkspaceTopNoticeOverlay";

/** The workspace notice slot: undo while offered, else offline/error fallback or host pressure. */
export function ThreadUndoNotice(props: {
  readonly visible: boolean;
  readonly onOpenThread: OpenThread;
}) {
  return <WorkspaceTopNoticeOverlay visible={props.visible} onOpenThread={props.onOpenThread} />;
}
