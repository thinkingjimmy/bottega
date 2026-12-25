/**
 * [INPUT]: startBottegaPreviewTunnelBridge, AtomRegistry, writable catalog/preparedConnection/serverConfig atoms, and a stub DesktopPreviewBridge.
 * [OUTPUT]: Unit tests verifying tunnel access capability forwarding, immediate main-process invalidation on route switch while old tickets remain valid, and invalidation on environment removal.
 * [POS]: Covers Bottega's Desktop renderer preview tunnel bridge without booting Electron or React.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RelayConnectionTarget, type PreparedConnection } from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DesktopPreviewBridge,
  DesktopPreviewTunnelAccessRequest,
} from "@t3tools/contracts/ipc";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it, vi } from "vite-plus/test";

import { startBottegaPreviewTunnelBridge } from "./previewTunnelBridge";

function makePreparedConnection(
  environmentId: EnvironmentId,
  httpBaseUrl: string,
  directHttpBaseUrl?: string,
): PreparedConnection {
  return {
    environmentId,
    label: "Mac Mini",
    httpBaseUrl,
    socketUrl: httpBaseUrl.replace(/^http/, "ws") + "/ws",
    httpAuthorization: {
      _tag: "Dpop",
      accessToken: "token-1",
      expiresAtEpochMs: 1_800_000_000_000,
      ...(directHttpBaseUrl
        ? { directConnection: { connectionId: "conn-1", httpBaseUrl: directHttpBaseUrl } }
        : {}),
    },
    target: new RelayConnectionTarget({ environmentId, label: "Mac Mini" }),
  };
}

describe("startBottegaPreviewTunnelBridge", () => {
  it("forwards mux capability and invalidates Desktop main immediately on route switch or environment removal", async () => {
    const registry = AtomRegistry.make();
    const miniId = EnvironmentId.make("env-mini");

    const catalogAtom = Atom.make<{ readonly entries: ReadonlyMap<EnvironmentId, unknown> }>({
      entries: new Map([[miniId, { target: "relay" }]]),
    });
    const preparedAtom = Atom.make<Option.Option<PreparedConnection>>(
      Option.some(
        makePreparedConnection(miniId, "http://192.168.1.20:3773", "http://192.168.1.20:3773"),
      ),
    );
    const configAtom = Atom.make<ServerConfig | null>({
      environment: {
        capabilities: { previewTunnelMux: true },
      },
    } as ServerConfig);

    let accessHandler: ((req: DesktopPreviewTunnelAccessRequest) => void) | null = null;
    const resolvedCalls: Array<readonly unknown[]> = [];
    const invalidatedEnvs: Array<EnvironmentId> = [];
    const readAccess = vi.fn(async () => ({
      url: "ws://192.168.1.20:3773/api/preview/tunnel?wsTicket=lan-ticket",
      expiresAtMillis: 999_999_999,
    }));

    const preview = {
      onTunnelAccessRequest: (listener: (req: DesktopPreviewTunnelAccessRequest) => void) => {
        accessHandler = listener;
        return () => {
          accessHandler = null;
        };
      },
      resolveTunnelAccess: async (...args: unknown[]) => {
        resolvedCalls.push(args);
      },
      invalidateTunnel: async (envId: EnvironmentId) => {
        invalidatedEnvs.push(envId);
      },
    } as unknown as DesktopPreviewBridge;

    const dispose = startBottegaPreviewTunnelBridge(preview, {
      registry,
      catalogAtom,
      preparedConnectionAtom: () => preparedAtom,
      serverConfigAtom: () => configAtom,
      readAccess,
    });

    try {
      // 1. Access request forwards rejectedUrl, expiry, and previewTunnelMux capability.
      accessHandler!({
        requestId: "req-1",
        environmentId: miniId,
        rejectedUrl: "ws://stale/api/preview/tunnel?wsTicket=old",
      });
      await vi.waitFor(() => {
        expect(resolvedCalls).toHaveLength(1);
      });
      expect(readAccess).toHaveBeenCalledWith(miniId, {
        rejectedUrl: "ws://stale/api/preview/tunnel?wsTicket=old",
      });
      expect(resolvedCalls[0]).toEqual([
        "req-1",
        "ws://192.168.1.20:3773/api/preview/tunnel?wsTicket=lan-ticket",
        { expiresAtMillis: 999_999_999, muxSupported: true },
      ]);
      expect(invalidatedEnvs).toEqual([]);

      // 2. Switching routes (LAN -> Bottega Connect) while the old ticket is still unexpired invalidates main immediately.
      registry.set(
        preparedAtom,
        Option.some(makePreparedConnection(miniId, "https://connect.example/mini")),
      );
      expect(invalidatedEnvs).toEqual([miniId]);

      // 3. Routine DPoP token renewal on the exact same route does NOT needlessly tear down the mux socket.
      registry.set(
        preparedAtom,
        Option.some({
          ...makePreparedConnection(miniId, "https://connect.example/mini"),
          httpAuthorization: {
            _tag: "Dpop",
            accessToken: "token-2",
            expiresAtEpochMs: 1_800_000_300_000,
          },
        }),
      );
      expect(invalidatedEnvs).toEqual([miniId]);

      // 4. Removing the environment from the catalog invalidates main and unsubscribes.
      registry.set(catalogAtom, { entries: new Map() });
      expect(invalidatedEnvs).toEqual([miniId, miniId]);

      // Subsequent updates after removal must not emit extra invalidations.
      registry.set(preparedAtom, Option.none());
      expect(invalidatedEnvs).toEqual([miniId, miniId]);
    } finally {
      dispose();
    }
  });
});
