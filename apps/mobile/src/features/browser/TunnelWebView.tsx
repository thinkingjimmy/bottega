import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { requireNativeView } from "expo";
// bottega: Display a prefetched cover while the editor loads.
import { Image } from "expo-image";
import { useEffect, useRef, type Ref } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type NativeSyntheticEvent,
  type ViewProps,
} from "react-native";

// bottega: Cache ticketed tunnel access in native, pre-warm mux sockets, and reparent live WebViews by sessionKey.
import {
  prewarmPreviewTunnel,
  resolvePreviewTunnelAccessRequest,
} from "../apps/artifacts/previewTunnelBridge";
// bottega: Coordinate user navigation with the foreground artifact preloader.
import { useRecentArtifactView } from "../apps/artifacts/recentArtifactSessions";

export interface TunnelNavigation {
  readonly url: string;
  readonly title: string;
  readonly loading: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  /** iOS only: the page's theme-color, else its background, as #rrggbb; empty when unknown. */
  readonly pageColor?: string;
}

const TUNNEL_FAILURE_CAUSES = ["environment", "port", "outdated"] as const;
// bottega: The preview distinguishes an explicit refusal from an unclassified load error.
export type TunnelFailureCause = (typeof TUNNEL_FAILURE_CAUSES)[number];

export interface TunnelWebViewRef {
  readonly loadUrl: (url: string) => Promise<void>;
  readonly goBack: () => Promise<void>;
  readonly goForward: () => Promise<void>;
  readonly reload: () => Promise<void>;
  // bottega: Evaluate origin-verified bridge JavaScript (e.g. replaying held Open Artifact feedback).
  readonly evaluateJavaScript?: (script: string) => Promise<void>;
}

const NativeTunnelWebView = requireNativeView<
  ViewProps & {
    readonly ref?: Ref<TunnelWebViewRef>;
    readonly environmentId: string;
    readonly url: string;
    // bottega: Shared session key for zero-reload native WebView reparenting across pane and fullscreen.
    readonly sessionKey?: string;
    // bottega: Suspend a mounted editor without interrupting another environment's proxy.
    readonly parked?: boolean;
    // bottega: Multi-frame injected script, verified origin, and page-to-native message bridge for Open Artifact collaboration.
    readonly injectedJavaScript?: string;
    readonly bridgeAllowedOrigin?: string;
    readonly topInset?: number;
    readonly onAccessRequest: (event: NativeSyntheticEvent<{ requestId: string }>) => void;
    readonly onNavigationChange: (event: NativeSyntheticEvent<TunnelNavigation>) => void;
    readonly onLoadError: (
      event: NativeSyntheticEvent<{
        code: number;
        description: string;
        url: string;
        debug?: string;
        cause?: string;
      }>,
    ) => void;
    readonly onPageScroll: (event: NativeSyntheticEvent<{ y: number }>) => void;
    // bottega: Forward messages posted from verified Open Artifact frames to React Native.
    readonly onPageMessage?: (event: NativeSyntheticEvent<{ data: string }>) => void;
  }
>("T3PreviewTunnel");

