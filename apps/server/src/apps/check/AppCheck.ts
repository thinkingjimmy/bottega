/**
 * [INPUT]: An App working folder, script loading modes, and isolated browser and database workers.
 * [OUTPUT]: App checks and verified publication for the calling thread.
 * [POS]: Owns draft validation and gates the agent's publication on the most recent result.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Copy checks must run against a private snapshot of the working tree.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isStrictSandboxAppManifest,
  type AppCheckResult,
  type AppCheckStep,
  type AppRef,
} from "@t3tools/contracts/bottega";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { ServerConfig } from "../../config.ts";
import { PreviewBrowser } from "../../preview/PreviewBrowser.ts";
import { sandboxDisabled } from "../../preview/PreviewBrowserHost.ts";
import { defaultTimeLimits, makeConnectionWorkers } from "../../projectDb/ConnectionWorker.ts";
import { ProjectDb } from "../../projectDb/ProjectDb.ts";
import { nameKey } from "../../projectDb/worker/SqlPolicy.ts";
import { AppRegistry } from "../AppRegistry.ts";
import { appError, mapAppError } from "../AppPaths.ts";
import { checkManifest, copyWorkingDirectory, workingFingerprint } from "../AppVersions.ts";
import { runCheckPass } from "./fixture.ts";
import {
  inspectHtmlExternalResources,
  inspectHtmlNavigation,
  scriptHasExternalResources,
  scriptNavigatesAway,
  type ScriptSourceType,
} from "./navigation.ts";
import { appCheckReport, type CheckFinding } from "./report.ts";

const isHtml = (name: string) => /\.html?$/i.test(name);

async function staticFindings(
  draft: string,
  options?: { readonly strictNoExternalResources?: boolean },
): Promise<CheckFinding[]> {
  const findings: CheckFinding[] = [];
  const strict = options?.strictNoExternalResources === true;
  const files = (await NodeFSP.readdir(draft, { recursive: true, withFileTypes: true })).filter(
    (file) => file.isFile(),
  );
  const documents = files.filter(({ name }) => isHtml(name));
  const scripts = files.filter(({ name }) => /\.m?js$/i.test(name));
  const scriptModes = new Map<string, Set<ScriptSourceType>>();
  // Collect the document's loading modes before inspecting external script files.
  for (const file of [...documents, ...scripts]) {
    const path = NodePath.join(file.parentPath, file.name);
    const relative = NodePath.relative(draft, path).split(NodePath.sep).join("/");
    const text = await NodeFSP.readFile(path, "utf8");
    if (/\b(?:fetch\s*\(|XMLHttpRequest\b|localStorage\b)/.test(text)) {
      findings.push({
        level: "error",
        message:
          "Use the Bottega SDK for data and storage in place of fetch, XMLHttpRequest, or localStorage.",
        file: relative,
      });
    }
    let navigates: boolean;
    let hasExternalResources = false;
    if (isHtml(relative)) {
      const inspection = inspectHtmlNavigation(text, relative);
      for (const { path: scriptPath, sourceType } of inspection.scripts) {
        const modes = scriptModes.get(scriptPath) ?? new Set<ScriptSourceType>();
        modes.add(sourceType);
        scriptModes.set(scriptPath, modes);
      }
      navigates = inspection.navigates;
      if (strict) hasExternalResources = inspectHtmlExternalResources(text);
    } else {
      navigates = scriptNavigatesAway(text, relative, scriptModes.get(relative));
      if (strict)
        hasExternalResources = scriptHasExternalResources(
          text,
          relative,
          scriptModes.get(relative),
        );
    }
    if (navigates) {
      findings.push({
        level: "error",
        message: "Keep the App inside its frame. Replace page navigation with an internal view.",
        file: relative,
      });
    }
    if (hasExternalResources) {
      findings.push({
        level: "error",
        message:
          "Apps with browser observation must be self-contained and cannot load external scripts, stylesheets, or resources.",
        file: relative,
      });
    }
  }
  return findings;
}

const appKey = ({ projectId, appId }: AppRef) => JSON.stringify([projectId, appId]);

const make = Effect.gen(function* () {
  const registry = yield* AppRegistry;
  const database = yield* ProjectDb;
  const browser = yield* PreviewBrowser;
  const fileSystem = yield* FileSystem.FileSystem;
  const browserServices = yield* Effect.context<
    FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
  >();
  const { staticDir } = yield* ServerConfig;
  const noSandbox = sandboxDisabled(yield* HostProcess.Environment);
  const workers = makeConnectionWorkers();
  const locks = yield* KeyedLock.make<string>();
  const slots = yield* Semaphore.make(2);
  const checked = new Map<string, string>();
  yield* Effect.addFinalizer(() => Effect.promise(() => workers.closeAll()).pipe(Effect.asVoid));

  const run = Effect.fn("AppCheck.run")(function* (
    ref: AppRef,
    steps: readonly AppCheckStep[],
    saveFingerprint: (fingerprint: string) => void,
  ) {
    const { path, project } = yield* registry.working(ref);
    const temporary = yield* Effect.acquireRelease(
      fileSystem.makeTempDirectory({ prefix: "bottega-app-check-" }),
      (directory) => fileSystem.remove(directory, { recursive: true }).pipe(Effect.ignore),
    );
    const draft = NodePath.join(temporary, "draft");
    yield* Effect.tryPromise({ try: () => copyWorkingDirectory(path, draft), catch: mapAppError });
    const manifest = yield* Effect.tryPromise({
      try: () => checkManifest(draft, ref.appId),
      catch: mapAppError,
    });
    const findings = yield* Effect.tryPromise({
      try: () =>
        staticFindings(draft, {
          strictNoExternalResources: isStrictSandboxAppManifest(manifest),
        }),
      catch: mapAppError,
    });
    const tables = yield* database.tables({ projectId: ref.projectId });
    const dbNames = new Set(tables.map(({ name }) => nameKey(name)));
    for (const table of manifest.tables) {
      if (!dbNames.has(nameKey(table))) {
        findings.push({
          level: "error",
          message: "The project has no table named " + table + ".",
          file: "app.json",
        });
      }
    }
    const shots: AppCheckResult["shots"][number][] = [];
    const preflight = appCheckReport(findings, shots);
    if (!preflight.ok) return preflight;
    const executable = yield* browser.executable;
    for (const empty of [true, false]) {
      const result = yield* Effect.gen(function* () {
        const connection = yield* Effect.acquireRelease(
          Effect.tryPromise({
            try: () =>
              workers.open(
                {
                  directory: NodePath.join(project.workspaceRoot, ".bottega"),
                  empty,
                },
                defaultTimeLimits.migrate,
              ),
            catch: () => appError("Could not make an isolated project database copy."),
          }),
          (connection) => Effect.promise(() => connection.close()),
        );
        return yield* runCheckPass({
          ref,
          draft,
          workspace: project.workspaceRoot,
          staticDir,
          manifest,
          connection,
          executable,
          noSandbox,
          empty,
          steps,
          findings,
        }).pipe(Effect.scoped, Effect.provideContext(browserServices));
      }).pipe(
        Effect.scoped,
        Effect.catch((error) => {
          findings.push({ level: "error", message: error.message });
          return Effect.succeed([]);
        }),
      );
      shots.push(...result);
    }
    const result = appCheckReport(findings, shots);
    if (result.ok) {
      const fingerprint = yield* Effect.tryPromise({
        try: () => workingFingerprint(draft),
        catch: mapAppError,
      });
      saveFingerprint(fingerprint);
    }
    return result;
  }, Effect.scoped);

  const check = Effect.fn("AppCheck.check")(function* (
    ref: AppRef,
    steps: readonly AppCheckStep[],
  ) {
    const key = appKey(ref);
    return yield* locks.withLock(
      key,
      Effect.suspend(() => {
        checked.delete(key);
        return slots
          .withPermits(1)(
            run(ref, steps, (fingerprint) => {
              if (checked.size >= 256) {
                const oldest = checked.keys().next().value;
                if (oldest !== undefined) checked.delete(oldest);
              }
              checked.set(key, fingerprint);
            }),
          )
          .pipe(
            Effect.catch((cause) =>
              Effect.succeed(appCheckReport([{ level: "error", message: cause.message }], [])),
            ),
          );
      }),
    );
  });

  const publish = Effect.fn("AppCheck.publish")(function* (ref: AppRef, source: ThreadId) {
    const key = appKey(ref);
    return yield* locks.withLock(
      key,
      Effect.suspend(() => {
        const fingerprint = checked.get(key);
        if (!fingerprint)
          return Effect.fail(appError("Run a successful App check before publishing."));
        return registry.publishChecked(ref, fingerprint, source);
      }),
    );
  });

  return { check, publish };
});

export class AppCheck extends Context.Service<AppCheck, Effect.Success<typeof make>>()(
  "bottega/apps/check/AppCheck",
) {}

export const layer = Layer.effect(AppCheck, make);
