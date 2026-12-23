/**
 * [INPUT]: Structured or MCP text-block publication results and their environment.
 * [OUTPUT]: The tool card action restoring that snapshot.
 * [POS]: Lets the user restore from the conversation that published a change.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AppToolPublished, BOTTEGA_APP_TOOLS } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useContext, useState } from "react";
import { InlineButton } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useTurnItemDetail } from "~/state/queries";
import { restoreApp, runAppCommand } from "../appRpc";

const decodePublication = Schema.decodeUnknownOption(AppToolPublished);
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));

function publication(value: unknown, depth = 0): typeof AppToolPublished.Type | undefined {
  if (depth > 4) return;
  const decoded = Option.getOrUndefined(decodePublication(value));
  if (decoded) return decoded;
  if (typeof value === "string")
    return publication(Option.getOrUndefined(decodeJson(value)), depth + 1);
  if (!value || typeof value !== "object") return;
  if ("structuredContent" in value) return publication(value.structuredContent, depth + 1);
  if ("text" in value) return publication(value.text, depth + 1);
  const blocks = Array.isArray(value) ? value : "content" in value ? value.content : undefined;
  if (Array.isArray(blocks)) {
    for (const block of blocks) {
      const result = publication(block, depth + 1);
      if (result) return result;
    }
  }
}

export function AppPublishAction({
  projectedItem,
  threadRef,
}: {
  projectedItem: OrchestrationV2ProjectedTurnItem | undefined;
  threadRef: ScopedThreadRef | null;
}) {
  const item = projectedItem?.item;
  if (
    !threadRef ||
    !projectedItem ||
    item?.type !== "dynamic_tool" ||
    item.status !== "completed" ||
    resolveT3McpToolId(item.toolName) !== BOTTEGA_APP_TOOLS.publish
  )
    return null;
  return <PublishedVersion projectedItem={projectedItem} threadRef={threadRef} />;
}

function PublishedVersion({
  projectedItem,
  threadRef,
}: {
  projectedItem: OrchestrationV2ProjectedTurnItem;
  threadRef: ScopedThreadRef;
}) {
  const item = projectedItem.item;
  const detail = useTurnItemDetail(
    item.type === "dynamic_tool" && item.outputOmitted
      ? {
          environmentId: threadRef.environmentId,
          threadId: projectedItem.sourceThreadId,
          itemId: projectedItem.sourceItemId,
          revision: turnItemDetailRevision(item),
        }
      : null,
  ).data?.item;
  const fullItem = detail ?? item;
  if (fullItem.type !== "dynamic_tool") return null;
  const result = publication(fullItem.output);
  return result && result.previousSnapshotId !== null ? (
    <RestorePublication
      threadRef={threadRef}
      result={result}
      snapshotId={result.previousSnapshotId}
    />
  ) : null;
}

function RestorePublication({
  threadRef,
  result,
  snapshotId,
}: {
  threadRef: ScopedThreadRef;
  result: typeof AppToolPublished.Type;
  snapshotId: string;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const { environmentId } = threadRef;
  const canRestore = useAtomValue(restoreApp.permissionAtom(environmentId));
  const [busy, setBusy] = useState(false);

  async function restore() {
    if (
      !canRestore ||
      busy ||
      !window.confirm(gt`Restore this version? It will replace the app's current draft.`)
    )
      return;
    setBusy(true);
    try {
      await runAppCommand(registry, restoreApp, {
        environmentId,
        input: { projectId: result.projectId, appId: result.appId, snapshotId },
      });
      toastManager.add({ type: "success", title: gt`App version restored.` });
    } catch {
      toastManager.add({ type: "error", title: gt`Could not restore the app version.` });
    }
    setBusy(false);
  }

  return (
    <InlineButton
      disabled={!canRestore || busy}
      onClick={(event) => {
        event.stopPropagation();
        void restore();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <T>Restore previous version</T>
    </InlineButton>
  );
}
