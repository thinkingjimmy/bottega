/**
 * [INPUT]: Active environment, optional Open Artifact card ref, tunnel failure state, and optional in-pane browser switcher.
 * [OUTPUT]: Streamed-browser menu control, EmptyState recovery action, and one-shot automatic fallback guarded against unmount, blur, and target changes.
 * [POS]: Connects LocalPreviewScreen to on-demand streamed Open Artifact tabs without crowding the inherited screen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StackActions, useIsFocused, useNavigation, useRoute } from "@react-navigation/native";
import { ThreadId, TurnItemId, type EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { MenuAction } from "@react-native-menu/menu";
import { BrowserBarControl } from "../workspace/BrowserBarButton";
import { resolveLocalPreviewBackPlacement } from "../workspace/browserBarChrome.logic";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { previewEnvironment } from "../../../state/preview";
import { useAtomCommand } from "../../../state/use-atom-command";
import {
  shouldAutoFallbackArtifactToStreamedBrowser,
  type LocalPreviewArtifactRef,
} from "./artifactOpenMode.logic";

export function useLocalPreviewArtifact(props: {
  readonly environmentId: EnvironmentId;
  readonly artifact: LocalPreviewArtifactRef | undefined;
  readonly inPane: boolean;
  readonly canGoBack: boolean;
  readonly onBack: () => void;
  readonly tunnelOff: boolean;
  readonly unsupported: boolean;
  readonly outdated: boolean;
  readonly disconnected: boolean;
  readonly onOpenBrowserTab?: (target: {
    readonly threadId: ThreadId;
    readonly tabId: string;
  }) => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const route = useRoute();
  const focused = useIsFocused();
  const [paneWidth, setPaneWidth] = useState<number | null>(null);
  const open = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const inFlightGenerationRef = useRef<number | null>(null);
  const autoFallbackTargetRef = useRef<string | null>(null);
  const activeTargetRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const targetKey = props.artifact
    ? `${props.environmentId}:${props.artifact.panelThreadId}:${props.artifact.artifactThreadId}:${props.artifact.artifactItemId}`
    : null;
  const unavailable = shouldAutoFallbackArtifactToStreamedBrowser({
    tunnelOff: props.tunnelOff,
    unsupported: props.unsupported,
    outdated: props.outdated,
    disconnected: props.disconnected,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronously tracks mount, focus, and target identity on commit so late preview.open responses cannot race passive cleanup
  useLayoutEffect(() => {
    activeTargetRef.current = focused ? targetKey : null;
    generationRef.current += 1;
    inFlightGenerationRef.current = null;
    return () => {
      activeTargetRef.current = null;
      generationRef.current += 1;
      inFlightGenerationRef.current = null;
    };
  }, [focused, targetKey]);

  const openInStreamedBrowser = async (silentOnFailure: boolean) => {
    const artifact = props.artifact;
    if (
      !artifact ||
      !targetKey ||
      inFlightGenerationRef.current !== null ||
      activeTargetRef.current !== targetKey
    ) {
      return;
    }
    const requestGeneration = generationRef.current;
    inFlightGenerationRef.current = requestGeneration;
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
      if (props.onOpenBrowserTab) {
        props.onOpenBrowserTab({ threadId, tabId: result.value.tabId });
      } else {
        navigation.dispatch({
          ...StackActions.replace("ThreadBrowserPreview", {
            environmentId: props.environmentId,
            threadId,
            tabId: result.value.tabId,
          }),
          source: route.key,
        });
      }
      return;
    }
    if (!silentOnFailure) {
      Dialog.alert(
        gt`Could not open the artifact`,
        gt`The artifact may have been deleted or you may no longer have access.`,
      );
    }
  };

  const triggerAutoFallback = useEffectEvent(() => {
    void openInStreamedBrowser(true);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- automatically falls back to the streamed browser once a local artifact preview reports an unavailable or refused tunnel
  useEffect(() => {
    if (!targetKey || !focused || !unavailable || autoFallbackTargetRef.current === targetKey) {
      return;
    }
    autoFallbackTargetRef.current = targetKey;
    triggerAutoFallback();
  }, [focused, targetKey, unavailable]);

  const { showInlineBack, foldBackIntoMenu } = resolveLocalPreviewBackPlacement({
    hasArtifact: props.artifact !== undefined,
    inPane: props.inPane,
    paneWidth,
    canGoBack: props.canGoBack,
  });

  if (!props.artifact) {
    return {
      onLayout: undefined,
      showInlineBack,
      trailing: undefined,
      fallbackAction: undefined,
    };
  }

  const onLayout = props.inPane
    ? (event: LayoutChangeEvent) => {
        const nextWidth = Math.round(event.nativeEvent.layout.width);
        if (nextWidth !== paneWidth) setPaneWidth(nextWidth);
      }
    : undefined;
  const label = gt`Open in streamed browser`;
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
    { id: "open-in-streamed-browser", title: label, image: "globe" },
  ];
  return {
    onLayout,
    showInlineBack,
    trailing: (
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
          if (nativeEvent.event === "open-in-streamed-browser") {
            void openInStreamedBrowser(false);
          }
        }}
      >
        <BrowserBarControl icon="ellipsis" accessibilityLabel={gt`Artifact preview options`} />
      </Menu>
    ),
    fallbackAction: {
      actionLabel: label,
      onAction: () => void openInStreamedBrowser(false),
    },
  };
}
