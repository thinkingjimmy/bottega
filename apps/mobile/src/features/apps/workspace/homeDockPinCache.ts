/**
 * [INPUT]: Per-computer access state, App summaries and the mobile client cache.
 * [OUTPUT]: Saves and restores just the metadata needed to display pinned dock shortcuts.
 * [POS]: Offline storage for the shared Android and iOS home dock.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isHostCredentialRefusal,
  type ConnectionAttemptError,
} from "@t3tools/client-runtime/connection";
import { sessionDeniesScope } from "@t3tools/client-runtime/state/session";
import {
  AppSummary,
  AuthOrchestrationReadScope,
  type AuthSessionState,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Struct from "effect/Struct";
import { Atom, type AsyncResult } from "effect/reactivity";

import { MobileDatabase } from "../../../persistence/mobile-database";

const DockAppSummary = AppSummary.mapFields(
  Struct.pick(["projectId", "projectName", "appId", "builtIn", "name", "pinned", "baseTablePins"]),
);
export type DockAppSummary = typeof DockAppSummary.Type;
const StoredPins = Schema.fromJsonString(Schema.Array(DockAppSummary));
const decodePins = Schema.decodeUnknownOption(StoredPins);
const encodePins = Schema.encodeEffect(StoredPins);

export function dockAccessDenied(
  session: AsyncResult.AsyncResult<AuthSessionState, unknown>,
  failure: ConnectionAttemptError | null,
) {
  // A revoked credential can be refused before the client has a session to check.
  return (
    (failure !== null && isHostCredentialRefusal(failure)) ||
    sessionDeniesScope(session, AuthOrchestrationReadScope)
  );
}

const cacheLock = Atom.family((_id: EnvironmentId) => Semaphore.makeUnsafe(1));

export const syncHomeDockPins = Effect.fn("syncHomeDockPins")(
  function* (environmentId: EnvironmentId, apps: readonly AppSummary[] | "denied" | null) {
    const db = yield* MobileDatabase;
    if (apps === null) {
      const cached = yield* db.loadCache(environmentId, "home-dock", "pins");
      return Option.getOrNull(Option.flatMap(cached, decodePins));
    }

    // An empty list also invalidates a remembered shortcut after a restart.
    const pins =
      apps === "denied" ? [] : apps.filter((app) => app.pinned || app.baseTablePins?.length);
    const payload = yield* encodePins(pins);
    yield* db.saveCache(environmentId, "home-dock", "pins", 1, payload);
    return null;
  },
  (effect, environmentId) =>
    // SQLite keeps executing a dispatched write even when its reading atom is interrupted.
    cacheLock(environmentId).withPermit(effect).pipe(Effect.uninterruptible),
);
