/**
 * [INPUT]: Desktop managed policy, state directory secret files, exposure state, and backend handle.
 * [OUTPUT]: Connect private-network LAN exposure policy, state reconciliation, and live watcher loop.
 * [POS]: Concentrates Bottega's zero-config Connect LAN exposure policy and runtime reconciliation outside inherited Desktop code.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DesktopServerExposureMode } from "@t3tools/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";

import type * as DesktopManagedPolicy from "../app/DesktopManagedPolicy.ts";

// Matches apps/server/src/cloud/config.ts secret names persisted in <stateDir>/secrets/<name>.bin.
const CLOUD_LINKED_USER_ID_SECRET_FILE = "cloud-linked-user-id.bin";
const CLOUD_LINK_REVOKED_SECRET_FILE = "cloud-link-revoked.bin";
const CLOUD_ENDPOINT_RUNTIME_CONFIG_SECRET_FILE = "cloud-endpoint-runtime-config.bin";
const CLOUD_ENDPOINT_CONFIRMED_ORIGIN_SECRET_FILE = "cloud-endpoint-confirmed-origin.bin";

const DEFAULT_CONNECT_EXPOSURE_POLL_INTERVAL = Duration.seconds(2);
const DEFAULT_CONNECT_EXPOSURE_SETTLE_DELAY = Duration.millis(500);
const DEFAULT_MAX_LINK_SETTLE_POLLS = 5;

export interface ConnectExposurePolicy {
  readonly remoteAllowed: boolean;
  readonly connectAllowed: boolean;
}

export function readConnectExposurePolicy(
  managedPolicy: DesktopManagedPolicy.DesktopManagedPolicy["Service"],
): Effect.Effect<ConnectExposurePolicy> {
  return managedPolicy.read.pipe(
    Effect.map((found) => {
      const remoteAllowed = found?.document.limits?.clients?.includes("remote") ?? true;
      return {
        remoteAllowed,
        connectAllowed: remoteAllowed && found?.document.limits?.connect !== false,
      };
    }),
    Effect.orElseSucceed(() => ({ remoteAllowed: false, connectAllowed: false })),
  );
}

/**
 * Checks whether this desktop host currently holds an active, unrevoked Bottega Connect link
 * in `<stateDir>/secrets/`. Fails closed to `false` on missing files or read errors.
 */
function hasActiveConnectLink(input: {
  readonly fileSystem: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly stateDir: string;
}): Effect.Effect<boolean> {
  const secretsDir = input.path.join(input.stateDir, "secrets");
  const linkedUserPath = input.path.join(secretsDir, CLOUD_LINKED_USER_ID_SECRET_FILE);
  const revokedPath = input.path.join(secretsDir, CLOUD_LINK_REVOKED_SECRET_FILE);
  return Effect.gen(function* () {
    const linkedBytes = yield* input.fileSystem
      .readFile(linkedUserPath)
      .pipe(Effect.orElseSucceed(() => undefined));
    if (linkedBytes === undefined || linkedBytes.byteLength === 0) {
      return false;
    }
    const revokedExists = yield* input.fileSystem
      .exists(revokedPath)
      .pipe(Effect.orElseSucceed(() => true));
    return !revokedExists;
  });
}

/**
 * True while `CloudLink.link` has written the tunnel runtime config and linked user id
 * but has not yet finished confirming the tunnel origin.
 */
function isConnectLinkSettling(input: {
  readonly fileSystem: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly stateDir: string;
}): Effect.Effect<boolean> {
  const secretsDir = input.path.join(input.stateDir, "secrets");
  const runtimeConfigPath = input.path.join(secretsDir, CLOUD_ENDPOINT_RUNTIME_CONFIG_SECRET_FILE);
  const confirmedOriginPath = input.path.join(
    secretsDir,
    CLOUD_ENDPOINT_CONFIRMED_ORIGIN_SECRET_FILE,
  );
  return Effect.gen(function* () {
    const hasRuntimeConfig = yield* input.fileSystem
      .exists(runtimeConfigPath)
      .pipe(Effect.orElseSucceed(() => false));
    if (!hasRuntimeConfig) return false;
    const hasConfirmedOrigin = yield* input.fileSystem
      .exists(confirmedOriginPath)
      .pipe(Effect.orElseSucceed(() => false));
    return !hasConfirmedOrigin;
  });
}

/**
 * Applies Bottega Connect's default private-network LAN exposure onto a resolved local-only
 * runtime state, or restores loopback-only binding when Connect is unlinked, revoked, or disallowed.
 */
