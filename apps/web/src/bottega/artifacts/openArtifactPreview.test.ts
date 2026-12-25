/**
 * [INPUT]: openArtifactPreview, rightPanelStore hosting helpers, previewStateStore, and previewEnvironment.open command.
 * [OUTPUT]: Unit test verifying cross-environment side chat artifact previews open on the source environment using the source thread ID while placing the card in the host panel.
 * [POS]: Unit coverage beside apps/web/src/bottega/artifacts/openArtifactPreview.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import { describe, expect, it, vi } from "vite-plus/test";

import * as previewRuntime from "~/browser/previewRuntime";
import { readThreadPreviewState } from "~/previewStateStore";
import { hostRightPanel, selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { previewEnvironment } from "~/state/preview";
import { warmRemotePreviewTunnel } from "../space/warmRemotePreviewTunnel";

import { openArtifactPreview } from "./openArtifactPreview";

describe("openArtifactPreview", () => {
  it("opens cross-environment side chat artifacts against the source server thread and places the card in the host panel", async () => {
    useRightPanelStore.setState({ byThreadKey: {} });
    const hostLocal = scopeThreadRef(EnvironmentId.make("env-local"), ThreadId.make("host-a"));
    const peerRemote = scopeThreadRef(EnvironmentId.make("env-remote"), ThreadId.make("peer-b"));
    const itemId = TurnItemId.make("artifact-item-1");

    const openCalls: Array<unknown> = [];
    const spy = vi.spyOn(previewEnvironment.open, "run").mockImplementation((_registry, params) => {
      openCalls.push(params);
      return Effect.succeed({
        threadId: peerRemote.threadId,
        tabId: "remote-art-tab",
        runtime: "server" as const,
        artifactThreadId: peerRemote.threadId,
        artifactItemId: itemId,
        navStatus: {
          _tag: "Success" as const,
          url: "http://127.0.0.1:41234/a/art_remote123456",
          title: "Remote Design",
        },
        canGoBack: false,
        canGoForward: false,
        updatedAt: "2026-12-21T10:00:00.000Z",
      }) as never;
    });

    const unhost = hostRightPanel(peerRemote, hostLocal);
    try {
      const result = await openArtifactPreview(peerRemote, itemId);
      expect(result._tag).toBe("Success");
      expect(openCalls).toEqual([
        {
          environmentId: peerRemote.environmentId,
          input: {
            threadId: peerRemote.threadId,
            artifactThreadId: peerRemote.threadId,
            artifactItemId: itemId,
            fromDesktop: true,
            runtime: "server",
          },
        },
      ]);
      expect(readThreadPreviewState(peerRemote).sessions["remote-art-tab"]?.artifactItemId).toBe(
        itemId,
      );
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, hostLocal).surfaces,
      ).toEqual([
        {
          id: "browser:remote-art-tab",
          kind: "preview",
          resourceId: "remote-art-tab",
          targetThreadRef: peerRemote,
        },
      ]);
    } finally {
      unhost();
      spy.mockRestore();
    }
  });

  it("only warms the remote preview tunnel when canOpenDesignOverTunnel permits tunnelling", () => {
    const envId = EnvironmentId.make("env-remote");
    const warmTunnel = vi.fn(async () => {});
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { desktopBridge: { preview: { warmTunnel } } },
    });
    const canTunnelSpy = vi.spyOn(previewRuntime, "canOpenDesignOverTunnel");
    try {
      canTunnelSpy.mockReturnValue(false);
      warmRemotePreviewTunnel(envId);
      expect(warmTunnel).not.toHaveBeenCalled();

      canTunnelSpy.mockReturnValue(true);
      warmRemotePreviewTunnel(envId);
      expect(warmTunnel).toHaveBeenCalledTimes(1);
      expect(warmTunnel).toHaveBeenCalledWith(envId);
    } finally {
      canTunnelSpy.mockRestore();
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
    }
  });
});
