/**
 * [INPUT]: The thread's streamed browser tabs and preview controls.
 * [OUTPUT]: Browser content for a standalone route or an inspector pane.
 * [POS]: Shows and controls the server browser from the mobile client.
 * [PROTOCOL]: Update this header when making changes.
 */

import { SheetHeader } from "../../components/ui/SheetHeader";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import * as Dialog from "../../components/ui/Dialog";
import { useIsFocused, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { normalizePreviewUrl, previewPdfAssetUrl } from "@t3tools/shared/preview";
import * as Option from "effect/Option";
import { msg, useGT, useMessages } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

// bottega: Match BrowserBar button size and glass styling for PiP and tab switcher controls.
import { BrowserBarControl } from "../apps/workspace/BrowserBarButton";
import { Menu } from "../../components/ui/Menu";
import { useContentTopInset } from "../../components/ui/useBarInset";

import { useAppForeground } from "../../lib/appState";

import { useThreadServerBrowserTabs } from "../../state/preview";
import { usePreparedConnection } from "../../state/session";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
// bottega: Delegate narrow-pane browser layout, menu folding, and live tab tracking to Bottega's module.
import { useBrowserPaneMenu } from "../apps/workspace/inspector/browserPaneMenu";
// bottega: Dismiss the inline third column directly when closing a browser hosted in it.
import { useInlineInspectorClose } from "../apps/workspace/inspectorChrome";
// bottega: Route Open Artifact tab selections back to on-device LocalPreview.
import { useSelectBrowserPreviewTab } from "../apps/artifacts/useOpenThreadBrowserTab";
// bottega: Support Space Open Artifact streamed fallback collaboration and host tab cleanup.
import type { LocalPreviewSpaceArtifact } from "../apps/artifacts/artifactCollaboration.logic";
import { useStreamedSpaceArtifact } from "../apps/artifacts/useStreamedSpaceArtifact";
import { BrowserChrome } from "./BrowserBar";
import { BrowserTabMenu } from "./BrowserTabMenu";
import { browserTabTitle, browserTabUrl, latestBrowserTab } from "./browserTabs";
import {
  PreviewStreamWebView,
  type PreviewPictureInPictureState,
  type PreviewStreamRef,
} from "./PreviewStreamWebView";

const NO_PICTURE_IN_PICTURE: PreviewPictureInPictureState = { supported: false, active: false };

type BrowserPreviewRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly threadId: string;
  readonly tabId?: string;
  // bottega: Optional Space artifact collaboration context and host-session cleanup flag for streamed fallbacks.
  readonly spaceArtifact?: LocalPreviewSpaceArtifact;
  readonly closeTabOnExit?: boolean;
}>;

export function BrowserPreviewRouteScreen({ route }: BrowserPreviewRouteScreenProps) {
  const navigation = useNavigation();
  const onClose = () => navigation.goBack();
  const { environmentId, threadId } = route.params;
  if (!environmentId?.trim() || !threadId?.trim()) {
    return <BrowserUnavailableScreen onClose={onClose} />;
  }
  return (
    <BrowserPreviewScreen
      environmentId={EnvironmentId.make(environmentId)}
      threadId={ThreadId.make(threadId)}
      initialTabId={route.params.tabId ?? null}
      spaceArtifact={route.params.spaceArtifact}
      closeTabOnExit={route.params.closeTabOnExit}
      onClose={onClose}
    />
  );
}

function BrowserUnavailableScreen({ onClose }: { readonly onClose: () => void }) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const contentTopInset = useContentTopInset();
  return (
    <View
      className="flex-1 bg-sheet"
      style={{ paddingTop: contentTopInset, paddingBottom: insets.bottom }}
    >
      <SheetHeader
        title={gt({ context: "screen title" })`Browser`}
        onClose={onClose}
        accessibilityLabel={gt`Close browser`}
      />
    </View>
  );
}

