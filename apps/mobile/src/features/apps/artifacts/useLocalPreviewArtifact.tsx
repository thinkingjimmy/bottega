/**
 * [INPUT]: Active environment, optional Open Artifact card ref, pane width, visibility, back state, tunnel failures, and optional in-pane tab and browser switchers.
 * [OUTPUT]: Preview controls, recovery action, and pending state for one automatic switch guarded against unmount, blur, and target changes.
 * [POS]: Connects LocalPreviewScreen to thread browser tab switching, narrow-pane chrome adaptation, and on-demand streamed Open Artifact tabs without crowding the inherited screen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { aiSharing } from "../privacy/aiSharing";
import { useAtomValue } from "@effect/atom-react";
import type { MenuAction } from "@react-native-menu/menu";
import { StackActions, useIsFocused, useNavigation, useRoute } from "@react-navigation/native";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { ThreadId, TurnItemId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react-native";
import { useEffectEvent, useLayoutEffect, useRef, useState, useTransition } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { BrowserBarControl } from "../workspace/BrowserBarButton";
import { resolveLocalPreviewBackPlacement } from "../workspace/browserBarChrome.logic";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { previewEnvironment, useThreadServerBrowserTabs } from "../../../state/preview";
import { useEnvironmentScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { browserTabTitle, browserTabUrl, loopbackUrlForDevice } from "../../browser/browserTabs";
import type { TunnelNavigation } from "../../browser/TunnelWebView";
import { SpaceMoveToFolderSheet } from "../space/SpaceMoveToFolderSheet";
import {
  closeSpaceArtifactPreviewTab,
  openSpaceArtifactStreamed,
  spaceArtifactsAtom,
} from "../space/spaceAdapter";
import { moveTargetFromSpaceItem } from "../space/spaceFolders.logic";
import { spaceArtifactItemKey } from "../space/spaceScreen.logic";
import type { SpaceMoveTarget } from "../space/spaceTypes";
import type { LocalPreviewSpaceArtifact } from "./artifactCollaboration.logic";
import {
  artifactPreviewSessionKey,
  artifactRefForBrowserTab,
  isLocalArtifactEntry,
  shouldAutoFallbackArtifactToStreamedBrowser,
  type LocalPreviewArtifactRef,
} from "./artifactOpenMode.logic";
import {
  buildArtifactWebViewBridgeScript,
  buildResolveHeldArtifactRequestScript,
  getOrCreateArtifactBridgeToken,
  parseArtifactWebViewBridgeMessage,
  resolveArtifactBridgeAllowedTarget,
  resolveArtifactWebViewBridgeConfig,
} from "./artifactWebViewBridge.logic";
import type { TunnelFailureCause } from "./previewTunnelBridge";
import { useArtifactCollaboration } from "./useArtifactCollaboration";

const UNUSED_THREAD_ID = ThreadId.make("_");

type LoadFailure = {
  readonly url: string;
  readonly cause?: TunnelFailureCause;
  readonly debug?: string;
};

export function useLocalPreviewFailure(initialUrl: string) {
  const [failure, setFailure] = useState<LoadFailure | null>(null);
  // WebKit may omit a URL before connecting. Once the user navigates, guessing can reopen an old document.
  const initial = useRef(true);
  return {
    failure,
    clear() {
      initial.current = false;
      setFailure(null);
    },
    onNavigationChange(next: TunnelNavigation) {
      if (next.url && (!next.loading || !isLocalArtifactEntry(initialUrl, next.url))) {
        initial.current = false;
      }
      if (next.loading) setFailure(null);
    },
    onLoadError(error: LoadFailure) {
      const url = error.url || (initial.current ? initialUrl : "");
      initial.current = false;
      setFailure({ ...error, url });
    },
  };
}

export function useLocalPreviewArtifact(props: {
  readonly environmentId: EnvironmentId;
  readonly url: string;
  readonly sessionKey?: string | undefined;
  readonly artifact: LocalPreviewArtifactRef | undefined;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
  readonly parked?: boolean | undefined;
  readonly inPane: boolean;
  readonly canGoBack: boolean;
  readonly onBack: () => void;
  readonly onEvaluateJavaScript?: (script: string) => void;
  readonly tunnelOff: boolean;
  readonly unsupported: boolean;
  readonly failure: LoadFailure | null;
  readonly onOpenBrowserTab?: (target: {
    readonly threadId: ThreadId;
    readonly tabId: string;
    readonly spaceArtifact?: LocalPreviewSpaceArtifact;
    readonly closeTabOnExit?: boolean;
  }) => void;
  readonly onSelectLocalPreview?: (target: {
    readonly url: string;
    readonly artifact: LocalPreviewArtifactRef;
    readonly sessionKey: string;
  }) => void;
}) {
  const gt = useGT();
  const resolveMessage = useMessages();
  const navigation = useNavigation();
  const route = useRoute();
  const focused = useIsFocused() && !props.parked;
  const [paneWidth, setPaneWidth] = useState<number | null>(null);
  const [moveTarget, setMoveTarget] = useState<SpaceMoveTarget | null>(null);
  const canOperateSpace = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const spaceArtifacts = useAtomValue(spaceArtifactsAtom);
  const liveSpaceArtifact = props.spaceArtifact
    ? (spaceArtifacts.find(
        (entry) =>
          entry.environmentId === props.environmentId &&
          entry.artifactId === props.spaceArtifact?.artifact.artifactId,
      ) ?? props.spaceArtifact.artifact)
    : null;
  // Space and chat can acquire the same live Shell, including its already injected editor.
  const allowedTarget = resolveArtifactBridgeAllowedTarget(props.url);
  const bridgeKey =
    allowedTarget && props.sessionKey?.startsWith("artifact:")
      ? spaceArtifactItemKey(props.environmentId, allowedTarget.shellPath.slice("/a/".length))
      : props.sessionKey;
  const [fallbackToken] = useState(() => getOrCreateArtifactBridgeToken(undefined));
  const bridgeToken = bridgeKey ? getOrCreateArtifactBridgeToken(bridgeKey) : fallbackToken;
  const open = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const panelThreadId = props.artifact ? ThreadId.make(props.artifact.panelThreadId) : null;
  const { tabs } = useThreadServerBrowserTabs({
    environmentId: props.environmentId,
    threadId: panelThreadId ?? UNUSED_THREAD_ID,
    enabled: panelThreadId !== null,
  });
  const inFlightGenerationRef = useRef<number | null>(null);
  const autoFallbackTargetRef = useRef<string | null>(null);
  const activeTargetRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const targetKey = props.artifact
    ? `${props.environmentId}:${props.artifact.panelThreadId}:${props.artifact.artifactThreadId}:${props.artifact.artifactItemId}`
    : props.spaceArtifact
      ? `space:${props.environmentId}:${props.spaceArtifact.artifact.artifactId}`
      : null;
  const unavailable = shouldAutoFallbackArtifactToStreamedBrowser(props);

  const openStreamedTab = (
    threadId: ThreadId,
    tabId: string,
    spaceOptions?: {
      readonly spaceArtifact: LocalPreviewSpaceArtifact;
      readonly closeTabOnExit: boolean;
    },
  ) => {
    if (props.onOpenBrowserTab) {
      props.onOpenBrowserTab({ threadId, tabId, ...spaceOptions });
    } else {
      navigation.dispatch({
        ...StackActions.replace("ThreadBrowserPreview", {
          environmentId: props.environmentId,
          threadId,
          tabId,
          ...(spaceOptions
            ? {
                spaceArtifact: spaceOptions.spaceArtifact,
                closeTabOnExit: spaceOptions.closeTabOnExit,
              }
            : {}),
        }),
        source: route.key,
      });
    }
  };

  const openInStreamedBrowser = async (silentOnFailure: boolean) => {
    const artifact = props.artifact;
    const spaceArtifact = props.spaceArtifact;
    if (
      (!artifact && !spaceArtifact) ||
      !targetKey ||
      inFlightGenerationRef.current !== null ||
      activeTargetRef.current !== targetKey
    ) {
      return;
    }
    const requestGeneration = generationRef.current;
    inFlightGenerationRef.current = requestGeneration;
    if (artifact) {
      const threadId = ThreadId.make(artifact.panelThreadId);
      const result = await open({
        environmentId: props.environmentId,
        input: {
          threadId,
          artifactThreadId: ThreadId.make(artifact.artifactThreadId),
          artifactItemId: TurnItemId.make(artifact.artifactItemId),
          runtime: "server",
        },
      }).catch(() => null);
      if (inFlightGenerationRef.current === requestGeneration) {
        inFlightGenerationRef.current = null;
      }
      if (activeTargetRef.current !== targetKey || generationRef.current !== requestGeneration) {
        return;
      }
      if (result?._tag === "Success") {
        openStreamedTab(threadId, result.value.tabId);
        return;
      }
    } else if (spaceArtifact) {
      const result = await openSpaceArtifactStreamed({
        environmentId: props.environmentId,
        artifactId: spaceArtifact.artifact.artifactId,
      }).catch(() => null);
      if (inFlightGenerationRef.current === requestGeneration) {
        inFlightGenerationRef.current = null;
      }
      if (activeTargetRef.current !== targetKey || generationRef.current !== requestGeneration) {
        if (result?.ok) {
          closeSpaceArtifactPreviewTab({
            environmentId: props.environmentId,
            threadId: result.value.threadId,
            tabId: result.value.tabId,
          });
        }
        return;
      }
      if (result?.ok) {
        openStreamedTab(result.value.threadId, result.value.tabId, {
          spaceArtifact,
          closeTabOnExit: true,
        });
        return;
      }
    }
    if (!silentOnFailure) {
      Dialog.alert(
        gt`Could not open the artifact`,
        gt`The artifact may have been deleted or you may no longer have access.`,
      );
    }
  };

  const [pending, startFallback] = useTransition();
  const openingStream = unavailable && pending;
  const triggerAutoFallback = useEffectEvent(() => {
    startFallback(() => openInStreamedBrowser(true));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- start recovery before paint and invalidate late responses as soon as the user navigates away
  useLayoutEffect(() => {
    activeTargetRef.current = focused ? targetKey : null;
    if (targetKey && focused && unavailable && autoFallbackTargetRef.current !== targetKey) {
      autoFallbackTargetRef.current = targetKey;
      triggerAutoFallback();
    }
    return () => {
      activeTargetRef.current = null;
      generationRef.current += 1;
      inFlightGenerationRef.current = null;
    };
  }, [focused, targetKey, unavailable]);

  const collaboration = useArtifactCollaboration({
    environmentId: props.environmentId,
    threadArtifact: props.artifact,
    artifactId: allowedTarget?.shellPath.slice("/a/".length),
    spaceArtifact: props.spaceArtifact,
    onResolveHeldRequest: (replayId, action, recipient) => {
      props.onEvaluateJavaScript?.(
        buildResolveHeldArtifactRequestScript(replayId, action, bridgeToken, recipient),
      );
    },
  });

  const webViewBridgeScript =
    allowedTarget !== undefined
      ? (buildArtifactWebViewBridgeScript(
          resolveArtifactWebViewBridgeConfig({
            requireApproval: aiSharing.deferUploads,
            origin: collaboration.origin,
            threadState: collaboration.threadState,
            shellOrigin: allowedTarget.origin,
            shellPath: allowedTarget.shellPath,
            bridgeToken,
          }),
        ) ?? undefined)
      : undefined;
  const bridgeAllowedOrigin =
    webViewBridgeScript !== undefined ? allowedTarget?.allowedUrl : undefined;

  const onPageMessage =
    collaboration.origin !== null
      ? (raw: string) => {
          const message = parseArtifactWebViewBridgeMessage(raw);
          if (!message) return;
          if (message.type === "send-to-agent") {
            collaboration.onSendToAgent(message.replayId);
            return;
          }
          if (message.type === "ask-agent") {
            collaboration.onAskAgent();
          }
        }
      : undefined;

  const { showInlineBack, foldBackIntoMenu } = resolveLocalPreviewBackPlacement({
    hasArtifact: props.artifact !== undefined || props.spaceArtifact !== undefined,
    inPane: props.inPane,
    paneWidth,
    canGoBack: props.canGoBack,
  });

  const label = gt`Open in streamed browser`;
  const moveOverlay = (
    <SpaceMoveToFolderSheet
      key={
        moveTarget
          ? moveTarget.kind === "folder"
            ? moveTarget.folder.key
            : moveTarget.itemKey
          : "local-preview-move-closed"
      }
      target={moveTarget}
      onClose={() => setMoveTarget(null)}
    />
  );

  const combinedOverlay = (
    <>
      {collaboration.overlay}
      {moveOverlay}
    </>
  );

  if (!props.artifact || panelThreadId === null) {
    const spaceMenu = liveSpaceArtifact ? (
      <Menu
        accessible
        accessibilityLabel={gt`Artifact preview options`}
        accessibilityRole="button"
        actions={[
          ...(canOperateSpace
            ? [{ id: "move-to-folder", title: gt`Move to folder…`, image: "folder" }]
            : []),
          { id: "open-in-streamed-browser", title: label, image: "globe" },
        ]}
        onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === "move-to-folder" && canOperateSpace) {
            setMoveTarget(moveTargetFromSpaceItem(liveSpaceArtifact));
            return;
          }
          if (nativeEvent.event === "open-in-streamed-browser") {
            void openInStreamedBrowser(false);
          }
        }}
      >
        <BrowserBarControl icon="ellipsis" accessibilityLabel={gt`Artifact preview options`} />
      </Menu>
    ) : null;

    return {
      openingStream,
      onLayout: undefined,
      showInlineBack,
      trailing:
        collaboration.askAgentButton && spaceMenu ? (
          <View className="flex-row items-center gap-1.5">
            {collaboration.askAgentButton}
            {spaceMenu}
          </View>
        ) : (
          (collaboration.askAgentButton ?? spaceMenu ?? undefined)
        ),
      overlay: combinedOverlay,
      injectedJavaScript: webViewBridgeScript,
      bridgeAllowedOrigin,
      onPageMessage,
      onSendToAgent: collaboration.onSendToAgent,
      fallbackAction: props.spaceArtifact
        ? {
            actionLabel: label,
            onAction: () => void openInStreamedBrowser(false),
          }
        : undefined,
    };
  }

  const currentArtifact = props.artifact;
  const selectTab = (tabId: string) => {
    const selected = tabs.find((entry) => entry.tabId === tabId);
    if (!selected) return;
    const nextArtifact = artifactRefForBrowserTab(panelThreadId, selected);
    const deviceUrl = !props.tunnelOff ? loopbackUrlForDevice(browserTabUrl(selected)) : null;
    if (nextArtifact && deviceUrl !== null) {
      const nextSessionKey = artifactPreviewSessionKey(props.environmentId, nextArtifact);
      if (props.onSelectLocalPreview) {
        props.onSelectLocalPreview({
          url: deviceUrl,
          artifact: nextArtifact,
          sessionKey: nextSessionKey,
        });
      } else {
        navigation.dispatch({
          ...StackActions.replace("ThreadLocalPreview", {
            environmentId: props.environmentId,
            url: deviceUrl,
            artifact: nextArtifact,
            sessionKey: nextSessionKey,
          }),
          source: route.key,
        });
      }
      return;
    }
    openStreamedTab(panelThreadId, selected.tabId);
  };

  const onLayout = props.inPane
    ? (event: LayoutChangeEvent) => {
        const nextWidth = Math.round(event.nativeEvent.layout.width);
        if (nextWidth !== paneWidth) setPaneWidth(nextWidth);
      }
    : undefined;
  const actions: MenuAction[] = [
    ...(foldBackIntoMenu && props.canGoBack
      ? [
          {
            id: "pane:back",
            title: gt({ context: "browser history" })`Back`,
            image: "chevron.left",
          },
        ]
      : []),
    ...(tabs.length > 1
      ? [
          {
            id: "tabs",
            title: gt({ context: "browser tabs menu" })`Tabs`,
            image: "square.on.square",
            subactions: tabs.map((entry) => ({
              id: `tab:${entry.tabId}`,
              title: browserTabTitle(entry, resolveMessage),
              subtitle: browserTabUrl(entry),
              state:
                entry.artifactItemId === currentArtifact.artifactItemId &&
                (entry.artifactThreadId ?? panelThreadId) === currentArtifact.artifactThreadId
                  ? ("on" as const)
                  : ("off" as const),
            })),
          },
        ]
      : []),
    ...(liveSpaceArtifact && canOperateSpace
      ? [{ id: "move-to-folder", title: gt`Move to folder…`, image: "folder" }]
      : []),
    { id: "open-in-streamed-browser", title: label, image: "globe" },
  ];
  const optionsMenu = (
    <Menu
      accessible
      accessibilityLabel={gt`Artifact preview options`}
      accessibilityRole="button"
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "pane:back") {
          props.onBack();
          return;
        }
        if (nativeEvent.event === "move-to-folder" && liveSpaceArtifact && canOperateSpace) {
          setMoveTarget(moveTargetFromSpaceItem(liveSpaceArtifact));
          return;
        }
        if (nativeEvent.event === "open-in-streamed-browser") {
          void openInStreamedBrowser(false);
          return;
        }
        if (nativeEvent.event.startsWith("tab:")) {
          selectTab(nativeEvent.event.slice("tab:".length));
        }
      }}
    >
      <BrowserBarControl icon="ellipsis" accessibilityLabel={gt`Artifact preview options`} />
    </Menu>
  );

  return {
    openingStream,
    onLayout,
    showInlineBack,
    trailing: collaboration.askAgentButton ? (
      <View className="flex-row items-center gap-1.5">
        {collaboration.askAgentButton}
        {optionsMenu}
      </View>
    ) : (
      optionsMenu
    ),
    overlay: combinedOverlay,
    injectedJavaScript: webViewBridgeScript,
    bridgeAllowedOrigin,
    onPageMessage,
    onSendToAgent: collaboration.onSendToAgent,
    fallbackAction: {
      actionLabel: label,
      onAction: () => void openInStreamedBrowser(false),
    },
  };
}
