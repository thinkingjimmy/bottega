/**
 * [INPUT]: The patched CLI, shared type catalog and theme, server home, available PDF renderers, and feedback authorizer.
 * [OUTPUT]: The owned daemon's authenticated loopback endpoint and a shutdown handle.
 * [POS]: Starts the daemon in Bottega's personal mode with the supported bundled types and managed official template marketplace.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- The foreground daemon is owned by this process.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import { OPEN_ARTIFACT_TYPE_IDS } from "@t3tools/contracts/bottega";
import { BOTTEGA_RADII } from "@t3tools/shared/bottega/theme";
import { BOTTEGA_THEME_COLORS } from "@t3tools/shared/bottega/themeColors";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Schema from "effect/Schema";
import { previewBrowserInstallation } from "../preview/PreviewBrowser.ts";
import { artifactDaemonArgs, artifactPackageRoot, artifactTypeRoot } from "./Runtime.ts";

const readDaemonState = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ pid: Schema.Int, port: Schema.Int, token: Schema.NonEmptyString }),
  ),
);

export interface Daemon {
  readonly origin: string;
  readonly token: string;
  readonly alive: () => boolean;
  readonly close: () => Promise<void>;
}

function alive(child: NodeChildProcess.ChildProcess) {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

function themeColorPair(role: keyof typeof BOTTEGA_THEME_COLORS.light) {
  return `${BOTTEGA_THEME_COLORS.light[role]},${BOTTEGA_THEME_COLORS.dark[role]}`;
}

export async function startDaemon(
  home: string,
  authorizationEnv: Readonly<Record<string, string>>,
): Promise<Daemon> {
  const packageRoot = artifactPackageRoot();
  await NodeFSP.access(NodePath.join(packageRoot, "vendor/bottega-feedback.mjs"));
  await NodeFSP.mkdir(NodePath.join(home, "harnesses"), { recursive: true, mode: 0o700 });
  const typeRoot = await NodeFSP.mkdtemp(NodePath.join(home, "builtin-"));
  try {
    const disabled = NodePath.join(home, "disabled-types");
    await Promise.all([
      ...OPEN_ARTIFACT_TYPE_IDS.map(async (type) => {
        const source = artifactTypeRoot(packageRoot, type);
        await NodeFSP.access(NodePath.join(source, "artifact-type.json"));
        await NodeFSP.symlink(source, NodePath.join(typeRoot, type), "junction");
      }),
      NodeFSP.writeFile(
        NodePath.join(home, "host.json"),
        JSON.stringify({
          schema: 1,
          harness: "bottega",
          title: "Bottega",
          types: {
            builtins: [...OPEN_ARTIFACT_TYPE_IDS],
            thirdParty: "scriptless",
            local: false,
          },
          marketplaces: {
            default: [{ name: "open-artifacts", agentInstall: false }],
            userAdded: false,
            sameSourceOnly: true,
          },
          places: {
            library: "Space in Bottega",
            templates: "Space -> Templates in Bottega",
          },
        }) + "\n",
        { mode: 0o600 },
      ),
      NodeFSP.writeFile(
        NodePath.join(home, "settings.json"),
        JSON.stringify({
          typeRoots: { user: disabled, project: disabled, extra: [] },
          allowedMarketplaces: ["openartifactsai/open-artifacts-templates#main"],
          marketplaces: {
            "open-artifacts": {
              source: {
                source: "github",
                repo: "openartifactsai/open-artifacts-templates",
                ref: "main",
              },
            },
          },
          homeWorkspace: home,
          artifactsDir: ".bottega/artifacts",
          wake: { fallback: "inbox" },
          runtime: { update: "bundled" },
          statistics: false,
        }) + "\n",
        { mode: 0o600 },
      ),
      NodeFSP.writeFile(
        NodePath.join(home, "harnesses/bottega.json"),
        JSON.stringify({
          name: "bottega",
          title: "Bottega",
          agentName: "Agent",
          level: "L3",
          entry: "harness-api",
          wake: ["live", "inbox"],
          open: "app",
        }) + "\n",
        { mode: 0o600 },
      ),
    ]);

    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !key.startsWith("OPEN_ARTIFACT_") && !key.startsWith("OPEN_ARTIFACTS_"),
      ),
    );
    const platform = HostProcess.Platform.defaultValue();
    const browser = previewBrowserInstallation(platform, HostProcess.Architecture.defaultValue());
    const resourcesPath = "resourcesPath" in process ? process.resourcesPath : undefined;
    const packagedPdfWorker =
      platform === "darwin" &&
      process.versions.electron !== undefined &&
      typeof resourcesPath === "string" &&
      (await NodeFSP.access(
        NodePath.join(
          resourcesPath,
          "app.asar",
          "apps",
          "desktop",
          "dist-electron",
          "app",
          "OpenArtifactPdfWorker.cjs",
        ),
      ).then(
        () => true,
        () => false,
      ));
    const child = NodeChildProcess.spawn(process.execPath, artifactDaemonArgs(packageRoot), {
      cwd: home,
      env: {
        ...env,
        ...authorizationEnv,
        ELECTRON_RUN_AS_NODE: "1",
        OPEN_ARTIFACT_BOTTEGA_MANAGED: "1",
        OPEN_ARTIFACT_BOTTEGA_CONTROL_RADIUS: BOTTEGA_RADII["radius-md"],
        OPEN_ARTIFACT_BOTTEGA_INPUT: themeColorPair("input"),
        OPEN_ARTIFACT_BOTTEGA_FOCUS: themeColorPair("focus"),
        OPEN_ARTIFACT_BOTTEGA_PRIMARY: themeColorPair("accent"),
        OPEN_ARTIFACT_BOTTEGA_PRIMARY_FG: themeColorPair("accentForeground"),
        OPEN_ARTIFACT_BOTTEGA_TOOLBAR_FG: themeColorPair("toolbarControlForeground"),
        OPEN_ARTIFACT_BOTTEGA_TOOLBAR_HOVER: themeColorPair("toolbarControlHover"),
        OPEN_ARTIFACT_BOTTEGA_MUTED_ICON: themeColorPair("iconMuted"),
        OPEN_ARTIFACTS_HOME: home,
        OPEN_ARTIFACTS_INSTALLED_TYPES: NodePath.join(home, "installed-types"),
        OPEN_ARTIFACT_BOTTEGA_SPACE_ARTIFACTS_DIR: NodePath.join(
          NodePath.dirname(home),
          "space-artifacts",
        ),
        OPEN_ARTIFACTS_BUILTIN_TYPES: typeRoot,
        OPEN_ARTIFACTS_HARNESS_PROFILES: NodePath.join(home, "harnesses"),
        OPEN_ARTIFACTS_BROWSER: "off",
        OPEN_ARTIFACTS_DOWNLOADS: "browser",
        OPEN_ARTIFACTS_EDITOR_ADDRESSES: "ports",
        OPEN_ARTIFACTS_STATISTICS: "off",
        OPEN_ARTIFACTS_APP_LINKS: "off",
        ...(packagedPdfWorker ? { OPEN_ARTIFACT_BOTTEGA_ELECTRON_PDF: "1" } : {}),
        ...(browser.version === null
          ? {}
          : {
              OPEN_ARTIFACT_BOTTEGA_CHROME: NodePath.join(
                NodePath.dirname(home),
                ...browser.directory,
                browser.version,
                browser.executableName,
              ),
            }),
      },
      stdio: ["pipe", "ignore", "pipe"],
      windowsHide: true,
    });
    child.stdin.on("error", () => undefined);
    const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const close = async () => {
      if (alive(child)) {
        child.kill("SIGTERM");
        const force = setTimeout(() => {
          if (alive(child)) child.kill("SIGKILL");
        }, 3_000);
        try {
          await exited;
        } finally {
          clearTimeout(force);
        }
      }
      await NodeFSP.rm(typeRoot, { recursive: true, force: true });
    };
    try {
      await new Promise<void>((resolve, reject) => {
        const lines = NodeReadline.createInterface({ input: child.stderr });
        const deadline = setTimeout(() => reject(new Error("Daemon did not become ready.")), 8_000);
        child.once("error", reject);
        void exited.then(() => reject(new Error("Daemon exited before it was ready.")));
        lines.on("line", (line) => {
          if (
            line.startsWith("open-artifacts daemon at ") ||
            line.startsWith("open-artifact daemon at ")
          ) {
            resolve();
          }
        });
        lines.once("close", () => clearTimeout(deadline));
        // Keep draining stderr after readiness, since the daemon also logs tool failures there.
        child.stderr.once("end", () => clearTimeout(deadline));
      });
      const state = readDaemonState(
        await NodeFSP.readFile(NodePath.join(home, "daemon.json"), "utf8"),
      );
      if (state.pid !== child.pid || state.port < 1 || state.port > 65535) {
        throw new Error("Daemon state did not match the owned process.");
      }
      return {
        origin: `http://127.0.0.1:${state.port}`,
        token: state.token,
        alive: () => alive(child),
        close,
      };
    } catch (error) {
      await close();
      throw error;
    }
  } catch (error) {
    await NodeFSP.rm(typeRoot, { recursive: true, force: true });
    throw error;
  }
}
