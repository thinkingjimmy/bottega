/**
 * [INPUT]: Environment tunnel settings, session permissions, prepared auth, inspector context, open server browser tabs, and preview/navigation callbacks.
 * [OUTPUT]: Preview and tab selection, editor identification, cached card verification, failed URL matching, and device or streamed opening.
 * [POS]: Shared open-on-device flow for mobile timeline artifact cards, feedback links, composer tab pills, floating browser previews, and inspector launchers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  PreviewResolveArtifactInput,
  PreviewResolveArtifactResult,
} from "@t3tools/contracts/bottega";
import { allowsPreviewTunnel } from "@t3tools/contracts/managedPolicy";
import type { PreviewOpenInput, PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import type { ServerConfig } from "@t3tools/contracts/server";
import { browserTabUrl, latestBrowserTab, loopbackUrlForDevice } from "../../browser/browserTabs";
import { resolveArtifactBridgeAllowedTarget } from "./artifactWebViewBridge.logic";
import type { TunnelFailureCause } from "./previewTunnelBridge";

export type ArtifactOpenStrategy = "device-resolve" | "device-via-open" | "streamed-browser";

export interface LocalPreviewArtifactRef {
  /** The original document can differ from the live URL after a layout change. */
  readonly entryUrl?: string;
  readonly panelThreadId: string;
  readonly artifactThreadId: string;
  readonly artifactItemId: string;
}

export type ThreadBrowserTabOpenTarget =
  | {
      readonly kind: "localPreview";
      readonly url: string;
      readonly artifact: LocalPreviewArtifactRef;
    }
  | {
      readonly kind: "streamedBrowser";
      readonly tabId?: string;
    };

export function artifactRefForBrowserTab(
  panelThreadId: ThreadId,
  tab: PreviewSessionSnapshot,
): LocalPreviewArtifactRef | undefined {
  if (!tab.artifactItemId) return undefined;
  return {
    panelThreadId,
    artifactThreadId: tab.artifactThreadId ?? panelThreadId,
    artifactItemId: tab.artifactItemId,
  };
}

/**
 * Stable WebView session key for an Open Artifact preview so re-opening the same artifact,
 * maximizing from the third column, returning from full screen, or collapsing columns reparents
 * the live WebView instead of reloading.
 */
export function artifactPreviewSessionKey(
  environmentId: string,
  artifact: LocalPreviewArtifactRef,
): string {
  return `artifact:${environmentId}:${artifact.artifactThreadId}:${artifact.artifactItemId}`;
}

/**
 * Thread cards prefer a local preview. A dedicated Space tab stays in the stream that owns
 * its collaboration controls when reselected.
 */
