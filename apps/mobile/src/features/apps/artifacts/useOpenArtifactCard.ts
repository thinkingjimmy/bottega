/**
 * [INPUT]: The conversation owning an artifact reference and the host's preview permissions.
 * [OUTPUT]: One open action for cards, feedback and inline chat links on mobile.
 * [POS]: Resolves the current editor through the host and reuses the correct inspector or full-screen session.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthPreviewOperateScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { useGT } from "gt-react-native";
import { use, useRef } from "react";
import { Keyboard } from "react-native";
import * as Dialog from "../../../components/ui/Dialog";
import { readThreadShell, useEnvironmentServerConfig } from "../../../state/entities";
import { previewEnvironment } from "../../../state/preview";
import {
  useEnvironmentScope,
  useEnvironmentScopeDenied,
  usePreparedConnection,
} from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useOpenLocalPreview } from "../../browser/useOpenLocalPreview";
import { InspectorSheetContext } from "../../layout/workspace-inspector-sheet";
import { ThreadInspectorNavigationContext } from "../../threads/thread-inspector-navigation";
import {
  artifactPreviewSessionKey,
  openArtifactOnMobile,
  resolveArtifactOpenStrategy,
} from "./artifactOpenMode.logic";
// bottega: Open previously verified cards immediately.
import { presentResolvedCard, recentCards } from "./recentArtifactSessions";
import { prewarmPreviewTunnel } from "./previewTunnelBridge";

export function useOpenArtifactCard(scope: ScopedThreadRef | null) {
  const gt = useGT();
  const navigation = useNavigation();
  const openLocalPreview = useOpenLocalPreview();
  const inInspector = use(ThreadInspectorNavigationContext) !== null;
  const closeInspectorSheet = use(InspectorSheetContext);
  const open = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const resolveArtifact = useAtomCommand(previewEnvironment.resolveArtifact, {
    reportFailure: false,
  });
  const environmentId = scope?.environmentId ?? null;
  const serverConfig = useEnvironmentServerConfig(environmentId);
  const prepared = usePreparedConnection(environmentId);
  const canOpen = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const hasTerminalOperateScope = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const accessDenied = useEnvironmentScopeDenied(environmentId, AuthPreviewOperateScope);
  const opening = useRef(false);

  const openSource = async (itemId: TurnItemId, ownerId?: ThreadId) => {
    if (opening.current) return;
    if (!scope || !canOpen || Option.isNone(prepared)) {
      Dialog.alert(
        gt`Could not open the artifact`,
        accessDenied
          ? gt`You need preview access to open this artifact.`
          : gt`The source environment is not connected.`,
      );
      return;
    }
    opening.current = true;
    const source = ownerId ? scopeThreadRef(scope.environmentId, ownerId) : scope;
    const sourceThread = readThreadShell(source);
    const threadId =
      (sourceThread?.lineage.sideChat ? sourceThread.lineage.parentThreadId : null) ??
      source.threadId;
    const strategy = resolveArtifactOpenStrategy({
      serverConfig,
      hasTerminalOperateScope,
      hasTicketedAuth: prepared.value.httpAuthorization !== null,
    });
    if (strategy !== "streamed-browser") {
      prewarmPreviewTunnel(scope.environmentId);
    }
    const presentRoute = (present: () => void) =>
      closeInspectorSheet ? closeInspectorSheet(present) : present();
    const opened = await openArtifactOnMobile({
      environmentId: scope.environmentId,
      panelThreadId: threadId,
      source: { threadId: source.threadId, itemId },
      inInspector,
      strategy,
      // bottega: Resolve the host in parallel with a live local page.
      recentCards,
      resolveArtifact,
      openPreview: open,
      openLocalPreview,
      // bottega: Reuse the retained editor after dismissing the inspector sheet.
      openLocalPreviewFullScreen: (params) =>
        presentRoute(() => {
          const sessionKey = artifactPreviewSessionKey(params.environmentId, params.artifact);
          if (presentResolvedCard(params.environmentId, params.artifact, params.url)) return;
          navigation.navigate("ThreadLocalPreview", { ...params, sessionKey });
        }),
      openBrowserPreview: (params) =>
        presentRoute(() => navigation.navigate("ThreadBrowserPreview", params)),
      onBeforeNavigate: () => Keyboard.dismiss(),
    }).catch(() => false);
    opening.current = false;
    if (!opened) {
      Dialog.alert(
        gt`Could not open the artifact`,
        gt`The artifact may have been deleted or you may no longer have access.`,
      );
    }
  };

  return { canOpen, accessDenied, openSource };
}
