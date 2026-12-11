/**
 * [INPUT]: A saved Base table or projected database call, the scoped thread, and its right panel.
 * [OUTPUT]: Base reply cards and tool actions open the shared Base tab at the related table, view, or record.
 * [POS]: Base table links in conversation replies, tool activity, and the App picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_APP_ID,
  type BaseTableRef,
  type OrchestrationV2TurnItem,
  type ProjectId,
  type RunId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";
import {
  baseRouteForTool,
  baseLinkRoute,
} from "@t3tools/client-runtime/work-log/tool-presentation";
import { useAtomValue } from "@effect/atom-react";
import { environmentThreadDetails } from "../../state/threads";
import { T, useGT } from "gt-react";
import { Table2Icon } from "lucide-react";
import { InlineButton } from "../../components/ui/button";
import { useRightPanelStore } from "../../rightPanelStore";
import { useQuietThreadShell, useThreadShell } from "../../state/entities";
import { PanelOpenButton } from "../panel/PanelOpenButton";
import { useSpaceWorkbenchCardTarget } from "../space/spaceWorkbenchContext";

const baseName = "Base";

function openBase(threadRef: ScopedThreadRef, projectId: ProjectId, route: string) {
  useRightPanelStore.getState().openApp(threadRef, {
    projectId,
    appId: BOTTEGA_BASE_APP_ID,
    name: baseName,
    route,
  });
}

function BaseCard({
  threadRef,
  projectId,
  route,
  title,
}: {
  threadRef: ScopedThreadRef;
  projectId: ProjectId;
  route: string;
  title?: string | undefined;
}) {
  const gt = useGT();
  const spaceWorkbench = useSpaceWorkbenchCardTarget();
  const resourceTitle = title ?? baseName;
  const label = gt`Open ${{ title: resourceTitle }}`;
  return (
    <PanelOpenButton
      title={title ?? label}
      icon={Table2Icon}
      label={label}
      onClick={() => {
        if (spaceWorkbench) {
          spaceWorkbench.openBase({ projectId, route, title: resourceTitle });
          return;
        }
        openBase(threadRef, projectId, route);
      }}
    />
  );
}

export function BaseTableCard({
  table,
  threadRef,
}: {
  table: BaseTableRef;
  threadRef: ScopedThreadRef;
}) {
  const route = baseLinkRoute({ table: table.name });
  return route ? (
    <BaseCard threadRef={threadRef} projectId={table.projectId} route={route} title={table.name} />
  ) : null;
}

export function BaseReplyCard({ threadRef, runId }: { threadRef: ScopedThreadRef; runId: RunId }) {
  const route = useAtomValue(environmentThreadDetails.baseRepliesAtom(threadRef), (replies) => {
    const reply = replies.get(runId);
    return reply?.createdTable ? undefined : reply?.route;
  });
  const thread = useQuietThreadShell(route === undefined ? null : threadRef);
  return route !== undefined && thread ? (
    <BaseCard
      threadRef={threadRef}
      projectId={thread.projectId}
      route={route}
      title={baseTableFromRoute(route)}
    />
  ) : null;
}

export function BaseToolAction({
  item,
  threadRef,
}: {
  item: OrchestrationV2TurnItem | undefined;
  threadRef: ScopedThreadRef | null;
}) {
  const route = baseRouteForTool(item);
  return threadRef && route !== undefined ? <OpenBase threadRef={threadRef} route={route} /> : null;
}

function OpenBase({ threadRef, route }: { threadRef: ScopedThreadRef; route: string }) {
  const thread = useThreadShell(threadRef);
  const spaceWorkbench = useSpaceWorkbenchCardTarget();
  if (!thread) return null;
  return (
    <InlineButton
      data-base-route={route}
      onClick={(event) => {
        event.stopPropagation();
        if (spaceWorkbench) {
          spaceWorkbench.openBase({
            projectId: thread.projectId,
            route,
            title: baseTableFromRoute(route) ?? baseName,
          });
          return;
        }
        openBase(threadRef, thread.projectId, route);
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <T>Open in Base</T>
    </InlineButton>
  );
}
