/**
 * [INPUT]: A Design card's source thread, the panel host, and the connected desktop capabilities.
 * [OUTPUT]: A browser tab owned by the panel's thread, with the normal preview transport, and useOpenArtifact, which reports a failure.
 * [POS]: Shared by cards, feedback messages, and the panel launcher.
 * [PROTOCOL]: Update this header when making changes.
 */

import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ScopedThreadRef, TurnItemId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { canOpenDesignOverTunnel } from "~/browser/previewRuntime";
import { toastManager } from "~/components/ui/toast";
import { applyPreviewServerSnapshot } from "~/previewStateStore";
import { rightPanelHostRef, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { previewEnvironment } from "~/state/preview";

export function artifactPreviewRuntime(environmentId: EnvironmentId) {
  return canOpenDesignOverTunnel(environmentId) ? "desktop" : "server";
}

export async function openArtifactPreview(
  source: ScopedThreadRef,
  itemId: TurnItemId,
  host = rightPanelHostRef(source),
) {
  const result = await runAtomCommand(
    appAtomRegistry,
    previewEnvironment.open,
    {
      environmentId: source.environmentId,
      input: {
        threadId: host.threadId,
        artifactThreadId: source.threadId,
        artifactItemId: itemId,
        runtime: artifactPreviewRuntime(source.environmentId),
      },
    },
    { reportFailure: false },
  );
  if (result._tag === "Success") {
    applyPreviewServerSnapshot(host, result.value);
    useRightPanelStore.getState().openBrowser(host, result.value.tabId);
  }
  return result;
}

export function useOpenArtifact(source: ScopedThreadRef | null) {
  const gt = useGT();
  return async (itemId: TurnItemId) => {
    if (source === null) return;
    const result = await openArtifactPreview(source, itemId);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt("Could not open the artifact"),
        description: gt("The artifact may have been deleted or you may no longer have access."),
      });
    }
  };
}