export function applyConnectPrivateNetworkDefault<
  S extends {
    readonly requestedMode: DesktopServerExposureMode;
    readonly bindHost: string;
    readonly privateNetworkOnly: boolean;
  },
>(input: {
  readonly state: S;
  readonly policy: ConnectExposurePolicy;
  readonly fileSystem: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly stateDir: string;
  readonly lanBindHost: string;
  readonly loopbackBindHost: string;
  readonly deferWhileLinkSettling?: boolean;
}): Effect.Effect<{ readonly state: S; readonly deferred: boolean }> {
  if (input.state.requestedMode !== "local-only") {
    return Effect.succeed({ state: input.state, deferred: false });
  }
  return Effect.gen(function* () {
    const connectLinked = yield* hasActiveConnectLink({
      fileSystem: input.fileSystem,
      path: input.path,
      stateDir: input.stateDir,
    });
    const usePrivateNetwork =
      input.policy.remoteAllowed && input.policy.connectAllowed && connectLinked;
    if (
      usePrivateNetwork &&
      !input.state.privateNetworkOnly &&
      input.deferWhileLinkSettling === true &&
      (yield* isConnectLinkSettling({
        fileSystem: input.fileSystem,
        path: input.path,
        stateDir: input.stateDir,
      }))
    ) {
      return { state: input.state, deferred: true };
    }
    const nextState: S = usePrivateNetwork
      ? {
          ...input.state,
          bindHost: input.lanBindHost,
          privateNetworkOnly: true,
        }
      : {
          ...input.state,
          bindHost: input.loopbackBindHost,
          privateNetworkOnly: false,
        };
    return { state: nextState, deferred: false };
  });
}

/**
 * Watches for Bottega Connect link, unlink, and revocation transitions while Desktop is running,
 * reconciling `DesktopServerExposure` and restarting the local backend when the listener changes.
 */
export const watchConnectLanExposure = Effect.fn("desktop.bottega.watchConnectLanExposure")(
  function* (input: {
    readonly serverExposure: {
      readonly backendConfig: Effect.Effect<{
        readonly bindHost: string;
        readonly privateNetworkOnly?: boolean;
      }>;
      readonly reconcileConnectExposure?: (options?: {
        readonly deferWhileLinkSettling?: boolean;
      }) => Effect.Effect<{
        readonly requiresRelaunch: boolean;
        readonly deferred?: boolean;
      }>;
    };
    readonly backend: {
      readonly stop: () => Effect.Effect<void>;
      readonly start: Effect.Effect<void>;
    };
    readonly isQuitting: Effect.Effect<boolean>;
    readonly logRestart?: () => Effect.Effect<void>;
    readonly pollInterval?: Duration.Input;
    readonly settleDelay?: Duration.Input;
    readonly maxLinkSettlePolls?: number;
  }) {
    const reconcile = input.serverExposure.reconcileConnectExposure;
    if (reconcile === undefined) return;
    const pollInterval = input.pollInterval ?? DEFAULT_CONNECT_EXPOSURE_POLL_INTERVAL;
    const settleDelay = input.settleDelay ?? DEFAULT_CONNECT_EXPOSURE_SETTLE_DELAY;
    const maxLinkSettlePolls = input.maxLinkSettlePolls ?? DEFAULT_MAX_LINK_SETTLE_POLLS;
    let settlingPolls = 0;

    while (!(yield* input.isQuitting)) {
      yield* Effect.sleep(pollInterval);
      if (yield* input.isQuitting) return;
      const before = yield* input.serverExposure.backendConfig;
      const change = yield* reconcile({
        deferWhileLinkSettling: settlingPolls < maxLinkSettlePolls,
      });
      if (change.deferred === true) {
        settlingPolls += 1;
        continue;
      }
      settlingPolls = 0;
      if (!change.requiresRelaunch) continue;

      // Let in-flight link/unlink HTTP responses flush cleanly before restarting the backend listener.
      yield* Effect.sleep(settleDelay);
      if (yield* input.isQuitting) return;
      yield* reconcile({ deferWhileLinkSettling: false });
      const after = yield* input.serverExposure.backendConfig;
      if (
        after.bindHost === before.bindHost &&
        (after.privateNetworkOnly === true) === (before.privateNetworkOnly === true)
      ) {
        continue;
      }
      yield* input.logRestart?.() ?? Effect.void;
      yield* input.backend.stop();
      yield* input.backend.start;
    }
  },
);