export function BrowserPreviewScreen({
  environmentId,
  threadId,
  initialTabId,
  spaceArtifact,
  closeTabOnExit,
  onClose,
  onMaximize,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly initialTabId: string | null;
  // bottega: Optional Space artifact context and exit-cleanup flag for streamed fallback sessions.
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
  readonly closeTabOnExit?: boolean | undefined;
  readonly onClose: () => void;
  // bottega: Align pane chrome and offer fullscreen maximize when hosted in the wide third column.
  readonly onMaximize?: (tabId: string | null) => void;
}) {
  const gt = useGT();
  const resolveMessage = useMessages();
  const { themeVariables } = useAppearancePreferences();
  const prepared = usePreparedConnection(environmentId);
  const httpBaseUrl = Option.isSome(prepared) ? prepared.value.httpBaseUrl : null;
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const [selectedTabId, setSelectedTabId] = useState(initialTabId);
  const [pictureInPicture, setPictureInPicture] = useState(NO_PICTURE_IN_PICTURE);
  const [streaming, setStreaming] = useState(false);
  const [canControl, setCanControl] = useState(false);
  const inPane = onMaximize !== undefined;
  // bottega: Close the inline third column directly while preserving sheet and route close behavior.
  const baseHandleClose = useInlineInspectorClose(onClose);
  const streamRef = useRef<PreviewStreamRef>(null);
  const { tabs, loaded } = useThreadServerBrowserTabs({ environmentId, threadId, enabled: true });
  const tab = tabs.find((entry) => entry.tabId === selectedTabId) ?? latestBrowserTab(tabs);
  const pdfUri =
    tab?.navStatus._tag === "Success" ? previewPdfAssetUrl(tab.navStatus.url, httpBaseUrl) : null;
  const tabId = tab?.tabId ?? null;
  // bottega: The editor's menu uses the same reload command and control permission as the address bar.
  const ready = streaming && canControl;
  const command: PreviewStreamRef["command"] = (input) => streamRef.current?.command(input);
  // bottega: Bridge streamed Space Open Artifact collaboration events and close dedicated host sessions on exit.
  const streamedSpace = useStreamedSpaceArtifact({
    environmentId,
    threadId,
    artifactTabId: initialTabId,
    tab,
    onReload: ready ? () => command({ type: "reload" }) : undefined,
    spaceArtifact,
    closeTabOnExit,
    onClose: baseHandleClose,
  });
  const handleClose = streamedSpace.handleClose;
  if (tabId !== null && tabId !== selectedTabId) {
    setPictureInPicture(NO_PICTURE_IN_PICTURE);
    setSelectedTabId(tabId);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the focused route through the navigator once the thread has no browser tabs left
  useEffect(() => {
    if (focused && loaded && tabs.length === 0) onClose();
  }, [focused, loaded, tabs.length, onClose]);
  const onPictureInPicture = (state: PreviewPictureInPictureState, detail?: string) => {
    setPictureInPicture({ supported: state.supported, active: state.active });
    if (detail) Dialog.alert(resolveMessage(msg("Picture in picture is unavailable")), detail);
  };
  // bottega: Keep the dedicated Space tab in its stream when switching back from a web page.
  const selectTab = useSelectBrowserPreviewTab({
    environmentId,
    threadId,
    inPane,
    spaceArtifactTabId: spaceArtifact ? initialTabId : null,
    onSelectStreamedTab: (next) => {
      setPictureInPicture(NO_PICTURE_IN_PICTURE);
      setSelectedTabId(next);
    },
  });
  const live = (focused && foreground) || pictureInPicture.active;

  const canGoBack = ready && (tab?.canGoBack ?? false);
  const goBackHistory = () => command({ type: "history", delta: -1 });
  const showPictureInPicture =
    // Android WebView cannot play video in picture in picture.
    Platform.OS === "ios" &&
    pictureInPicture.supported &&
    (pictureInPicture.active || pdfUri === null);
  const paneMenu = useBrowserPaneMenu({
    enabled: inPane,
    environmentId,
    threadId,
    activeTabId: tabId,
    canGoBack,
    onBack: goBackHistory,
    tabs: tabs.map((entry) => ({
      id: entry.tabId,
      title: browserTabTitle(entry, resolveMessage),
      subtitle: browserTabUrl(entry),
      selected: entry.tabId === tabId,
    })),
    onSelectTab: selectTab,
    pictureInPicture: showPictureInPicture
      ? {
          active: pictureInPicture.active,
          onToggle: () => streamRef.current?.togglePictureInPicture(),
        }
      : undefined,
  });

  return (
    // The route spans the Duo's rail, so the screen insets its own sides.
    <SafeAreaView
      edges={inPane ? [] : ["left", "right"]}
      onLayout={paneMenu.onLayout}
      style={{ flex: 1, backgroundColor: themeVariables["--color-sheet-solid"] }}
    >
      <BrowserChrome
        key={tab ? `address:${tab.tabId}` : "address"}
        scrollsUnderBar={false}
        inPane={inPane}
        bar={{
          url: tab ? browserTabUrl(tab) : "",
          // bottega: Leave the center blank until the tab is known and while viewing an editor.
          artifact: !tab || streamedSpace.editor,
          editable: ready,
          canGoBack: paneMenu.showInlineBack,
          onClose: handleClose,
          onBack: goBackHistory,
          onReload: () => command({ type: "reload" }),
          onSubmit: (value) => {
            const url = normalizedOrNull(value);
            if (url === null)
              Dialog.alert(
                resolveMessage(msg("Could not open this address")),
                resolveMessage(msg("Enter an http or https URL.")),
              );
            else command({ type: "navigate", url });
          },
          onMaximize: onMaximize ? () => onMaximize(tabId) : undefined,
          // bottega: Keep PiP and Tabs outside the editor's shared action group.
          browserActions: (
            <>
              {!inPane && showPictureInPicture ? (
                <BrowserBarControl
                  icon={{
                    ios: pictureInPicture.active ? "pip.exit" : "pip.enter",
                    android: "visibility",
                  }}
                  accessibilityLabel={
                    pictureInPicture.active ? gt`Exit picture in picture` : gt`Picture in picture`
                  }
                  onPress={() => streamRef.current?.togglePictureInPicture()}
                />
              ) : null}
              {!inPane && tabs.length > 1 ? (
                <Menu
                  accessible
                  accessibilityLabel={gt({ context: "browser tabs menu" })`Tabs`}
                  accessibilityRole="button"
                  actions={tabs.map((entry) => ({
                    id: entry.tabId,
                    title: browserTabTitle(entry, resolveMessage),
                    subtitle: browserTabUrl(entry),
                    state: entry.tabId === tabId ? "on" : "off",
                  }))}
                  onPressAction={({ nativeEvent }) => selectTab(nativeEvent.event)}
                >
                  <BrowserBarControl
                    icon="square.on.square"
                    accessibilityLabel={gt({ context: "browser tabs menu" })`Tabs`}
                  />
                </Menu>
              ) : null}
            </>
          ),
          // bottega: Keep Ask agent next to More even when the browser has several tabs.
          trailing: (
            <>
              {streamedSpace.askAgentButton}
              {tab ? (
                <BrowserTabMenu
                  environmentId={environmentId}
                  tab={tab}
                  streaming={streaming}
                  onPaste={ready ? () => streamRef.current?.paste() : undefined}
                  onReleaseControl={ready ? () => command({ type: "releaseControl" }) : undefined}
                  // bottega: Surface Move to folder… alongside narrow inspector actions for streamed Space artifacts.
                  extraActions={[...streamedSpace.extraActions, ...(paneMenu.extraActions ?? [])]}
                  onExtraAction={(id) =>
                    streamedSpace.onExtraAction(id) || (paneMenu.onExtraAction?.(id) ?? false)
                  }
                />
              ) : null}
            </>
          ),
        }}
      >
        {({ onScrollDirection }) =>
          tab ? (
            live ? (
              <PreviewStreamWebView
                key={`stream:${tab.tabId}`}
                environmentId={environmentId}
                threadId={threadId}
                tabId={tab.tabId}
                pdfUri={pdfUri}
                ref={streamRef}
                interactive
                background={themeVariables["--color-sheet-solid"]}
                onPictureInPicture={onPictureInPicture}
                onStreamingChange={setStreaming}
                onScrollDirection={onScrollDirection}
                onControl={(control) => setCanControl(control?.controller === "you")}
              />
            ) : (
              <View className="flex-1" />
            )
          ) : (
            <View className="flex-1 items-center justify-center">
              {focused && foreground ? (
                <AppActivityIndicator color={themeVariables["--color-icon"]} />
              ) : null}
            </View>
          )
        }
      </BrowserChrome>
      {/* bottega: Render settled/archived thread-choice sheet for streamed Space Open Artifact fallbacks. */}
      {streamedSpace.overlay}
    </SafeAreaView>
  );
}

function normalizedOrNull(value: string): string | null {
  try {
    return normalizePreviewUrl(value);
  } catch {
    return null;
  }
}
