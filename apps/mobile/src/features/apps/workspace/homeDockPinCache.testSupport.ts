/**
 * [INPUT]: The mobile database test suite's in-memory SQLite connection.
 * [OUTPUT]: Checks the stored shortcut metadata and ordering of access revocation.
 * [POS]: Dock-specific coverage for the shared native cache fixture.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect } from "@effect/vitest";
import { BOTTEGA_BASE_APP_ID, EnvironmentId, ProjectId } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import * as MobileDatabase from "../../../persistence/mobile-database";
import { syncHomeDockPins } from "./homeDockPinCache";

export const checkHomeDockPinCache = Effect.gen(function* () {
  const db = yield* MobileDatabase.make;
  const id = EnvironmentId.make("test-host");
  const base = {
    projectId: ProjectId.make("finance"),
    projectName: "Finance",
    appId: BOTTEGA_BASE_APP_ID,
    builtIn: true,
    name: "Base",
    description: "",
    icon: "table-2",
    pinned: false,
  };
  const apps = [
    {
      ...base,
      baseTablePins: ["Expenses"],
      baseTables: [{ name: "Private", description: "", pinned: false }],
    },
    { ...base, appId: "notes", name: "Hidden", builtIn: false },
  ];
  const usingDb = Effect.provideService(MobileDatabase.MobileDatabase, db);
  yield* syncHomeDockPins(id, apps).pipe(usingDb);
  const [payload] = yield* db.listCache("home-dock");
  expect(payload).not.toContain("Private");
  expect(payload).not.toContain("Hidden");
  expect(yield* syncHomeDockPins(id, null).pipe(usingDb)).toMatchObject([
    { baseTablePins: ["Expenses"] },
  ]);
  expect(yield* syncHomeDockPins(EnvironmentId.make("other-host"), null).pipe(usingDb)).toBeNull();

  // Hold the previous save open until a newer denial has started.
  const release = yield* Deferred.make<void>();
  const saving = yield* syncHomeDockPins(id, apps).pipe(
    Effect.provideService(MobileDatabase.MobileDatabase, {
      ...db,
      saveCache: (...args) => Deferred.await(release).pipe(Effect.andThen(db.saveCache(...args))),
    }),
    Effect.forkChild({ startImmediately: true }),
  );
  const denying = yield* syncHomeDockPins(id, "denied").pipe(
    usingDb,
    Effect.forkChild({ startImmediately: true }),
  );
  yield* Deferred.succeed(release, undefined);
  yield* Fiber.join(saving);
  yield* Fiber.join(denying);
  expect(yield* syncHomeDockPins(id, null).pipe(usingDb)).toEqual([]);
});
