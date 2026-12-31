/**
 * [INPUT]: A Design card's source thread, a saved preview, the panel host, and the connected desktop capabilities.
 * [OUTPUT]: A browser tab owned by the panel's thread, with the normal preview transport, plus useOpenArtifact and useOpenGroupArtifact for sibling group artifacts.
 * [POS]: Shared by cards, chat links, feedback messages, Multi-column group menus, and the panel launcher.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { TurnItemId, EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { artifactReferenceItemId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import type { ClosedView } from "~/closedViewStore";
import { closedViewHost } from "../panel/closedViewHistory";
import { canOpenDesignOverTunnel } from "~/browser/previewRuntime";
import { toastManager } from "~/components/ui/toast";
import { applyPreviewServerSnapshot } from "~/previewStateStore";
import { rightPanelHostRef, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { previewEnvironment } from "~/state/preview";
import {
  useSpaceWorkbenchCardTarget,
  type SpaceWorkbenchCardTarget,
} from "../space/spaceWorkbenchContext";
import { warmRemotePreviewTunnel } from "../space/warmRemotePreviewTunnel";

export function artifactPreviewRuntime(environmentId: EnvironmentId) {
  return canOpenDesignOverTunnel(environmentId) ? "desktop" : "server";
}

export async function reopenArtifactPreview(
  view: Extract<ClosedView, { kind: "browser" }>,
  itemId: TurnItemId,
) {
  const { threadRef: owner, snapshot } = view;
  const source = snapshot.artifactThreadId
    ? scopeThreadRef(owner.environmentId, snapshot.artifactThreadId)
    : owner;
  const result = await openArtifactPreview(source, itemId, closedViewHost(view), owner);
  return result._tag === "Success";
}

export async function openArtifactPreview(
  source: ScopedThreadRef,
  itemId: TurnItemId,
  host = rightPanelHostRef(source),
  previewOwner = host.environmentId === source.environmentId ? host : source,
) {
  warmRemotePreviewTunnel(source.environmentId);
  const result = await runAtomCommand(
    appAtomRegistry,
    previewEnvironment.open,
    {
      environmentId: source.environmentId,
      input: {
        threadId: previewOwner.threadId,
        artifactThreadId: source.threadId,
        artifactItemId: itemId,
        fromDesktop: true,
        runtime: artifactPreviewRuntime(source.environmentId),
      },
    },
    { reportFailure: false },
  );
  if (result._tag === "Success") {
    applyPreviewServerSnapshot(previewOwner, result.value);
    useRightPanelStore
      .getState()
      .openBrowser(host, result.value.tabId, previewOwner === host ? undefined : previewOwner);
  }
  return result;
}

export { artifactReferenceItemId as groupArtifactCardItemId };

export function useOpenArtifact(thread: ScopedThreadRef | null, ownerId?: ThreadId) {
  const gt = useGT();
  const workbench = useSpaceWorkbenchCardTarget();
  return async (
    itemId: TurnItemId,
    artifact?: Parameters<SpaceWorkbenchCardTarget["openArtifact"]>[0],
  ) => {
    if (!thread) return;
    // A fork displays the original notice, which the host can only resolve in its owning thread.
    const inherited =
      ownerId && ownerId !== thread.threadId
        ? scopeThreadRef(thread.environmentId, ownerId)
        : undefined;
    const source = inherited ?? thread;
    if (workbench && artifact) {
      warmRemotePreviewTunnel(source.environmentId);
      // Space opens by ID, so check the source's current access before selecting a tab.
      const result = await runAtomCommand(
        appAtomRegistry,
        previewEnvironment.resolveArtifact,
        {
          environmentId: source.environmentId,
          input: { threadId: source.threadId, artifactItemId: itemId },
        },
        { reportFailure: false },
      );
      if (result._tag === "Failure") return reportFailure();
      workbench.openArtifact({ ...artifact, sourceThreadRef: source, itemId });
      return;
    }
    const result = await openArtifactPreview(source, itemId, rightPanelHostRef(thread), inherited);
    if (result._tag === "Failure") reportFailure();

    function reportFailure() {
      toastManager.add({
        type: "error",
        title: gt`Could not open the artifact`,
        description: gt`The artifact may have been deleted or you may no longer have access.`,
      });
    }
  };
}

export function useOpenGroupArtifact(host: ScopedThreadRef | null) {
  const gt = useGT();
  return async (source: ScopedThreadRef, artifactId: string) => {
    if (host === null || source.environmentId !== host.environmentId) return;
    const result = await openArtifactPreview(source, artifactReferenceItemId(artifactId), host);
    if (result._tag === "Success") return;
    toastManager.add({
      type: "error",
      title: gt`Could not open the artifact`,
      description: gt`The artifact may have been deleted or you may no longer have access.`,
    });
  };
}
