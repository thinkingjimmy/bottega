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
import {
  CommandId,
  EnvironmentId,
  IsoDateTime,
  OpenArtifactId,
  PROJECT_MOVE_CHUNK_BYTES,
  PROJECT_MOVE_SETTINGS_WHITELIST_KEYS,
  ProjectId,
  ProjectMoveId,
  type ProjectMoveSettingsWhitelist,
  type ProjectScript,
  type SanitizedOpenArtifactRecord,
  pickProjectMoveSettingsWhitelist,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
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
import { ProjectMoveReceiver, makeProjectMoveReceiver } from "./ProjectMoveReceiver.ts";
import { withQuarantinedAgentTools } from "./sharedConfigQuarantine.ts";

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
  readonly globalAutoPull: boolean;
  readonly globalScripts: readonly ProjectScript[];
  readonly onNotifyLibrary: () => void;
}) => {
  const sqlite = SqlitePersistence.layerMemory;
  const config = ServerConfig.layerTest(options.baseDir, options.baseDir).pipe(
    Layer.provide(NodeServices.layer),
  );
  const settings = ServerSettings.layerTest({
    defaultAutoPull: options.globalAutoPull,
    defaultProjectScripts: [...options.globalScripts],
  });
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

  return Layer.mergeAll(common, fence, projectStore, projectService, receiver);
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
          JSON.stringify({ mcp: { "oc-srv": { type: "local" } } }),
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

        // 1. Duplicate title renamed to "Demo（来自 MacBook Pro）" and folder avoided collision ("demo-2").
        const created = yield* projectStore.get(newProjectId);
        expect(created._tag).toBe("Some");
        if (created._tag === "Some") {
          expect(created.value.title).toBe("Demo（来自 MacBook Pro）");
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

        // 3. Shared agent config quarantine blocks ALL declared MCP servers on B until approved.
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
          "oc-srv",
        ]);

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
        expect(origins[0]?.deferredConfirmation?.sharedAgentConfigPaths.length).toBe(4);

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
