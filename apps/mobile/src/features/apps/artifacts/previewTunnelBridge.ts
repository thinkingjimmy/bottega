/**
 * [INPUT]: Environment IDs, cached preview tunnel credentials, server capabilities, and live WebView session keys.
 * [OUTPUT]: Native tunnel access, failure causes, pre-warming, in-place presentation, and session disposal.
 * [POS]: Bridges Bottega mobile preview actions to the native T3PreviewTunnel mux, cache, and reparenting primitives.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Expo from "expo";

import { appAtomRegistry } from "../../../state/atom-registry";
import { serverEnvironment } from "../../../state/server";
import { clearArtifactBridgeToken } from "./artifactWebViewBridge.logic";

export const TUNNEL_FAILURE_CAUSES = ["environment", "port", "outdated"] as const;
export type TunnelFailureCause = (typeof TUNNEL_FAILURE_CAUSES)[number];

interface NativePreviewTunnelModule {
  revealArtifact?(sessionKey: string, routeKey: string): void;
  resolveAccess(requestId: string, url: string | null): void;
  setAccess?(
    environmentId: string,
    url: string | null,
    expiresAtMs: number,
    muxSupported: boolean,
  ): void;
  prewarm?(environmentId: string): void;
  retainArtifactSessions?(keys: readonly string[]): void;
  disposeSession?(sessionKey: string): void;
}

function nativeModule(): NativePreviewTunnelModule | null {
  return typeof Expo.requireOptionalNativeModule === "function"
    ? Expo.requireOptionalNativeModule<NativePreviewTunnelModule>("T3PreviewTunnel")
    : null;
}

function readAccess(environmentId: EnvironmentId) {
  return import("../../../state/previewTunnel").then(({ readPreviewTunnelAccess }) =>
    readPreviewTunnelAccess(environmentId),
  );
}

function supportsPreviewTunnelMux(environmentId: EnvironmentId): boolean {
  const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
  return config?.environment.capabilities.previewTunnelMux === true;
}

/** Resolves a native access request and pushes the ticketed URL + expiry back into native cache. */
export async function resolvePreviewTunnelAccessRequest(
  environmentId: EnvironmentId,
  requestId: string,
  onAccess?: (available: boolean) => void,
): Promise<void> {
  const access = await readAccess(environmentId);
  onAccess?.(access !== null);
  const mod = nativeModule();
  if (!mod) return;
  mod.setAccess?.(
    environmentId,
    access?.url ?? null,
    access?.expiresAtMillis ?? 0,
    supportsPreviewTunnelMux(environmentId),
  );
  mod.resolveAccess(requestId, access?.url ?? null);
}

/**
 * Fetches/refreshes the media ticket in parallel with navigation and pre-opens the multiplexed
 * preview tunnel WebSocket in native before the WebView starts loading.
 */
export function prewarmPreviewTunnel(environmentId: EnvironmentId): void {
  const mod = nativeModule();
  if (!mod) return;
  const muxSupported = supportsPreviewTunnelMux(environmentId);
  void readAccess(environmentId)
    .then((access) => {
      if (!access) return;
      mod.setAccess?.(environmentId, access.url, access.expiresAtMillis, muxSupported);
      mod.prewarm?.(environmentId);
    })
    .catch(() => undefined);
}

export function retainArtifactSessions(keys: readonly string[]): void {
  nativeModule()?.retainArtifactSessions?.(keys);
}

export const revealArtifact = nativeModule()?.revealArtifact;

/** Immediately destroys a pooled native WebView session when explicitly closed by the user. */
export function disposePreviewTunnelSession(sessionKey: string | undefined): void {
  if (!sessionKey) return;
  clearArtifactBridgeToken(sessionKey);
  nativeModule()?.disposeSession?.(sessionKey);
}
