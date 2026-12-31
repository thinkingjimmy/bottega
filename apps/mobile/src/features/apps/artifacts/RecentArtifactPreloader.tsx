/**
 * [INPUT]: Foreground state, network transport, recent pages, and authorized desktop open hints.
 * [OUTPUT]: One speculative editor, cached first screens and static bundles, and memory pressure cleanup.
 * [POS]: Runs beside navigation so preloading starts without visiting Space and yields to visible previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { aiSharing } from "../privacy/aiSharing";
import { useAtomValue } from "@effect/atom-react";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import * as Option from "effect/Option";
import { Image } from "expo-image";
import { useNetworkState } from "expo-network";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useAppActive } from "../../../lib/appState";
import { appAtomRegistry } from "../../../state/atom-registry";
import { environmentSession } from "../../../state/session";
import { TunnelWebView } from "../../browser/TunnelWebView";
import { networkTransportFromState } from "../connect/networkTransport";
import { mobileApps } from "../mobileApps";
import {
  ARTIFACT_EDITOR_READY,
  buildArtifactWebViewBridgeScript,
  getOrCreateArtifactBridgeToken,
  resolveArtifactWebViewBridgeConfig,
} from "./artifactWebViewBridge.logic";
import { revealArtifact } from "./previewTunnelBridge";
import {
  artifactPagesAtom,
  preparedScreens,
  recentArtifactsAtom,
  reconcileArtifactSessions,
  rememberArtifactSession,
  visibleTunnelsAtom,
} from "./recentArtifactSessions";
import { planArtifactPreloads, type ArtifactPage } from "./recentArtifacts.logic";

function PreloadView(props: {
  readonly page: ArtifactPage;
  readonly assetsUrl?: string;
  readonly onDone: () => void;
}) {
  const { page, assetsUrl, onDone } = props;
  const finish = useEffectEvent(onDone);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bound the lifetime of an unresponsive speculative browser
  useEffect(() => {
    const timer = setTimeout(() => finish(), 30_000);
    return () => clearTimeout(timer);
  }, []);
  const script = assetsUrl
    ? undefined
    : buildArtifactWebViewBridgeScript(
        resolveArtifactWebViewBridgeConfig({
          requireApproval: aiSharing.deferUploads,
          origin: "space",
          threadState: page.summary.threadState,
          shellOrigin: page.origin,
          shellPath: "/a/" + page.summary.id,
          bridgeToken: getOrCreateArtifactBridgeToken(page.key),
        }),
      );
  return (
    <View
      style={[StyleSheet.absoluteFill, { opacity: 0 }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <TunnelWebView
        preload
        style={StyleSheet.absoluteFill}
        environmentId={page.environmentId}
        url={assetsUrl ?? page.url + "?bottegaPreload=1"}
        {...(script
          ? {
              sessionKey: page.sessionKey,
              bridgeAllowedOrigin: page.url,
              injectedJavaScript: script,
            }
          : {})}
        onNavigationChange={(event) => {
          if (assetsUrl && event.title === "ready") onDone();
        }}
        onPageMessage={(message) => {
          if (!assetsUrl && message === ARTIFACT_EDITOR_READY) {
            rememberArtifactSession(page, "desktop");
            onDone();
          }
        }}
        onLoadError={onDone}
      />
    </View>
  );
}

function ArtifactPreloads() {
  const pages = useAtomValue(artifactPagesAtom);
  const recent = useAtomValue(recentArtifactsAtom);
  const visible = useAtomValue(visibleTunnelsAtom);
  const network = networkTransportFromState(useNetworkState());
  const [completed, setCompleted] = useState<readonly string[]>([]);
  const [lowMemory, setLowMemory] = useState(false);
  const { editor, previews } = planArtifactPreloads(pages, recent);
  const enabled = !visible && !lowMemory && (network === "wifi" || network === "ethernet");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prevent speculative views from being recreated immediately after a memory warning
  useEffect(() => {
    const subscription = AppState.addEventListener("memoryWarning", () => setLowMemory(true));
    return () => subscription.remove();
  }, []);

  const attempted = useRef(new Set<string>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch one signed first screen at a time, cancelling the remaining queue on navigation
  useEffect(() => {
    const keys = new Set(previews.map((page) => page.sessionKey));
    for (const key of preparedScreens.keys()) if (!keys.has(key)) preparedScreens.delete(key);
    for (const key of attempted.current) if (!keys.has(key)) attempted.current.delete(key);
    if (!enabled) return;
    let cancelled = false;
    async function warmPreviews() {
      for (const page of previews) {
        if (cancelled) return;
        if (attempted.current.has(page.sessionKey) || preparedScreens.has(page.sessionKey))
          continue;
        const path = page.summary.thumbnailUrl;
        if (!path?.startsWith("/api/open-artifacts/thumbnail/")) continue;
        const connection = Option.getOrNull(
          appAtomRegistry.get(environmentSession.preparedConnectionValueAtom(page.environmentId)),
        );
        const uri = connection && resolveAssetUrl(connection.httpBaseUrl, path);
        if (!uri) continue;
        attempted.current.add(page.sessionKey);
        const ok = await Image.prefetch(uri, "memory-disk").catch(() => false);
        if (
          ok &&
          attempted.current.has(page.sessionKey) &&
          appAtomRegistry.get(artifactPagesAtom).some((item) => item.sessionKey === page.sessionKey)
        ) {
          preparedScreens.set(page.sessionKey, uri);
        }
      }
    }
    void warmPreviews();
    return () => {
      cancelled = true;
    };
  }, [attempted, enabled, previews]);

  if (!enabled) return null;
  const done = (key: string) => setCompleted((previous) => [...previous.slice(-11), key]);
  const attempt = editor && editor.sessionKey + ":" + editor.desktopAt;
  if (
    editor &&
    attempt &&
    !recent.some((item) => item.sessionKey === editor.sessionKey) &&
    !completed.includes(attempt)
  ) {
    return <PreloadView key={attempt} page={editor} onDone={() => done(attempt)} />;
  }
  for (const page of previews) {
    const types = [
      ...new Set(
        previews
          .filter((item) => item.environmentId === page.environmentId)
          .map((item) => item.summary.type),
      ),
    ].sort();
    const url = page.origin + "/_open-artifacts/mobile-preload?type=" + types.join("&type=");
    const key = page.environmentId + ":" + url;
    if (!completed.includes(key)) {
      return <PreloadView key={key} page={page} assetsUrl={url} onDone={() => done(key)} />;
    }
  }
  return null;
}

export function RecentArtifactPreloader() {
  const active = useAppActive();
  const pages = useAtomValue(artifactPagesAtom);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dispose parked pages whose revision or host authorization is no longer current
  useEffect(() => {
    reconcileArtifactSessions(pages);
  }, [pages]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release parked renderers under memory pressure, including while suspended
  useEffect(() => {
    const memory = AppState.addEventListener("memoryWarning", () => {
      preparedScreens.clear();
      reconcileArtifactSessions([]);
    });
    const state = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      for (const environmentId of new Set(
        appAtomRegistry.get(artifactPagesAtom).map((page) => page.environmentId),
      )) {
        appAtomRegistry.refresh(mobileApps.openArtifactList({ environmentId, input: {} }));
      }
    });
    return () => {
      state.remove();
      memory.remove();
      reconcileArtifactSessions([]);
    };
  }, []);
  return active && revealArtifact ? <ArtifactPreloads /> : null;
}
