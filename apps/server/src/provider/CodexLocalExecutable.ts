/**
 * [INPUT]: The provider environment, Codex home, and installed CLI launchers.
 * [OUTPUT]: A working fallback for the default Codex command, if available.
 * [POS]: Used by CodexDriver before it builds the provider's launch settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import { providerProbeEnvironment } from "@t3tools/provider-core/server/snapshotProbe";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath, resolveCommandPaths } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { probeCodexCliVersion } from "./CodexProvider.ts";

const CHATGPT_CODEX_LAUNCHER = "ChatGPT.app/Contents/Resources/codex-cli/bin/codex";

export const resolveDefaultCodexBinary = Effect.fn("CodexLocalExecutable.resolveDefault")(
  function* (input: { readonly environment: NodeJS.ProcessEnv; readonly homePath: string }) {
    const environment = providerProbeEnvironment(input.environment);
    const path = yield* Path.Path;
    const onPath = yield* resolveCommandPaths("codex", { env: environment, until: () => false });
    const candidates = new Set(onPath);
    if ((yield* HostProcess.Platform) === "darwin") {
      const home = yield* HostProcess.HomeDirectory;
      for (const applications of ["/Applications", path.join(home, "Applications")]) {
        const bundled = yield* resolveCommandPath(path.join(applications, CHATGPT_CODEX_LAUNCHER));
        if (bundled !== null) candidates.add(bundled);
      }
    }
    if (onPath.length === 1 && candidates.size === 1) return "codex";

    const cwd = yield* HostProcess.WorkingDirectory;
    for (const candidate of candidates) {
      const binaryPath = path.resolve(candidate);
      const version = yield* probeCodexCliVersion({
        binaryPath,
        cwd,
        environment,
        homePath: input.homePath,
      });
      if (version !== null) return candidate === onPath[0] ? "codex" : binaryPath;
    }
    return "codex";
  },
  Effect.timeoutOption("5 seconds"),
  Effect.map(Option.getOrElse(() => "codex")),
);
