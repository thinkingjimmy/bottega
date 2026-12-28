/**
 * [INPUT]: An offline ZIP, its host policy, local browser and synthetic interaction steps.
 * [OUTPUT]: The same two-pass check report as an authored project App.
 * [POS]: Offline release checks only. The installer never runs submitted code.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Extract only the verifier's immutable files into a private root.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppCheckStep, AppCheckResult } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { verifyInstalledAppArchive } from "../../bottega/installedApps/BundleVerifier.ts";
import type { OfficialAppAllowlistEntry } from "../../bottega/installedApps/OfficialAppAllowlist.ts";
import { defaultTimeLimits, makeConnectionWorkers } from "../../projectDb/ConnectionWorker.ts";
import { appError, mapAppError } from "../AppPaths.ts";
import { runCheckPass } from "./fixture.ts";
import { appCheckReport, type CheckFinding } from "./report.ts";

export const checkProjectArchive = Effect.fn("AppCheck.archive")(function* (input: {
  archiveBytes: Buffer;
  allowlistEntry: OfficialAppAllowlistEntry;
  executable: string;
  noSandbox: boolean;
  steps: readonly AppCheckStep[];
}) {
  if (!input.allowlistEntry.project) return yield* appError("A project package is required.");
  const { manifest, files } = yield* Effect.tryPromise({
    try: () => verifyInstalledAppArchive(input),
    catch: mapAppError,
  });
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-package-check-" });
  const draft = NodePath.join(root, "draft");
  yield* Effect.tryPromise({
    try: async () => {
      for (const [name, content] of files) {
        const path = NodePath.join(draft, name);
        await NodeFSP.mkdir(NodePath.dirname(path), { recursive: true });
        await NodeFSP.writeFile(path, content, { flag: "wx" });
      }
    },
    catch: mapAppError,
  });
  const workers = makeConnectionWorkers();
  yield* Effect.addFinalizer(() => Effect.promise(() => workers.closeAll()).pipe(Effect.asVoid));
  const findings: CheckFinding[] = [];
  const shots: AppCheckResult["shots"][number][] = [];
  for (const empty of [true, false]) {
    const pass = yield* Effect.gen(function* () {
      const directory = NodePath.join(root, empty ? "read" : "write");
      yield* fs.makeDirectory(directory);
      const connection = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () => workers.open({ directory, empty: true }, defaultTimeLimits.migrate),
          catch: mapAppError,
        }),
        (worker) => Effect.promise(() => worker.close()),
      );
      return yield* runCheckPass({
        ref: { projectId: ProjectId.make("synthetic-project"), appId: manifest.id },
        installed: input.allowlistEntry,
        manifest,
        draft,
        workspace: directory,
        empty,
        connection,
        findings,
        steps: input.steps,
        executable: input.executable,
        noSandbox: input.noSandbox,
      });
    }).pipe(Effect.scoped);
    shots.push(...pass);
  }
  return appCheckReport(findings, shots);
}, Effect.scoped);
