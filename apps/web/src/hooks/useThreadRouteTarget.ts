// bottega: Thread commands in a group follow the focused column.
import { useGroupFocusTarget } from "~/bottega/panel/groupWorkspaceFocus";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useParams } from "@tanstack/react-router";

import {
  resolveThreadRouteRef,
  resolveThreadRouteTarget,
  type ThreadRouteTarget,
} from "../threadRoutes";

function useThreadRouteIds() {
  const environmentId = useParams({ strict: false, select: (params) => params.environmentId });
  const threadId = useParams({ strict: false, select: (params) => params.threadId });
  // bottega: A group URL contains no thread ID.
  const groupId = useParams({ strict: false, select: (params) => params.groupId });
  const focused = useGroupFocusTarget(groupId);
  return focused ?? { environmentId, threadId };
}

export function useThreadRouteTarget(): ThreadRouteTarget | null {
  const { environmentId, threadId } = useThreadRouteIds();
  const draftId = useParams({ strict: false, select: (params) => params.draftId });
  return resolveThreadRouteTarget({ environmentId, threadId, draftId });
}

export function useThreadRouteRef(): ScopedThreadRef | null {
  return resolveThreadRouteRef(useThreadRouteIds());
}
