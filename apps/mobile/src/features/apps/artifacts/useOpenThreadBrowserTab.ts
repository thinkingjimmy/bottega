/**
 * [INPUT]: Active environment and thread identity, server config, session scopes, open server tabs, and the dedicated Space tab ID.
 * [OUTPUT]: Unified click handler that opens Open Artifact server tabs on this device when preview tunneling is available, and falls back to the streamed browser otherwise.
 * [POS]: Shared across composer `x tab open`, floating preview player, and third-column / compact inspector Browser entries on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StackActions, useNavigation } from "@react-navigation/native";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import { Keyboard } from "react-native";

import { appAtomRegistry } from "../../../state/atom-registry";
import { useEnvironmentServerConfig } from "../../../state/entities";
import { serverBrowserTabsAtom } from "../../../state/preview";
import { useEnvironmentScope, usePreparedConnection } from "../../../state/session";
import { useOpenLocalPreview } from "../../browser/useOpenLocalPreview";
import { useOpenThreadInspector } from "../../threads/thread-inspector-navigation";
import {
  artifactPreviewSessionKey,
  resolveArtifactOpenStrategy,
  resolveThreadBrowserTabOpenTarget,
} from "./artifactOpenMode.logic";
import { prewarmPreviewTunnel } from "./previewTunnelBridge";

export function useOpenThreadBrowserTab(input: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
}) {
  const navigation = useNavigation();
  const openInspector = useOpenThreadInspector();
  const openLocalPreview = useOpenLocalPreview();
  const serverConfig = useEnvironmentServerConfig(input.environmentId);
  const hasTerminalOperateScope = useEnvironmentScope(
    input.environmentId,
    AuthTerminalOperateScope,
  );
  const prepared = usePreparedConnection(input.environmentId);

  return (tabId?: string, options?: { readonly supportsInspectorColumn?: boolean }) => {
    if (input.environmentId === null || input.threadId === null) return;
    Keyboard.dismiss();
    const source = {
      environmentId: input.environmentId,
      threadId: input.threadId,
    };
    const tabs = appAtomRegistry.get(serverBrowserTabsAtom(scopedThreadKey(source))).tabs;
    const strategy = resolveArtifactOpenStrategy({
      serverConfig,
      hasTerminalOperateScope,
      hasTicketedAuth: Option.isNone(prepared) || prepared.value.httpAuthorization !== null,
    });
    const target = resolveThreadBrowserTabOpenTarget({
      panelThreadId: input.threadId,
      tabs,
      ...(tabId === undefined ? {} : { tabId }),
      strategy,
    });

    if (target.kind === "localPreview") {
      prewarmPreviewTunnel(input.environmentId);
      const sessionKey = artifactPreviewSessionKey(input.environmentId, target.artifact);
      if (options?.supportsInspectorColumn === false) {
        navigation.navigate("ThreadLocalPreview", {
          environmentId: input.environmentId,
          url: target.url,
          artifact: target.artifact,
          sessionKey,
        });
        return;
      }
      openLocalPreview(source, target.url, target.artifact, sessionKey);
      return;
    }

    if (
      options?.supportsInspectorColumn !== false &&
      openInspector(source, {
        type: "browser",
        ...source,
        ...(target.tabId === undefined ? {} : { tabId: target.tabId }),
      })
    ) {
      return;
    }
    navigation.navigate("ThreadBrowserPreview", {
      ...source,
      ...(target.tabId === undefined ? {} : { tabId: target.tabId }),
    });
  };
}

/**
 * Reuse the tab resolver when switching between the Space preview, thread cards, and web pages.
 */
export function useSelectBrowserPreviewTab(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly inPane: boolean;
  readonly spaceArtifactTabId: string | null;
  readonly onSelectStreamedTab: (tabId: string) => void;
}) {
  const navigation = useNavigation();
  const openLocalPreview = useOpenLocalPreview();
  const serverConfig = useEnvironmentServerConfig(input.environmentId);
  const hasTerminalOperateScope = useEnvironmentScope(
    input.environmentId,
    AuthTerminalOperateScope,
  );
  const prepared = usePreparedConnection(input.environmentId);

  return (nextTabId: string) => {
    const source = { environmentId: input.environmentId, threadId: input.threadId };
    const tabs = appAtomRegistry.get(serverBrowserTabsAtom(scopedThreadKey(source))).tabs;
    const strategy = resolveArtifactOpenStrategy({
      serverConfig,
      hasTerminalOperateScope,
      hasTicketedAuth: Option.isNone(prepared) || prepared.value.httpAuthorization !== null,
    });
    const target = resolveThreadBrowserTabOpenTarget({
      panelThreadId: input.threadId,
      tabs,
      tabId: nextTabId,
      spaceArtifactTabId: input.spaceArtifactTabId,
      strategy,
    });

    if (target.kind === "localPreview") {
      prewarmPreviewTunnel(input.environmentId);
      const sessionKey = artifactPreviewSessionKey(input.environmentId, target.artifact);
      if (input.inPane) {
        openLocalPreview(source, target.url, target.artifact, sessionKey);
        return;
      }
      navigation.dispatch(
        StackActions.replace("ThreadLocalPreview", {
          environmentId: input.environmentId,
          url: target.url,
          artifact: target.artifact,
          sessionKey,
        }),
      );
      return;
    }

    input.onSelectStreamedTab(nextTabId);
  };
}
