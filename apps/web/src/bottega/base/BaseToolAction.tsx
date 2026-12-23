/**
 * [INPUT]: A saved Base table or turn reply route, the scoped thread, and its right panel.
 * [OUTPUT]: Base table and reply cards open the shared Base tab at the related table or view.
 * [POS]: Base table links in conversation notices and replies.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId, RunId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type BaseTableRef } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";
import { baseLinkRoute } from "@t3tools/client-runtime/work-log/tool-presentation";
import { useAtomValue } from "@effect/atom-react";
import { environmentThreadDetails } from "../../state/threads";
import { useGT } from "gt-react";
import { Table2Icon } from "lucide-react";
import { useRightPanelStore } from "../../rightPanelStore";
import { useQuietThreadShell } from "../../state/entities";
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