export function resolveThreadBrowserTabOpenTarget(input: {
  readonly panelThreadId: ThreadId;
  readonly tabs: ReadonlyArray<PreviewSessionSnapshot>;
  readonly tabId?: string;
  readonly spaceArtifactTabId?: string | null;
  readonly strategy: ArtifactOpenStrategy;
}): ThreadBrowserTabOpenTarget {
  const tab =
    (input.tabId !== undefined
      ? input.tabs.find((entry) => entry.tabId === input.tabId)
      : undefined) ?? latestBrowserTab(input.tabs);
  if (tab && tab.tabId !== input.spaceArtifactTabId && input.strategy !== "streamed-browser") {
    const artifact = artifactRefForBrowserTab(input.panelThreadId, tab);
    if (artifact) {
      const deviceUrl = loopbackUrlForDevice(browserTabUrl(tab));
      if (deviceUrl !== null) {
        return { kind: "localPreview", url: deviceUrl, artifact };
      }
    }
  }
  const targetTabId = input.tabId ?? tab?.tabId;
  return {
    kind: "streamedBrowser",
    ...(targetTabId === undefined ? {} : { tabId: targetTabId }),
  };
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

/** A preview can navigate away without losing its original artifact metadata. */
export function isArtifactPreviewPage(url: string, hasArtifact: boolean): boolean {
  return (
    hasArtifact &&
    (!url || resolveArtifactBridgeAllowedTarget(loopbackUrlForDevice(url)) !== undefined)
  );
}

/** WebKit reports the stand-in host as localhost, including for a 127.0.0.1 entry URL. */
export function isLocalArtifactEntry(initial: string, failed: string): boolean {
  const entry = loopbackUrlForDevice(initial);
  const target = loopbackUrlForDevice(failed);
  if (!entry || !target) return false;
  const left = new URL(entry);
  const right = new URL(target);
  return (
    left.protocol === right.protocol &&
    left.port === right.port &&
    left.pathname === right.pathname &&
    left.search === right.search
  );
}

/** A failed link followed inside the document must not reopen the original artifact. */
export function shouldAutoFallbackArtifactToStreamedBrowser(input: {
  readonly tunnelOff: boolean;
  readonly unsupported: boolean;
  readonly url: string;
  readonly artifact?: LocalPreviewArtifactRef | undefined;
  readonly failure: { readonly url: string; readonly cause?: TunnelFailureCause } | null;
}): boolean {
  const entry = input.artifact?.entryUrl ?? input.url;
  if (input.tunnelOff || input.unsupported) return isLocalArtifactEntry(entry, input.url);
  const { failure } = input;
  return failure !== null && failure.cause !== "port" && isLocalArtifactEntry(entry, failure.url);
}

// A card may point at another document later. Only a successful host resolution can
// establish the association, and only a mounted editor can be shown speculatively.
export function createRecentCards(
  sessionFor: (env: EnvironmentId, url: string) => string | undefined,
  present: (sessionKey: string, from: LocalPreviewArtifactRef) => false | (() => boolean),
) {
  const verified = new Map<string, { url: string; sessionKey: string }>();
  return {
    verify(key: string, env: EnvironmentId, url: string) {
      verified.delete(key);
      const sessionKey = sessionFor(env, url);
      if (!sessionKey) return;
      if (verified.size >= 2) verified.delete(verified.keys().next().value!);
      verified.set(key, { url, sessionKey });
    },
    present(key: string, env: EnvironmentId, from: LocalPreviewArtifactRef) {
      const entry = verified.get(key);
      if (!entry || sessionFor(env, entry.url) !== entry.sessionKey) return;
      const dismiss = present(entry.sessionKey, from);
      if (!dismiss) return;
      return {
        url: entry.url,
        invalidate() {
          if (verified.get(key) === entry) verified.delete(key);
          return dismiss();
        },
      };
    },
  };
}

export async function openArtifactOnMobile(input: {
  readonly environmentId: EnvironmentId;
  readonly panelThreadId: ThreadId;
  readonly source: { readonly threadId: ThreadId; readonly itemId: TurnItemId };
  readonly inInspector: boolean;
  readonly strategy: ArtifactOpenStrategy;
  readonly recentCards?: ReturnType<typeof createRecentCards>;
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

  const openOnDevice = (rawUrl: string, alreadyPresented = false) => {
    const deviceUrl = loopbackUrlForDevice(rawUrl);
    if (deviceUrl === null) return false;
    if (!alreadyPresented) input.onBeforeNavigate?.();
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
    const resolving = input.resolveArtifact({
      environmentId: input.environmentId,
      input: {
        threadId: input.panelThreadId,
        artifactThreadId: input.source.threadId,
        artifactItemId: input.source.itemId,
      },
    });
    const key = artifactPreviewSessionKey(input.environmentId, artifact);
    const recent =
      !input.inInspector && input.recentCards?.present(key, input.environmentId, artifact);
    const openResolved = (result: Awaited<typeof resolving>) => {
      if (recent) {
        if (result._tag === "Success" && result.value.url === recent.url) return true;
        // A newer selection or an explicit close takes priority over a late response.
        if (!recent.invalidate()) return false;
      }
      if (result._tag !== "Success" || !openOnDevice(result.value.url, !!recent)) return false;
      input.recentCards?.verify(key, input.environmentId, result.value.url);
      return true;
    };
    if (!recent) return openResolved(await resolving);
    input.onBeforeNavigate?.();
    void resolving.then(openResolved, recent.invalidate);
    return true;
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