/** A native webview whose localhost is the environment's loopback, reached through its tunnel. */
export function TunnelWebView({
  environmentId,
  url,
  sessionKey,
  // bottega: A hidden load yields to any interactive preview.
  preload = false,
  // bottega: Only supplied by an in-place parking host.
  parked,
  injectedJavaScript,
  bridgeAllowedOrigin,
  ref,
  onNavigationChange,
  onLoadError,
  onScrollDirection,
  onAccess,
  onPageMessage,
  topInset,
  ...props
}: ViewProps & {
  readonly environmentId: EnvironmentId;
  readonly url: string;
  // bottega: Shared session key for zero-reload native WebView reparenting across pane and fullscreen.
  readonly sessionKey?: string;
  // bottega: Speculative views never count as user visits.
  readonly preload?: boolean;
  // bottega: Hidden editors have no foreground tunnel or bridge activity.
  readonly parked?: boolean | undefined;
  // bottega: Multi-frame injected script, verified origin, and page-to-native message callback for Open Artifact collaboration.
  readonly injectedJavaScript?: string;
  readonly bridgeAllowedOrigin?: string;
  readonly ref?: Ref<TunnelWebViewRef>;
  readonly onNavigationChange: (navigation: TunnelNavigation) => void;
  /**
   * `url` is the address that failed, or empty when the platform does not report it.
   * `unsupported` means this device's webview cannot route localhost at all.
   */
  readonly onLoadError: (failure: {
    // bottega: Retry must discard the exact revision that failed.
    readonly nativeSessionKey?: string;
    readonly url: string;
    readonly unsupported: boolean;
    readonly description: string;
    /** What the native proxy saw, shown with the error so a report carries it. iOS only. */
    readonly debug?: string;
    /**
     * Whether the environment itself was out of reach (`environment`), answered that nothing
     * listens on the port (`port`), or runs a T3 Code server without the tunnel (`outdated`).
     */
    readonly cause?: TunnelFailureCause;
  }) => void;
  /** Whether the last connection could get into the environment's tunnel at all. */
  readonly onAccess?: (available: boolean) => void;
  readonly onPageMessage?: (data: string) => void;
  /** iOS only: room at the top the page scrolls under, for a bar laid over it. */
  readonly topInset?: number;
  /** Reported every few dozen points the page scrolls; "up" also at the top. */
  readonly onScrollDirection?: (direction: "up" | "down") => void;
}) {
  const scrollY = useRef(0);
  // bottega: Reuse the verified page across artifact entry points.
  const recent = useRecentArtifactView(environmentId, url, sessionKey, preload, parked);
  // bottega: Push fresh tunnel access and pre-warm the multiplexed socket whenever a TunnelWebView mounts for an environment.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- triggers an imperative native pre-warm side effect when the target environment changes
  useEffect(() => {
    if (!parked) prewarmPreviewTunnel(environmentId);
  }, [environmentId, parked]);
  // Styling goes on a plain View: a native view from `requireNativeView` ignores className.
  return (
    <View {...props}>
      <NativeTunnelWebView
        style={StyleSheet.absoluteFill}
        ref={ref}
        environmentId={environmentId}
        url={url}
        // bottega: Native page identity includes the authenticated session and content revision.
        {...(recent.nativeKey ? { sessionKey: recent.nativeKey } : {})}
        // bottega: A missing prop preserves the normal navigation lifecycle.
        {...(parked !== undefined ? { parked } : {})}
        // bottega: Scope Open Artifact bridge script injection and message forwarding to the verified origin.
        {...(injectedJavaScript ? { injectedJavaScript } : {})}
        {...(bridgeAllowedOrigin ? { bridgeAllowedOrigin } : {})}
        {...(Platform.OS === "ios" ? { topInset: topInset ?? 0 } : {})}
        onAccessRequest={({ nativeEvent }) => {
          void resolvePreviewTunnelAccessRequest(environmentId, nativeEvent.requestId, onAccess);
        }}
        // bottega: Only a loaded artifact is eligible for instant reopening.
        onNavigationChange={({ nativeEvent }) => {
          recent.onNavigation(nativeEvent);
          if (!parked) onNavigationChange(nativeEvent);
        }}
        // bottega: Only park a page once its editor reports that it has loaded.
        {...(onPageMessage
          ? {
              onPageMessage: ({ nativeEvent }) => {
                // bottega: Ignore late bridge actions from a hidden page.
                if (parked) return;
                recent.onMessage(nativeEvent.data);
                onPageMessage(nativeEvent.data);
              },
            }
          : {})}
        onPageScroll={({ nativeEvent }) => {
          const down = nativeEvent.y > 0 && nativeEvent.y > scrollY.current;
          scrollY.current = nativeEvent.y;
          onScrollDirection?.(down ? "down" : "up");
        }}
        // bottega: Discard failed pages.
        onLoadError={({ nativeEvent }) => {
          recent.onFailure();
          if (parked) return;
          onLoadError({
            ...(recent.nativeKey ? { nativeSessionKey: recent.nativeKey } : {}),
            url: nativeEvent.url,
            // The view reports a setup failure with no URL and code -1, before any page loads.
            unsupported: nativeEvent.code === -1 && nativeEvent.url === "",
            description: nativeEvent.description,
            debug: nativeEvent.debug,
            cause: TUNNEL_FAILURE_CAUSES.find((cause) => cause === nativeEvent.cause),
          });
        }}
      />
      {/* bottega: Use the local first screen until the verified editor is ready. */}
      {recent.firstScreen ? (
        <Image
          source={{ uri: recent.firstScreen }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          contentFit="contain"
          contentPosition="top"
          accessible={false}
        />
      ) : null}
    </View>
  );
}
