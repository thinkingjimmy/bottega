import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { normalizePreviewUrl } from "@t3tools/shared/preview";
import { useMessages, msg, useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

// bottega: Show progress while the streamed preview opens.
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";

import { useEnvironmentPreviewTunnelOff } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
// bottega: Keep the active local URL in sync for third-column collapse handoff.
import { useReportInspectorSelection } from "../apps/workspace/inspector/inspectorLiveSelection";
// bottega: Dismiss the inline third column directly when closing a browser hosted in it.
import { useInlineInspectorClose } from "../apps/workspace/inspectorChrome";
// bottega: Offer streamed-browser switch, tab switching, pooled session disposal, Ask agent collaboration, and automatic fallback when LocalPreview opens an Open Artifact.
import type { LocalPreviewSpaceArtifact } from "../apps/artifacts/artifactCollaboration.logic";
import type { LocalPreviewArtifactRef } from "../apps/artifacts/artifactOpenMode.logic";
import { disposePreviewTunnelSession } from "../apps/artifacts/previewTunnelBridge";
// bottega: Share recovery state between the page and its streaming controls.
import {
  useLocalPreviewArtifact,
  useLocalPreviewFailure,
} from "../apps/artifacts/useLocalPreviewArtifact";
import { BrowserChrome } from "./BrowserBar";
import { localPreviewUrlForDevice } from "./browserTabs";
import { TunnelWebView, type TunnelNavigation, type TunnelWebViewRef } from "./TunnelWebView";

type LocalPreviewRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly url: string;
  // bottega: Present when opened from an Open Artifact message button or unified tab entry.
  readonly artifact?: LocalPreviewArtifactRef;
  // bottega: Present when opened from Space, pinned sidebar, or Home Dock for Ask agent collaboration.
  readonly spaceArtifact?: LocalPreviewSpaceArtifact;
  // bottega: Shared native WebView session key for zero-reload maximize and collapse handoff.
  readonly sessionKey?: string;
}>;

export function LocalPreviewRouteScreen({ route }: LocalPreviewRouteScreenProps) {
  const navigation = useNavigation();
  return (
    <LocalPreviewScreen
      environmentId={EnvironmentId.make(route.params.environmentId)}
      url={route.params.url}
      artifact={route.params.artifact}
      spaceArtifact={route.params.spaceArtifact}
      sessionKey={route.params.sessionKey}
      onClose={() => navigation.goBack()}
    />
  );
}

/**
 * Another environment's localhost page rendered by this device's own webview, full screen or, with
 * `onMaximize`, in the inspector pane.
 */
