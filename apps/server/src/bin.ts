// @effect-diagnostics nodeBuiltinImport:off -- The service launcher starts before the CLI runtime.
import * as NodeModule from "node:module";
import * as NodeSea from "node:sea";
import * as NodeURL from "node:url";

import { isEntrypoint } from "./entrypoint.ts";
// bottega: CLI archives use their embedded runtime for Open Artifact workers.
import { runPackagedArtifactWorker } from "./openArtifact/Runtime.ts";

// bottega: The CLI and artifact worker both need Node's filesystem module loader in SEA.
function loadExecutableModule<T>(source: Uint8Array | string): T {
  // Keep the executable's module URL so the CLI finds the web client and native packages beside it.
  const require = NodeModule.createRequire(import.meta.url);
  // require() resolves links in the executable path, such as a Windows junction.
  const cliUrl = NodeURL.pathToFileURL(require.resolve(process.execPath)).href;
  const hook = NodeModule.registerHooks({
    load(url, context, next) {
      if (url !== cliUrl) return next(url, context);
      return {
        format: "module",
        source,
        shortCircuit: true,
      };
    },
  });
  try {
    return require(process.execPath) as T;
  } finally {
    hook.deregister();
  }
}

// Loads the CLI outside the launcher's module graph. Packaged builds embed it as a raw asset.
async function loadCliMain(): Promise<typeof import("./binMain.ts")> {
  if (!NodeSea.isSea()) return import("./binMain.ts");
  return loadExecutableModule(new Uint8Array(NodeSea.getRawAsset("binMain.mjs")));
}

// bottega: The shipped daemon uses top-level await and needs an ESM import from disk.
function importArtifactWorker(url: string) {
  return loadExecutableModule<{ load: (url: string) => Promise<unknown> }>(
    "export const load = (url) => import(url);",
  ).load(url);
}

function ignoreOutputError(): void {}

if (
  isEntrypoint({
    moduleUrl: import.meta.url,
    entryPath: process.argv[1],
    runtimeMain: import.meta.main,
  })
) {
  // Logs go to stdout and stderr, which may be a closed desktop launcher pipe or a log file on
  // a full disk. Node emits a failed write as an unhandled stream error that crashes the process
  // and skips shutdown, so drop the line instead.
  process.stdout.on("error", ignoreOutputError);
  process.stderr.on("error", ignoreOutputError);

  // The launcher owns shutdown until its child exits, so it bypasses the Effect CLI runtime.
  // A service unit passes nothing, or on Windows the launcher's own flags; help and anything
  // else go through the full CLI.
  const launcher =
    process.argv[2] === "__service-launcher" ? await import("./cli/serviceLauncher.ts") : undefined;
  const launcherOptions = launcher?.parseServiceLauncherArgs(process.argv.slice(3));
  // bottega: A packaged CLI starts SQLite children through the same executable.
  if (process.argv[2] === "__project-db-worker" && process.send) {
    const { runConnectionWorker } = await import("./projectDb/worker/Host.ts");
    runConnectionWorker();
  } else if (launcher !== undefined && launcherOptions !== undefined) {
    await launcher.runServiceLauncherCli(launcherOptions);
  } else if (process.argv[2] === "__process-launcher") {
    // Single executables host the launcher here; other builds run it with `node -e`.
    const { run } = await import("@effect/platform-node-shared/NodeChildProcessProxy");
    run();
    // bottega: The daemon and Design server have their own entry points.
  } else if (!(await runPackagedArtifactWorker(importArtifactWorker))) {
    const { runCliCommand } = await loadCliMain();
    await runCliCommand();
  }
}
