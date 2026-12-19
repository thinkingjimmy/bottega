/**
 * [INPUT]: Desktop state directory, managed policy limits, and requested server exposure mode.
 * [OUTPUT]: Private-network LAN default decision for Bottega Connect-linked desktop hosts.
 * [POS]: Concentrates Bottega's zero-config Connect LAN exposure policy outside inherited DesktopServerExposure code.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DesktopServerExposureMode } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";

// Matches apps/server/src/cloud/config.ts secret names persisted in <stateDir>/secrets/<name>.bin.
const CLOUD_LINKED_USER_ID_SECRET_FILE = "cloud-linked-user-id.bin";
const CLOUD_LINK_REVOKED_SECRET_FILE = "cloud-link-revoked.bin";

/**
 * Checks whether this desktop host currently holds an active, unrevoked Bottega Connect link
 * in `<stateDir>/secrets/`. Fails closed to `false` on missing files or read errors.
 */
export function hasActiveConnectLink(input: {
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
 * When a desktop host has Bottega Connect linked and managed policy permits both remote clients
 * and Connect, default an otherwise local-only backend to binding 0.0.0.0 with the server's
 * private-network-only socket gate so same-Wi-Fi devices automatically upgrade to LAN direct.
 */
export function shouldUseConnectPrivateNetworkDefault(input: {
  readonly requestedMode: DesktopServerExposureMode;
  readonly remoteAllowed: boolean;
  readonly connectAllowed: boolean;
  readonly connectLinked: boolean;
}): boolean {
  return (
    input.requestedMode === "local-only" &&
    input.remoteAllowed &&
    input.connectAllowed &&
    input.connectLinked
  );
}