export function LocalPreviewScreen(props: {
  readonly environmentId: EnvironmentId;
  readonly url: string;
  readonly onClose: () => void;
  // bottega: A standalone App provides its own panel controls.
  readonly embedded?: boolean;
  readonly onMaximize?: (url: string) => void;
  // bottega: Open Artifact card ref, Space collaboration context, reparenting sessionKey, and in-pane tab/browser switchers.
  readonly artifact?: LocalPreviewArtifactRef;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact;
  readonly sessionKey?: string;
  // bottega: A parked full-screen preview keeps its chrome while the pool holds its editor.
  readonly parked?: boolean;
  readonly onPresented?: () => void;
  readonly onSelectLocalPreview?: (target: {
    readonly url: string;
    readonly artifact: LocalPreviewArtifactRef;
    readonly sessionKey: string;
  }) => void;
  readonly onOpenBrowserTab?: (target: {
    readonly threadId: ThreadId;
    readonly tabId: string;
    // bottega: The retained screen can hand a Space tab back to the root stack.
    readonly spaceArtifact?: LocalPreviewSpaceArtifact;
    readonly closeTabOnExit?: boolean;
  }) => void;
}) {
  const m = useMessages();
  const { environmentId, onMaximize } = props;
  // bottega: Avoid double insets under the App toolbar.
  const inPane = props.embedded || onMaximize !== undefined;
  // bottega: Keep recent artifacts when closing the pane, but release ordinary previews.
  const closePane = useInlineInspectorClose(props.onClose);
  const handleClose = () => {
    if (onMaximize && !props.sessionKey?.startsWith("artifact:"))
      disposePreviewTunnelSession(props.sessionKey);
    closePane();
  };
  const gt = useGT();
  const initialUrl = forDevice(props.url);
  const environmentLabel =
    useEnvironments().presentationById.get(environmentId)?.entry.target.label ??
    gt({ context: "stands in for an environment name in a sentence" })`the environment`;
  const { themeVariables } = useAppearancePreferences();
  // bottega: Read consumed safe-area insets so framed panels do not double-inset the bottom.
  const insets = useSafeAreaInsets();
  const tunnelOff = useEnvironmentPreviewTunnelOff(environmentId);
  const webView = useRef<TunnelWebViewRef>(null);
  const [requested, setRequested] = useState(initialUrl);
  const [page, setPage] = useState<TunnelNavigation | null>(null);
  // bottega: Keep the failed address and cause together across WebKit navigation events.
  const recovery = useLocalPreviewFailure(initialUrl);
  const { failure } = recovery;
  const failed = failure !== null;
  const disconnected = failure?.cause === "environment";
  const outdated = failure?.cause === "outdated";
  const debug = failure?.debug;
  const [unsupported, setUnsupported] = useState<string | null>(null);
  // After a failed load the webview reports no URL, so the address stays on the one asked for.
  // bottega: Prefer the actual failed link, including when the previous page remains visible.
  const current = failure?.url || page?.url || requested;
  // bottega: Report the current local URL so collapsing the third column hands off the active page.
  useReportInspectorSelection(
    onMaximize
      ? { kind: "localPreview", environmentId, initialUrl: props.url, value: current || null }
      : null,
  );

  const open = (value: string) => {
    const normalized = normalizedOrNull(value);
    const next = normalized === null ? null : forDevice(normalized);
    if (next === null) {
      Dialog.alert(m(msg("Could not open this address")), m(msg("Enter an http or https URL.")));
      return;
    }
    // bottega: Clear the previous navigation's cause.
    recovery.clear();
    setRequested(next);
    void webView.current?.loadUrl(next);
  };
  const retry = () => {
    // bottega: A retry starts a fresh attempt.
    recovery.clear();
    void webView.current?.reload();
  };
  // bottega: Returning to a page also supersedes the failed load.
  const back = () => {
    recovery.clear();
    void webView.current?.goBack();
  };
  const canGoBack = page?.canGoBack ?? false;
  const pageColor = failed || tunnelOff || unsupported !== null ? null : page?.pageColor || null;
  // bottega: Provide streamed-browser switch, tab switching, Ask agent collaboration, narrow-pane Back folding, and fallback for Open Artifact previews.
  const artifactControls = useLocalPreviewArtifact({
    environmentId,
    url: initialUrl,
    // bottega: Keep reload in the editor menu until a link needs the normal browser controls.
    currentUrl: current,
    onReload: retry,
    sessionKey: props.sessionKey,
    artifact: props.artifact,
    spaceArtifact: props.spaceArtifact,
    // bottega: Suppress recovery actions while parked.
    parked: props.parked,
    // bottega: Embedded App tabs share the pane navigation controls.
    inPane,
    canGoBack,
    onBack: back,
    onEvaluateJavaScript: (script) => void webView.current?.evaluateJavaScript?.(script),
    tunnelOff,
    unsupported: unsupported !== null,
    // bottega: Match every failure to the original document before streaming.
    failure,
    onOpenBrowserTab: props.onOpenBrowserTab,
    onSelectLocalPreview: props.onSelectLocalPreview,
  });

  return (
    // Full screen spans the Duo's rail, so it insets its own sides; the pane is inset already.
    // bottega: Size the webview to the visible viewport and measure narrow panes for Back-button folding.
    <SafeAreaView
      // bottega: The App already respects the safe area.
      edges={inPane ? [] : ["left", "right"]}
      onLayout={artifactControls.onLayout}
      style={{
        flex: 1,
        paddingBottom: insets.bottom,
        backgroundColor: pageColor ?? themeVariables["--color-sheet-solid"],
      }}
    >
      <BrowserChrome
        scrollsUnderBar={false}
        // bottega: The embedded browser inherits its toolbar inset.
        inPane={inPane}
        holdExpanded={failed || tunnelOff || unsupported !== null}
        bar={{
          url: current,
          // bottega: Hide the address only while showing the Open Artifact editor.
          artifact: artifactControls.editor,
          editable: true,
          // bottega: Fold Back into the artifact options menu when the third column is narrow.
          canGoBack: artifactControls.showInlineBack,
          onClose: handleClose,
          onBack: back,
          onReload: retry,
          onSubmit: open,
          onMaximize: onMaximize ? () => onMaximize(current) : undefined,
          trailing: artifactControls.trailing,
          pageColor,
        }}
      >
        {({ topInset, onScrollDirection }) => (
          <>
            {/* bottega: Park the live editor without destroying the full-screen preview. */}
            <TunnelWebView
              // bottega: A tab switch gets a new host, even for another artifact on the same computer.
              key={props.parked === undefined ? (props.sessionKey ?? environmentId) : environmentId}
              {...(props.parked !== undefined ? { parked: props.parked } : {})}
              ref={webView}
              className="flex-1"
              environmentId={environmentId}
              url={initialUrl}
              sessionKey={props.sessionKey}
              // bottega: Hide duplicate canvas Ask UI and bridge Send to agent / Ask agent actions to native collaboration flows.
              injectedJavaScript={artifactControls.injectedJavaScript}
              bridgeAllowedOrigin={artifactControls.bridgeAllowedOrigin}
              onPageMessage={artifactControls.onPageMessage}
              topInset={topInset}
              onNavigationChange={(next) => {
                // bottega: Never reuse a failure across navigations.
                recovery.onNavigationChange(next);
                // bottega: Let the retained preview record a visit only when the editor is visible.
                if (!next.loading) props.onPresented?.();
                setPage(next);
              }}
              onScrollDirection={onScrollDirection}
              // bottega: Classify only the failed navigation, independent of access granted to other sockets.
              onLoadError={(error) => {
                if (error.unsupported) return setUnsupported(error.description);
                // A link to another port fails with that port's address, not the one typed earlier.
                if (error.url) setRequested(error.url);
                recovery.onLoadError(error);
              }}
            />
            {/* bottega: Show recovery actions only if automatic streaming also fails. */}
            {artifactControls.openingStream ? (
              <View
                className="absolute inset-0 items-center justify-center"
                style={{ backgroundColor: themeVariables["--color-sheet-solid"] }}
              >
                <AppActivityIndicator colorClassName="accent-icon" />
              </View>
            ) : tunnelOff ? (
              <View
                className="absolute inset-0 items-center justify-center"
                style={{ backgroundColor: themeVariables["--color-sheet-solid"] }}
              >
                <View className="w-full max-w-md">
                  <EmptyState
                    variant="plain"
                    title={gt`${{ environment: environmentLabel }} doesn't share its localhost`}
                    detail={gt`The preview tunnel is off there, so its local servers only open in the streamed browser.`}
                    {...artifactControls.fallbackAction}
                  />
                </View>
              </View>
            ) : unsupported !== null ? (
              <View
                className="absolute inset-0 items-center justify-center"
                style={{ backgroundColor: themeVariables["--color-sheet-solid"] }}
              >
                <View className="w-full max-w-md">
                  <EmptyState
                    variant="plain"
                    title={gt`This device can't open localhost pages`}
                    detail={gt`${{ reason: unsupported }} You can still use the streamed browser for this tab.`}
                    {...artifactControls.fallbackAction}
                  />
                </View>
              </View>
            ) : failed ? (
              // Opaque, so the webview's own error page never shows through the sheet color.
              <View
                className="absolute inset-0 items-center justify-center"
                style={{ backgroundColor: themeVariables["--color-sheet-solid"] }}
              >
                <View className="w-full max-w-md">
                  <EmptyState
                    variant="plain"
                    title={
                      outdated
                        ? gt`Update Bottega on ${{ environment: environmentLabel }}`
                        : disconnected
                          ? gt`Not connected to ${{ environment: environmentLabel }}`
                          : gt`Can't reach ${{ host: hostOf(current) }}`
                    }
                    // bottega: A port refusal also covers ports that the host blocks by policy.
                    detail={
                      outdated
                        ? gt`${{ environment: environmentLabel }} runs a version of Bottega that can't open its localhost pages on this device. Update it there, then try again.`
                        : disconnected
                          ? gt`Pages on ${{ environment: environmentLabel }}’s localhost load through its connection. Try again once it reconnects.`
                          : gt`The page could not be loaded.`
                    }
                    actionLabel={
                      outdated && artifactControls.fallbackAction
                        ? artifactControls.fallbackAction.actionLabel
                        : gt`Try again`
                    }
                    onAction={
                      outdated && artifactControls.fallbackAction
                        ? artifactControls.fallbackAction.onAction
                        : retry
                    }
                  />
                  {debug ? (
                    <AppText
                      selectable
                      className="px-6 text-center font-mono text-xs text-foreground-muted"
                    >
                      {debug}
                    </AppText>
                  ) : null}
                </View>
              </View>
            ) : null}
          </>
        )}
      </BrowserChrome>
      {/* bottega: Render Space/Dock Ask agent collaboration sheet overlay when active. */}
      {!props.parked && artifactControls.overlay}
    </SafeAreaView>
  );
}

function hostOf(value: string): string {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}

// A route URL that is not a web address opens the preview empty, ready for one to be typed.
function forDevice(url: string): string {
  return localPreviewUrlForDevice(url) ?? "";
}

function normalizedOrNull(value: string): string | null {
  try {
    return normalizePreviewUrl(value);
  } catch {
    return null;
  }
}
