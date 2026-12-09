/**
 * [INPUT]: Environment tunnel settings, session permissions, prepared auth, inspector context, and preview/navigation callbacks.
 * [OUTPUT]: Pure strategy resolution, tunnel-fallback predicates, and execution for opening Open Artifact message links on this device or via streamed preview.
 * [POS]: Shared open-on-device flow for mobile timeline artifact cards and inline feedback links.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import {
  allowsPreviewTunnel,
  type EnvironmentId,
  type PreviewOpenInput,
  type PreviewResolveArtifactInput,
  type PreviewResolveArtifactResult,
  type PreviewSessionSnapshot,
  type ServerConfig,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts";
import { browserTabUrl, loopbackUrlForDevice } from "../../browser/browserTabs";

export type ArtifactOpenStrategy = "device-resolve" | "device-via-open" | "streamed-browser";

export interface LocalPreviewArtifactRef {
  readonly panelThreadId: string;
  readonly artifactThreadId: string;
  readonly artifactItemId: string;
}

export function resolveArtifactOpenStrategy(input: {
  readonly serverConfig: Pick<ServerConfig, "settings" | "managedPolicy" | "environment"> | null;
  readonly hasTerminalOperateScope: boolean;
  readonly hasTicketedAuth: boolean;
}): ArtifactOpenStrategy {
  const previewTunnelOff = input.serverConfig !== null && !allowsPreviewTunnel(input.serverConfig);
  if (previewTunnelOff || !input.hasTerminalOperateScope || !input.hasTicketedAuth) {
    return "streamed-browser";
  }
  return input.serverConfig?.environment.capabilities.previewArtifactResolve === true
    ? "device-resolve"
    : "device-via-open";
}

/** Tunnel failure states where an artifact preview should try switching automatically to the streamed browser. */
export function shouldAutoFallbackArtifactToStreamedBrowser(input: {
  readonly tunnelOff: boolean;
  readonly unsupported: boolean;
  readonly outdated: boolean;
  readonly disconnected: boolean;
}): boolean {
  return input.tunnelOff || input.unsupported || input.outdated || input.disconnected;
}

export async function openArtifactOnMobile(input: {
  readonly environmentId: EnvironmentId;
  readonly panelThreadId: ThreadId;
  readonly source: { readonly threadId: ThreadId; readonly itemId: TurnItemId };
  readonly inInspector: boolean;
  readonly strategy: ArtifactOpenStrategy;
  readonly resolveArtifact: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: PreviewResolveArtifactInput;
  }) => Promise<AtomCommandResult<PreviewResolveArtifactResult, unknown>>;
  readonly openPreview: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: PreviewOpenInput;
  }) => Promise<AtomCommandResult<PreviewSessionSnapshot, unknown>>;
  readonly openLocalPreview: (
    source: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId },
    url: string,
    artifact: LocalPreviewArtifactRef,
  ) => void;
  readonly openLocalPreviewFullScreen: (params: {
    readonly environmentId: EnvironmentId;
    readonly url: string;
    readonly artifact: LocalPreviewArtifactRef;
  }) => void;
  readonly openBrowserPreview: (params: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly tabId: string;
  }) => void;
  readonly onBeforeNavigate?: () => void;
}): Promise<boolean> {
  const artifact: LocalPreviewArtifactRef = {
    panelThreadId: input.panelThreadId,
    artifactThreadId: input.source.threadId,
    artifactItemId: input.source.itemId,
  };

  const openOnDevice = (rawUrl: string) => {
    const deviceUrl = loopbackUrlForDevice(rawUrl);
    if (deviceUrl === null) return false;
    input.onBeforeNavigate?.();
    if (input.inInspector) {
      input.openLocalPreviewFullScreen({
        environmentId: input.environmentId,
        url: deviceUrl,
        artifact,
      });
    } else {
      input.openLocalPreview(
        { environmentId: input.environmentId, threadId: input.source.threadId },
        deviceUrl,
        artifact,
      );
    }
    return true;
  };

  if (input.strategy === "device-resolve") {
    const result = await input.resolveArtifact({
      environmentId: input.environmentId,
      input: {
        threadId: input.panelThreadId,
        artifactThreadId: input.source.threadId,
        artifactItemId: input.source.itemId,
      },
    });
    return result._tag === "Success" && openOnDevice(result.value.url);
  }

  const result = await input.openPreview({
    environmentId: input.environmentId,
    input: {
      threadId: input.panelThreadId,
      artifactThreadId: input.source.threadId,
      artifactItemId: input.source.itemId,
      runtime: "server",
    },
  });
  if (result._tag !== "Success") return false;
  if (input.strategy === "device-via-open" && openOnDevice(browserTabUrl(result.value))) {
    return true;
  }
  input.onBeforeNavigate?.();
  input.openBrowserPreview({
    environmentId: input.environmentId,
    threadId: input.panelThreadId,
    tabId: result.value.tabId,
  });
  return true;
}
