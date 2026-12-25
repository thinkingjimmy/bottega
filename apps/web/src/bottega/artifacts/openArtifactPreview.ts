/**
 * [INPUT]: A Design card's source thread, the panel host, and the connected desktop capabilities.
 * [OUTPUT]: A browser tab owned by the panel's thread, with the normal preview transport, plus useOpenArtifact and useOpenGroupArtifact for sibling group artifacts.
 * [POS]: Shared by cards, chat links, feedback messages, Multi-column group menus, and the panel launcher.
 * [PROTOCOL]: Update this header when making changes.
 */

import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { TurnItemId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ARTIFACT_REFERENCE_PREFIX, artifactReferenceItemId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { canOpenDesignOverTunnel } from "~/browser/previewRuntime";
import { toastManager } from "~/components/ui/toast";
import { applyPreviewServerSnapshot } from "~/previewStateStore";
import { rightPanelHostRef, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { previewEnvironment } from "~/state/preview";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  useSpaceWorkbenchCardTarget,
  type SpaceWorkbenchCardTarget,
} from "../space/spaceWorkbenchContext";

export function artifactPreviewRuntime(environmentId: EnvironmentId) {
  return canOpenDesignOverTunnel(environmentId) ? "desktop" : "server";
}

export async function openArtifactPreview(
  source: ScopedThreadRef,
  itemId: TurnItemId,
  host = rightPanelHostRef(source),
) {
  const crossEnvironment = host.environmentId !== source.environmentId;
  const previewOwner = crossEnvironment ? source : host;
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
      .openBrowser(host, result.value.tabId, crossEnvironment ? previewOwner : undefined);
  }
  return result;
}

export { artifactReferenceItemId as groupArtifactCardItemId };

export function useOpenArtifact(source: ScopedThreadRef | null) {
  const gt = useGT();
  const workbench = useSpaceWorkbenchCardTarget();
  return async (
    itemId: TurnItemId,
    artifact?: Parameters<SpaceWorkbenchCardTarget["openArtifact"]>[0],
  ) => {
    if (source === null) return;
    if (workbench && artifact) {
      // A pasted link without a card must pass the source workspace's access check first.
      if (itemId.startsWith(ARTIFACT_REFERENCE_PREFIX)) {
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
      }
      workbench.openArtifact({ ...artifact, sourceThreadRef: source, itemId });
      return;
    }
    const result = await openArtifactPreview(source, itemId);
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
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  return async (source: ScopedThreadRef, artifactId: string) => {
    if (host === null || source.environmentId !== host.environmentId) return;
    const itemId = artifactReferenceItemId(artifactId);
    const result = await openPreview({
      environmentId: source.environmentId,
      input: {
        threadId: host.threadId,
        artifactThreadId: source.threadId,
        artifactItemId: itemId,
        fromDesktop: true,
        runtime: artifactPreviewRuntime(source.environmentId),
      },
    });
    if (result._tag === "Success") {
      applyPreviewServerSnapshot(host, result.value);
      useRightPanelStore.getState().openBrowser(host, result.value.tabId);
      return;
    }
    toastManager.add({
      type: "error",
      title: gt`Could not open the artifact`,
      description: gt`The artifact may have been deleted or you may no longer have access.`,
    });
  };
}
