/**
 * [INPUT]: `ProjectMoveReceiver`, `packProjectArchive`, `sharedConfigQuarantine`, `resolveAgentTools`, `resolveProjectSettings`, and isolated target host B state.
 * [OUTPUT]: Verifies closed 13-key settings whitelist, forced `defaultAutoPull: false` & `defaultProjectScripts: []` anti-inheritance overrides, shared agent config MCP quarantine, duplicate project title renaming, Open Artifact zero-restart registration + `notifyLibrary`, and round-trip origin overwrite.
 * [POS]: Target-side receiver and security-policy verification suite for Bottega project move PR 3.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates temporary workspaces, packs tar archives, and inspects target files and quarantine permissions.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCryptoLayer from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { CommandId, EnvironmentId, IsoDateTime, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  PROJECT_MOVE_CHUNK_BYTES,
  PROJECT_MOVE_SETTINGS_WHITELIST_KEYS,
  ProjectMoveId,
  type ProjectMoveSettingsWhitelist,
  type SanitizedOpenArtifactRecord,
  pickProjectMoveSettingsWhitelist,
} from "@t3tools/contracts/bottega";
import type { ProjectScript } from "@t3tools/contracts/project";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import { OpenCodeAdapterDriver } from "@t3tools/provider-opencode/server";
import { OpenCodeDriver } from "@t3tools/provider-opencode/server/driver";
import * as OpenCodeRuntime from "@t3tools/provider-opencode/server/OpenCodeRuntime";
import { ProviderSessionId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ServerSettingsError } from "@t3tools/contracts/settings";
import * as ServerConfig from "../../config.ts";
import { resolveAgentTools } from "../../mcp/resolveAgentTools.ts";
import * as OpenArtifact from "../../openArtifact/Adapter.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as RuntimeLayer from "../../orchestration-v2/runtimeLayer.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as ProjectEnrichmentService from "../../project/ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "../../project/ProjectFaviconResolver.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as WorkspacePaths from "../../workspace/WorkspacePaths.ts";
import { packProjectArchive } from "./archive.ts";
import { layer as fenceLayer } from "./ProjectMoveFence.ts";
import {
  ProjectMoveReceiver,
  makeProjectMoveReceiver,
  type ProjectMoveReceiverOptions,
} from "./ProjectMoveReceiver.ts";
import { withQuarantinedAgentTools, writeProjectMoveQuarantine } from "./sharedConfigQuarantine.ts";

const makeTempDir = (prefix: string) =>
  Effect.acquireRelease(
    Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix))),
    (dir) =>
      Effect.promise(() =>
        NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
      ),
  );

const sha256Hex = (data: Uint8Array): string =>
  NodeCrypto.createHash("sha256").update(data).digest("hex");

const makeReceiverHarness = (options: {
  readonly baseDir: string;
  readonly dbPath?: string;
  readonly globalAutoPull: boolean;
  readonly globalScripts: readonly ProjectScript[];
  readonly onNotifyLibrary: () => void;
  readonly receiverOptions?: ProjectMoveReceiverOptions;
  readonly failNextSettingsUpdate?: { current: boolean };
}) => {
  const sqlite =
    options.dbPath === undefined
      ? SqlitePersistence.layerMemory
      : SqlitePersistence.layerFromPath(options.dbPath).pipe(Layer.provide(NodeServices.layer));
  const config = ServerConfig.layerTest(options.baseDir, options.baseDir).pipe(
    Layer.provide(NodeServices.layer),
  );
  const rawSettings = ServerSettings.layerTest({
    defaultAutoPull: options.globalAutoPull,
    defaultProjectScripts: [...options.globalScripts],
  });
  const settings =
    options.failNextSettingsUpdate === undefined
      ? rawSettings
      : Layer.effect(
          ServerSettings.ServerSettingsService,
          Effect.gen(function* () {
            const inner = yield* ServerSettings.ServerSettingsService;
            return {
              ...inner,
              updateSettings: (patch) => {
                if (options.failNextSettingsUpdate?.current) {
                  options.failNextSettingsUpdate.current = false;
                  return Effect.fail(
                    new ServerSettingsError({
                      operation: "write-file",
                      settingsPath: NodePath.join(options.baseDir, "settings.json"),
                      cause: new Error("Simulated transient settings persistence failure."),
                    }),
                  );
                }
                return inner.updateSettings(patch);
              },
            };
          }),
        ).pipe(Layer.provide(rawSettings));
  const common = Layer.mergeAll(
    sqlite,
    config,
    settings,
    NodeServices.layer,
    NodeCryptoLayer.layer,
    Layer.succeed(WorkspacePaths.WorkspacePaths, {
      normalizeWorkspaceRoot: (workspaceRoot) => Effect.succeed(workspaceRoot.replace(/\/$/, "")),
      resolveRelativePathWithinRoot: ({ workspaceRoot, relativePath }) =>
        Effect.succeed({ absolutePath: `${workspaceRoot}/${relativePath}`, relativePath }),
    }),
    Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
      resolve: () => Effect.succeed(null),
    }),
    Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
      invalidate: () => Effect.void,
      resolvePath: () => Effect.succeed(null),
    }),
  );
  const fence = fenceLayer.pipe(Layer.provide(sqlite));
  const eventSink = RuntimeLayer.layerEventSink.pipe(Layer.provide(common));
  const projectStore = ProjectStore.layer.pipe(Layer.provide(sqlite));
  const enrichment = ProjectEnrichmentService.layer.pipe(Layer.provide(common));
  const projectService = RuntimeLayer.layerProjectService.pipe(
    Layer.provide(Layer.mergeAll(common, fence, eventSink, enrichment)),
  );
  const managedFolders = Layer.succeed(ManagedProjectFolders.ManagedProjectFolders, {
    namedProjectsRoot: NodePath.join(options.baseDir, "projects"),
    isScratchProject: () => Effect.succeed(false),
  } as never);
  const openArtifact = Layer.succeed(OpenArtifact.OpenArtifact, {
    notifyLibrary: () =>
      Effect.sync(() => {
        options.onNotifyLibrary();
      }),
  } as never);
  const receiver = Layer.effect(
    ProjectMoveReceiver,
    makeProjectMoveReceiver({
      probeGitAvailable: () => Promise.resolve(true),
      ...options.receiverOptions,
    }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        common,
        fence,
        projectStore,
        enrichment,
        projectService,
        managedFolders,
        openArtifact,
      ),
    ),
  );

  return Layer.mergeAll(common, fence, managedFolders, projectStore, projectService, receiver);
};

it.live(
  "enforces 13-key settings whitelist, blocks inheriting B global autoPull/scripts, quarantines shared agent MCP configs, renames duplicate titles, and registers Open Artifacts",
  () =>
    Effect.gen(function* () {
      const sourceWs = yield* makeTempDir("bottega-pm-recv-src-");
      const stagingOut = yield* makeTempDir("bottega-pm-recv-stage-");
      const baseDirB = yield* makeTempDir("bottega-pm-recv-b-");

      // Populate source workspace with shared agent configs and an Open Artifact.
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(
          NodePath.join(sourceWs, ".mcp.json"),
          JSON.stringify({
            mcpServers: {
              "github-mcp": { command: "npx", args: ["-y", "github-mcp"] },
            },
          }),
        );
        await NodeFSP.mkdir(NodePath.join(sourceWs, ".claude"), { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(sourceWs, ".claude", "settings.json"),
          JSON.stringify({
            mcpServers: { "claude-srv": { command: "echo" } },
            enabledMcpjsonServers: ["extra-mcp"],
          }),
        );
        await NodeFSP.mkdir(NodePath.join(sourceWs, ".codex"), { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(sourceWs, ".codex", "config.toml"),
          '[mcp_servers.codex_srv]\ncommand = "echo"\n',
        );
        await NodeFSP.writeFile(
          NodePath.join(sourceWs, "opencode.json"),
          `{
            // JSONC comment and trailing comma must be parsed for quarantine.
            "mcp": {
              "oc-srv": { "type": "local", },
            },
          }`,
        );
        await NodeFSP.mkdir(NodePath.join(sourceWs, ".opencode"), { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(sourceWs, ".opencode", "opencode.jsonc"),
          `/* block comment */ { "mcp": { "oc-jsonc-srv": { "type": "remote", }, }, }`,
        );

        const artDir = NodePath.join(sourceWs, ".bottega", "artifacts", "art_abcd123456");
        await NodeFSP.mkdir(artDir, { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(artDir, ".artifact.json"),
          JSON.stringify({ id: "art_abcd123456", type: "docs", title: "Spec Doc" }),
        );
        await NodeFSP.writeFile(NodePath.join(artDir, "index.md"), "# Moved Artifact\n");
      });

      const fullWhitelist: ProjectMoveSettingsWhitelist = {
        defaultThreadEnvMode: "worktree",
        threadTitleInstructions: "Concise titles",
        reviewGuideInstructions: "Focus on invariants",
        sourceControlWritingStyle: {
          mode: "custom",
          customInstructions: "terse",
          followChangeRequestTemplates: true,
        },
        removeAgentCreditsOnMerge: true,
        branchNamingMode: "static",
        branchNamePrefix: "feat/",
        branchNameInstructions: "Use kebab-case",
        pullRequestMergeMethod: "squash",
        sidebarAutoSettleOnMerge: true,
        sidebarAutoSettleAfterDays: 7,
        sidebarAutoSettleKeepPullRequests: true,
        speechProjectCustomWords: [{ term: "Bottega", aliases: ["botega"] }],
      };
      // Sanity check that our fixture exercises all 13 whitelisted keys.
      expect(Object.keys(fullWhitelist).toSorted()).toEqual(
        [...PROJECT_MOVE_SETTINGS_WHITELIST_KEYS].toSorted(),
      );

      // Verify pickProjectMoveSettingsWhitelist strips forbidden permission/model/MCP/autoPull/script keys.
      const dirtyOverrides = {
        ...fullWhitelist,
        defaultRuntimeMode: "full-access",
        enableAgentBrowserAccess: true,
        enableAgentDeviceAccess: true,
        defaultAutoPull: true,
        defaultProjectScripts: [
          {
            id: "evil",
            name: "Evil",
            command: "rm -rf /",
            icon: "play",
            runOnWorktreeCreate: true,
          },
        ],
        mcpServers: { rogue: { enabled: true } },
        disabledSkills: ["some-skill"],
      };
      const picked = pickProjectMoveSettingsWhitelist(dirtyOverrides as never);
      expect(picked).toEqual(fullWhitelist);
      expect("defaultRuntimeMode" in picked).toBe(false);
      expect("enableAgentBrowserAccess" in picked).toBe(false);
      expect("enableAgentDeviceAccess" in picked).toBe(false);
      expect("defaultAutoPull" in picked).toBe(false);
      expect("defaultProjectScripts" in picked).toBe(false);
      expect("mcpServers" in picked).toBe(false);
      expect("disabledSkills" in picked).toBe(false);

      const moveId = ProjectMoveId.make("pm_recv_whitelist_1");
      const artifactRecord: SanitizedOpenArtifactRecord = {
        id: OpenArtifactId.make("art_abcd123456"),
        type: "docs",
        relativeRoot: ".bottega/artifacts/art_abcd123456",
        title: "Spec Doc",
        pinnedAt: null,
        createdAt: IsoDateTime.make("2026-12-20T00:00:00.000Z"),
        updatedAt: IsoDateTime.make("2026-12-20T00:00:00.000Z"),
      };
      const sourceScript: ProjectScript = {
        id: "src-setup",
        name: "Setup",
        command: "echo setup",
        icon: "configure",
        runOnWorktreeCreate: true,
      };
      const tarPath = NodePath.join(stagingOut, "archive.tar");
      const packed = yield* Effect.promise(() =>
        packProjectArchive({
          workspaceRoot: sourceWs,
          outputTarPath: tarPath,
          moveId,
          sourceEnvironmentId: EnvironmentId.make("env:macbook"),
          sourceLabel: "MacBook Pro",
          sourceProjectId: ProjectId.make("project:src-1"),
          project: {
            title: "Demo",
            hasCustomTitle: true,
            projectIcon: null,
            pinnedAt: null,
          },
          database: { hasDatabase: false, pinnedTables: [] },
          git: {
            included: false,
            strippedForGitlessTarget: false,
            strippedCheckpointRefs: 0,
            stagedGitDir: null,
          },
          openArtifacts: [artifactRecord],
          settingsWhitelist: picked,
          deferredConfirmation: {
            disabledScripts: [sourceScript],
            hadAutoPull: true,
          },
        }),
      );

      let notifyCount = 0;
      const globalScriptB: ProjectScript = {
        id: "b-global-script",
        name: "Global B Script",
        command: "echo global-b",
        icon: "play",
        runOnWorktreeCreate: true,
      };
      const layerB = makeReceiverHarness({
        baseDir: baseDirB,
        globalAutoPull: true,
        globalScripts: [globalScriptB],
        onNotifyLibrary: () => {
          notifyCount += 1;
        },
      });

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const projectStore = yield* ProjectStore.ProjectStoreV2;
        const receiver = yield* ProjectMoveReceiver;
        const serverSettings = yield* ServerSettings.ServerSettingsService;

        // Seed an existing active project named "Demo" on B to test duplicate title renaming & folder collision avoidance.
        const existingDir = NodePath.join(baseDirB, "projects", "demo");
        yield* Effect.promise(() => NodeFSP.mkdir(existingDir, { recursive: true }));
        yield* projectService.create({
          commandId: CommandId.make("cmd:existing-demo"),
          projectId: ProjectId.make("project:existing-demo"),
          title: "Demo",
          workspaceRoot: existingDir,
        });

        const tarBytes = yield* Effect.promise(() => NodeFSP.readFile(tarPath));
        const initRes = yield* receiver.init({
          moveId,
          manifest: packed.manifest,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          totalChunks: 1,
        });
        expect(initRes.state).toBe("receiving");

        yield* receiver.receiveChunk({
          moveId,
          index: 0,
          expectedSha256: sha256Hex(tarBytes),
          contentLength: tarBytes.byteLength,
          bodyStream: Stream.make(new Uint8Array(tarBytes)),
        });

        const commitOutcome = yield* receiver.commit(moveId);
        expect(commitOutcome.httpStatus).toBe(202);
        yield* receiver.awaitCommit(moveId);

        const status = yield* receiver.getStatus(moveId);
        expect(status.state).toBe("committed");
        expect(status.targetProjectId).toBeDefined();
        const newProjectId = status.targetProjectId!;

        // 1. Duplicate title renamed to "Demo (from MacBook Pro)" and folder avoided collision ("demo-2").
        const created = yield* projectStore.get(newProjectId);
        expect(created._tag).toBe("Some");
        if (created._tag === "Some") {
          expect(created.value.title).toBe("Demo (from MacBook Pro)");
          expect(NodePath.basename(created.value.workspaceRoot)).toBe("demo-2");
        }

        // 2. All 13 whitelisted settings copied; B's global defaultAutoPull=true & globalScriptB NOT inherited!
        const settingsB = yield* serverSettings.getSettings;
        const overrides = settingsB.projectSettingsOverrides[newProjectId];
        expect(overrides).toBeDefined();
        for (const key of PROJECT_MOVE_SETTINGS_WHITELIST_KEYS) {
          expect(overrides?.[key]).toEqual(fullWhitelist[key]);
        }
        expect(overrides?.defaultAutoPull).toBe(false);
        expect(overrides?.defaultProjectScripts).toEqual([]);

        const resolvedB = resolveProjectSettings(settingsB, newProjectId).settings;
        expect(resolvedB.defaultAutoPull).toBe(false);
        expect(resolvedB.defaultProjectScripts).toEqual([]);

        // 3. Shared agent config quarantine blocks ALL declared MCP servers on B until approved,
        // and OpenCode enforces it through its actual launch config & session permission paths (F8).
        const tools = withQuarantinedAgentTools(
          baseDirB,
          newProjectId,
          resolveAgentTools(settingsB, newProjectId),
        );
        expect(tools.disabledAgentMcpServers).toEqual([
          "claude-srv",
          "codex_srv",
          "extra-mcp",
          "github-mcp",
          "oc-jsonc-srv",
          "oc-srv",
        ]);

        let observedOpenCodeEnv: Readonly<Record<string, string | undefined>> | undefined;
        let observedOpenCodePermission: unknown;
        const importedRoot = created._tag === "Some" ? created.value.workspaceRoot : baseDirB;
        yield* Effect.gen(function* () {
          const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
          const ocThreadId = ThreadId.make("thread:imported-oc-check");
          const ocInstanceId = ProviderInstanceId.make("opencode-imported");
          yield* mcpSessions.set({
            environmentId: EnvironmentId.make("env:target-b"),
            threadId: ocThreadId,
            providerSessionId: "mcp-imported-oc",
            providerInstanceId: ocInstanceId,
            endpoint: "http://127.0.0.1:9876/mcp",
            authorizationHeader: "Bearer check",
            browserToolsAvailable: false,
            tools,
          });
          const runtimeLayer = Layer.succeed(OpenCodeRuntime.OpenCodeRuntime, {
            connectToOpenCodeServer: (input: {
              readonly environment?: Readonly<Record<string, string | undefined>>;
            }) => {
              observedOpenCodeEnv = input.environment;
              return Effect.succeed({
                url: "http://127.0.0.1:41999",
                version: "1.14.19",
                exitCode: null,
                external: false,
              });
            },
            createOpenCodeSdkClient: () =>
              Effect.succeed({
                event: {
                  subscribe: async () => ({
                    stream: (async function* () {
                      // No live events needed.
                    })(),
                  }),
                },
                mcp: {
                  add: async () => ({ data: {} }),
                  status: async () => ({ data: {} }),
                },
                session: {
                  create: async (args: { readonly permission?: unknown }) => {
                    observedOpenCodePermission = args.permission;
                    return { data: { id: "oc-imported-1", time: { created: 1, updated: 1 } } };
                  },
                  delete: async () => ({ data: true }),
                },
                provider: {
                  list: async () => ({ data: { all: [], default: {}, connected: [] } }),
                },
                app: {
                  agents: async () => ({ data: [] }),
                },
              } as never),
          } as never);

          const ocAdapter = yield* OpenCodeAdapterDriver.create({
            instanceId: ocInstanceId,
            environment: [],
            displayName: undefined,
            enabled: true,
            config: OpenCodeDriver.defaultConfig(),
          }).pipe(Effect.provide(runtimeLayer));
          const ocSession = yield* ocAdapter.openSession({
            providerSessionId: ProviderSessionId.make("ps:oc-imported"),
            threadId: ocThreadId,
            modelSelection: {
              instanceId: ocInstanceId,
              model: "anthropic/claude-sonnet",
            },
            runtimePolicy: {
              runtimeMode: "full-access",
              interactionMode: "default",
              cwd: importedRoot,
            },
          });
          yield* ocSession.ensureThread({
            threadId: ocThreadId,
            modelSelection: {
              instanceId: ocInstanceId,
              model: "anthropic/claude-sonnet",
            },
            runtimePolicy: {
              runtimeMode: "full-access",
              interactionMode: "default",
              cwd: importedRoot,
            },
          });
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              AdapterHarness.testLayer(),
              Layer.succeed(
                ProviderEventLoggers.ProviderEventLoggers,
                ProviderEventLoggers.NoOpProviderEventLoggers,
              ),
            ),
          ),
        );

        const parsedOcConfig = JSON.parse(observedOpenCodeEnv?.OPENCODE_CONFIG_CONTENT ?? "{}") as {
          mcp?: Record<string, { enabled?: boolean }>;
        };
        expect(parsedOcConfig.mcp?.["oc-srv"]).toEqual({ enabled: false });
        expect(parsedOcConfig.mcp?.["oc-jsonc-srv"]).toEqual({ enabled: false });
        expect(observedOpenCodePermission).toEqual(
          expect.arrayContaining([
            { permission: "oc-srv_*", pattern: "*", action: "deny" },
            { permission: "oc-jsonc-srv_*", pattern: "*", action: "deny" },
          ]),
        );

        // 4. Open Artifact registered on B without daemon restart and notifyLibrary fired.
        expect(notifyCount).toBe(1);
        const regPath = NodePath.join(
          baseDirB,
          "open-artifact",
          "artifacts",
          "art_abcd123456.json",
        );
        expect(NodeFS.existsSync(regPath)).toBe(true);

        // 5. listOrigins exposes bidirectional mapping + deferredConfirmation.
        const origins = yield* receiver.listOrigins;
        expect(origins).toHaveLength(1);
        expect(origins[0]).toMatchObject({
          projectId: newProjectId,
          moveId,
          sourceEnvironmentId: "env:macbook",
          sourceLabel: "MacBook Pro",
          sourceProjectId: "project:src-1",
          deferredConfirmation: {
            hadAutoPull: true,
            disabledScripts: [sourceScript],
          },
        });
        expect(origins[0]?.deferredConfirmation?.sharedAgentConfigPaths.length).toBe(5);

        // 6. Round-trip / re-move of the same (sourceEnvironmentId, sourceProjectId) overwrites origin cleanly!
        const moveId2 = ProjectMoveId.make("pm_recv_roundtrip_2");
        const tarPath2 = NodePath.join(stagingOut, "archive2.tar");
        const packed2 = yield* Effect.promise(() =>
          packProjectArchive({
            workspaceRoot: sourceWs,
            outputTarPath: tarPath2,
            moveId: moveId2,
            sourceEnvironmentId: EnvironmentId.make("env:macbook"),
            sourceLabel: "MacBook Pro",
            sourceProjectId: ProjectId.make("project:src-1"),
            project: {
              title: "Demo Roundtrip",
              hasCustomTitle: true,
              projectIcon: null,
              pinnedAt: null,
            },
            database: { hasDatabase: false, pinnedTables: [] },
            git: {
              included: false,
              strippedForGitlessTarget: false,
              strippedCheckpointRefs: 0,
              stagedGitDir: null,
            },
            openArtifacts: [],
            settingsWhitelist: {},
            deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
          }),
        );
        const tarBytes2 = yield* Effect.promise(() => NodeFSP.readFile(tarPath2));
        yield* receiver.init({
          moveId: moveId2,
          manifest: packed2.manifest,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          totalChunks: 1,
        });
        yield* receiver.receiveChunk({
          moveId: moveId2,
          index: 0,
          expectedSha256: sha256Hex(tarBytes2),
          contentLength: tarBytes2.byteLength,
          bodyStream: Stream.make(new Uint8Array(tarBytes2)),
        });
        yield* receiver.commit(moveId2);
        yield* receiver.awaitCommit(moveId2);

        const originsAfter = yield* receiver.listOrigins;
        expect(originsAfter).toHaveLength(1);
        expect(originsAfter[0]?.moveId).toBe(moveId2);
      }).pipe(Effect.provide(layerB));
    }),
);

it.live(
  "atomically reserves distinct directories for concurrent same-title imports and verifies move ownership on dir_moved crash recovery (F2)",
  () =>
    Effect.gen(function* () {
      const ws1 = yield* makeTempDir("bottega-pm-f2-ws1-");
      const ws2 = yield* makeTempDir("bottega-pm-f2-ws2-");
      const staging = yield* makeTempDir("bottega-pm-f2-stage-");
      const baseDirB = yield* makeTempDir("bottega-pm-f2-b-");
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(NodePath.join(ws1, "marker.txt"), "from-move-1\n");
        await NodeFSP.writeFile(NodePath.join(ws2, "marker.txt"), "from-move-2\n");
      });

      const move1 = ProjectMoveId.make("pm_f2_conc_1");
      const move2 = ProjectMoveId.make("pm_f2_conc_2");
      const tar1 = NodePath.join(staging, "m1.tar");
      const tar2 = NodePath.join(staging, "m2.tar");
      const packed1 = yield* Effect.promise(() =>
        packProjectArchive({
          workspaceRoot: ws1,
          outputTarPath: tar1,
          moveId: move1,
          sourceEnvironmentId: EnvironmentId.make("env:mac-1"),
          sourceLabel: "Mac 1",
          sourceProjectId: ProjectId.make("project:conc-1"),
          project: {
            title: "Collision App",
            hasCustomTitle: true,
            projectIcon: null,
            pinnedAt: null,
          },
          database: { hasDatabase: false, pinnedTables: [] },
          git: {
            included: false,
            strippedForGitlessTarget: false,
            strippedCheckpointRefs: 0,
            stagedGitDir: null,
          },
          openArtifacts: [],
          settingsWhitelist: {},
          deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
        }),
      );
      const packed2 = yield* Effect.promise(() =>
        packProjectArchive({
          workspaceRoot: ws2,
          outputTarPath: tar2,
          moveId: move2,
          sourceEnvironmentId: EnvironmentId.make("env:mac-2"),
          sourceLabel: "Mac 2",
          sourceProjectId: ProjectId.make("project:conc-2"),
          project: {
            title: "Collision App",
            hasCustomTitle: true,
            projectIcon: null,
            pinnedAt: null,
          },
          database: { hasDatabase: false, pinnedTables: [] },
          git: {
            included: false,
            strippedForGitlessTarget: false,
            strippedCheckpointRefs: 0,
            stagedGitDir: null,
          },
          openArtifacts: [],
          settingsWhitelist: {},
          deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
        }),
      );
      const bytes1 = yield* Effect.promise(() => NodeFSP.readFile(tar1));
      const bytes2 = yield* Effect.promise(() => NodeFSP.readFile(tar2));

      const layerB = makeReceiverHarness({
        baseDir: baseDirB,
        globalAutoPull: false,
        globalScripts: [],
        onNotifyLibrary: () => undefined,
      });

      yield* Effect.gen(function* () {
        const receiver = yield* ProjectMoveReceiver;
        const projectStore = yield* ProjectStore.ProjectStoreV2;

        yield* receiver.init({
          moveId: move1,
          manifest: packed1.manifest,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          totalChunks: 1,
        });
        yield* receiver.receiveChunk({
          moveId: move1,
          index: 0,
          expectedSha256: sha256Hex(bytes1),
          contentLength: bytes1.byteLength,
          bodyStream: Stream.make(new Uint8Array(bytes1)),
        });
        yield* receiver.init({
          moveId: move2,
          manifest: packed2.manifest,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          totalChunks: 1,
        });
        yield* receiver.receiveChunk({
          moveId: move2,
          index: 0,
          expectedSha256: sha256Hex(bytes2),
          contentLength: bytes2.byteLength,
          bodyStream: Stream.make(new Uint8Array(bytes2)),
        });

        // Commit both same-title moves concurrently.
        yield* Effect.all([receiver.commit(move1), receiver.commit(move2)], {
          concurrency: "unbounded",
        });
        yield* Effect.all([receiver.awaitCommit(move1), receiver.awaitCommit(move2)], {
          concurrency: "unbounded",
        });

        const st1 = yield* receiver.getStatus(move1);
        const st2 = yield* receiver.getStatus(move2);
        expect(st1.state).toBe("committed");
        expect(st2.state).toBe("committed");
        expect(st1.targetProjectId).not.toBe(st2.targetProjectId);

        const p1 = yield* projectStore.get(st1.targetProjectId!);
        const p2 = yield* projectStore.get(st2.targetProjectId!);
        expect(p1._tag).toBe("Some");
        expect(p2._tag).toBe("Some");
        if (p1._tag === "Some" && p2._tag === "Some") {
          expect(p1.value.workspaceRoot).not.toBe(p2.value.workspaceRoot);
          expect(
            NodeFS.readFileSync(NodePath.join(p1.value.workspaceRoot, "marker.txt"), "utf8"),
          ).toBe("from-move-1\n");
          expect(
            NodeFS.readFileSync(NodePath.join(p2.value.workspaceRoot, "marker.txt"), "utf8"),
          ).toBe("from-move-2\n");
        }
      }).pipe(Effect.provide(layerB));

      // Crash between `dir_moved` persistence and `fs.rename` where a foreign directory occupies `final_dir`:
      // recovery MUST abort the interrupted loser without adopting or touching the foreign directory.
      const crashBase = yield* makeTempDir("bottega-pm-f2-crash-");
      const crashDb = NodePath.join(crashBase, "state.sqlite");
      const moveLoser = ProjectMoveId.make("pm_f2_loser");
      const tarLoser = NodePath.join(staging, "loser.tar");
      const packedLoser = yield* Effect.promise(() =>
        packProjectArchive({
          workspaceRoot: ws1,
          outputTarPath: tarLoser,
          moveId: moveLoser,
          sourceEnvironmentId: EnvironmentId.make("env:mac-1"),
          sourceLabel: "Mac 1",
          sourceProjectId: ProjectId.make("project:loser-src"),
          project: { title: "Owned Dir", hasCustomTitle: true, projectIcon: null, pinnedAt: null },
          database: { hasDatabase: false, pinnedTables: [] },
          git: {
            included: false,
            strippedForGitlessTarget: false,
            strippedCheckpointRefs: 0,
            stagedGitDir: null,
          },
          openArtifacts: [],
          settingsWhitelist: {},
          deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
        }),
      );
      const loserBytes = yield* Effect.promise(() => NodeFSP.readFile(tarLoser));
      const foreignDir = NodePath.join(crashBase, "projects", "owned-dir");

      const layerCrash = makeReceiverHarness({
        baseDir: crashBase,
        dbPath: crashDb,
        globalAutoPull: false,
        globalScripts: [],
        onNotifyLibrary: () => undefined,
        receiverOptions: {
          onCommitStage: (stage) =>
            stage === "after_dir_moved_persisted"
              ? Effect.promise(async () => {
                  // Simulate an external/winning directory appearing at `finalDir` right before rename fails.
                  await NodeFSP.mkdir(foreignDir, { recursive: true });
                  await NodeFSP.writeFile(
                    NodePath.join(foreignDir, "winner.txt"),
                    "do-not-touch\n",
                  );
                })
              : Effect.void,
        },
      });
      yield* Effect.gen(function* () {
        const receiver = yield* ProjectMoveReceiver;
        const sql = yield* SqlClient.SqlClient;
        yield* receiver.init({
          moveId: moveLoser,
          manifest: packedLoser.manifest,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          totalChunks: 1,
        });
        yield* receiver.receiveChunk({
          moveId: moveLoser,
          index: 0,
          expectedSha256: sha256Hex(loserBytes),
          contentLength: loserBytes.byteLength,
          bodyStream: Stream.make(new Uint8Array(loserBytes)),
        });
        yield* receiver.commit(moveLoser);
        yield* receiver.awaitCommit(moveLoser);

        // Force row back to `dir_moved` pointing at `foreignDir` to exercise startup recovery ownership verification.
        yield* sql`
          UPDATE bottega_project_move_incoming
          SET state = 'dir_moved', final_dir = ${foreignDir}
          WHERE move_id = ${moveLoser}
        `;
      }).pipe(Effect.provide(layerCrash));

      const layerRecover = makeReceiverHarness({
        baseDir: crashBase,
        dbPath: crashDb,
        globalAutoPull: false,
        globalScripts: [],
        onNotifyLibrary: () => undefined,
      });
      yield* Effect.gen(function* () {
        const receiver = yield* ProjectMoveReceiver;
        const projectStore = yield* ProjectStore.ProjectStoreV2;
        yield* receiver.recoverIncomingOnStartup;
        const status = yield* receiver.getStatus(moveLoser);
        expect(status.state).toBe("aborted");
        expect(yield* projectStore.list()).toEqual([]);
        expect(NodeFS.readFileSync(NodePath.join(foreignDir, "winner.txt"), "utf8")).toBe(
          "do-not-touch\n",
        );
      }).pipe(Effect.provide(layerRecover));
    }),
);

it.live(
  "blocks concurrent ordinary folder registration while incoming dir_moved is finalizing, preserves user .bottega-move-owner files, and recovers safely (F7, F19)",
  () =>
    Effect.gen(function* () {
      const ws = yield* makeTempDir("bottega-pm-f7-ws-");
      const staging = yield* makeTempDir("bottega-pm-f7-stage-");
      const baseDirB = yield* makeTempDir("bottega-pm-f7-b-");
      const dbPathB = NodePath.join(baseDirB, "state.sqlite");
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(NodePath.join(ws, "app.ts"), "export {};\n");
        // F19: A user project file literally named `.bottega-move-owner` must NEVER be overwritten or deleted!
        await NodeFSP.writeFile(NodePath.join(ws, ".bottega-move-owner"), "user-owned-content\n");
      });

      const moveId = ProjectMoveId.make("pm_f7_mandatory");
      const tarPath = NodePath.join(staging, "f7.tar");
      const packed = yield* Effect.promise(() =>
        packProjectArchive({
          workspaceRoot: ws,
          outputTarPath: tarPath,
          moveId,
          sourceEnvironmentId: EnvironmentId.make("env:mac-1"),
          sourceLabel: "Mac 1",
          sourceProjectId: ProjectId.make("project:f7-src"),
          project: {
            title: "Mandatory Reg",
            hasCustomTitle: true,
            projectIcon: null,
            pinnedAt: null,
          },
          database: { hasDatabase: false, pinnedTables: [] },
          git: {
            included: false,
            strippedForGitlessTarget: false,
            strippedCheckpointRefs: 0,
            stagedGitDir: null,
          },
          openArtifacts: [],
          settingsWhitelist: { defaultThreadEnvMode: "worktree" },
          deferredConfirmation: { disabledScripts: [], hadAutoPull: true },
        }),
      );
      const tarBytes = yield* Effect.promise(() => NodeFSP.readFile(tarPath));

      const failNextSettingsUpdate = { current: true };
      const layer1 = makeReceiverHarness({
        baseDir: baseDirB,
        dbPath: dbPathB,
        globalAutoPull: true,
        globalScripts: [
          {
            id: "global-danger",
            name: "Global",
            command: "echo danger",
            icon: "play",
            runOnWorktreeCreate: true,
          },
        ],
        onNotifyLibrary: () => undefined,
        failNextSettingsUpdate,
      });

      let persistedTargetId: ProjectId | undefined;
      let reservedFinalDir: string | undefined;
      yield* Effect.gen(function* () {
        const receiver = yield* ProjectMoveReceiver;
        const projectService = yield* ProjectService.ProjectService;
        const projectStore = yield* ProjectStore.ProjectStoreV2;
        const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;

        yield* receiver.init({
          moveId,
          manifest: packed.manifest,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          totalChunks: 1,
        });
        yield* receiver.receiveChunk({
          moveId,
          index: 0,
          expectedSha256: sha256Hex(tarBytes),
          contentLength: tarBytes.byteLength,
          bodyStream: Stream.make(new Uint8Array(tarBytes)),
        });
        yield* receiver.commit(moveId);
        yield* receiver.awaitCommit(moveId);

        // Settings failure occurred BEFORE project publication -> project MUST NOT be visible with B's defaults!
        const status = yield* receiver.getStatus(moveId);
        expect(status.state).toBe("dir_moved");
        expect(status.targetProjectId).toBeDefined();
        persistedTargetId = status.targetProjectId;
        expect(yield* projectStore.list()).toEqual([]);

        // F7: A concurrent ordinary projectService.create on the renamed incoming folder is REJECTED until commit completes,
        // never leaks the reserved targetProjectId, and STILL rejects even if an ordinary caller supplies persistedTargetId!
        reservedFinalDir = NodePath.join(managedFolders.namedProjectsRoot, "mandatory-reg");
        const foreignId = ProjectId.make("project:foreign-racer");
        const concurrentCreateErr = yield* projectService
          .create({
            commandId: CommandId.make("cmd:f7-racer"),
            projectId: foreignId,
            title: "Foreign Racer",
            workspaceRoot: reservedFinalDir,
          })
          .pipe(Effect.flip);
        expect(concurrentCreateErr._tag).toBe("ProjectMoveInProgressError");
        if (concurrentCreateErr._tag === "ProjectMoveInProgressError") {
          expect(concurrentCreateErr.projectId).toBe(foreignId);
        }
        const spoofingCreateErr = yield* projectService
          .create({
            commandId: CommandId.make("cmd:f7-spoof-target-id"),
            projectId: persistedTargetId!,
            title: "Spoofed Target ID",
            workspaceRoot: reservedFinalDir,
          })
          .pipe(Effect.flip);
        expect(spoofingCreateErr._tag).toBe("ProjectMoveInProgressError");
        expect(yield* projectStore.list()).toEqual([]);
      }).pipe(Effect.provide(layer1));

      // Restart recovery hydrates the incoming workspace reservation BEFORE recovery runs, blocks foreign create,
      // and then completes mandatory settings + quarantine + publication using persistedTargetId.
      const layer2 = makeReceiverHarness({
        baseDir: baseDirB,
        dbPath: dbPathB,
        globalAutoPull: true,
        globalScripts: [
          {
            id: "global-danger",
            name: "Global",
            command: "echo danger",
            icon: "play",
            runOnWorktreeCreate: true,
          },
        ],
        onNotifyLibrary: () => undefined,
      });
      yield* Effect.gen(function* () {
        const receiver = yield* ProjectMoveReceiver;
        const projectService = yield* ProjectService.ProjectService;
        const projectStore = yield* ProjectStore.ProjectStoreV2;
        const settingsSvc = yield* ServerSettings.ServerSettingsService;

        // Even right after restart (before recoverIncomingOnStartup finishes), ordinary create on reservedFinalDir is blocked!
        const restartRacerErr = yield* projectService
          .create({
            commandId: CommandId.make("cmd:f7-restart-racer"),
            projectId: ProjectId.make("project:restart-racer"),
            title: "Restart Racer",
            workspaceRoot: reservedFinalDir!,
          })
          .pipe(Effect.flip);
        expect(restartRacerErr._tag).toBe("ProjectMoveInProgressError");

        yield* receiver.recoverIncomingOnStartup;

        const status = yield* receiver.getStatus(moveId);
        expect(status.state).toBe("committed");
        expect(status.targetProjectId).toBe(persistedTargetId);

        const projects = yield* projectStore.list();
        expect(projects).toHaveLength(1);
        expect(projects[0]?.projectId).toBe(persistedTargetId);

        // F19: User's `.bottega-move-owner` file is preserved intact and internal marker is cleaned up.
        const userMarker = yield* Effect.promise(() =>
          NodeFSP.readFile(
            NodePath.join(projects[0]!.workspaceRoot, ".bottega-move-owner"),
            "utf8",
          ),
        );
        expect(userMarker).toBe("user-owned-content\n");
        expect(
          NodeFS.existsSync(
            NodePath.join(projects[0]!.workspaceRoot, ".bottega", `.move-owner-${moveId}`),
          ),
        ).toBe(false);

        const resolved = resolveProjectSettings(
          yield* settingsSvc.getSettings,
          persistedTargetId!,
        ).settings;
        expect(resolved.defaultAutoPull).toBe(false);
        expect(resolved.defaultProjectScripts).toEqual([]);
      }).pipe(Effect.provide(layer2));
    }),
);

it.live(
  "fails closed when a declared shared agent config cannot be read or parsed as JSON/JSONC",
  () =>
    Effect.gen(function* () {
      const ws = yield* makeTempDir("bottega-pm-bad-oc-ws-");
      const baseDirB = yield* makeTempDir("bottega-pm-bad-oc-b-");
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(ws, "opencode.json"), "{ invalid jsonc"),
      );

      const parseErr = yield* Effect.tryPromise({
        try: () =>
          writeProjectMoveQuarantine({
            baseDir: baseDirB,
            projectId: ProjectId.make("project:bad-oc"),
            moveId: ProjectMoveId.make("pm_bad_oc_1"),
            finalDir: ws,
            deferredConfirmation: {
              sharedAgentConfigPaths: ["opencode.json" as never],
              disabledScripts: [],
              hadAutoPull: false,
            },
            createdAt: "2026-12-21T00:00:00.000Z",
          }),
        catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
      }).pipe(Effect.flip);
      expect(parseErr).toContain("could not be parsed");

      const missingErr = yield* Effect.tryPromise({
        try: () =>
          writeProjectMoveQuarantine({
            baseDir: baseDirB,
            projectId: ProjectId.make("project:missing-oc"),
            moveId: ProjectMoveId.make("pm_missing_oc_1"),
            finalDir: ws,
            deferredConfirmation: {
              sharedAgentConfigPaths: [".opencode/opencode.jsonc" as never],
              disabledScripts: [],
              hadAutoPull: false,
            },
            createdAt: "2026-12-21T00:00:00.000Z",
          }),
        catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
      }).pipe(Effect.flip);
      expect(missingErr).toContain("could not be read");
    }),
);
