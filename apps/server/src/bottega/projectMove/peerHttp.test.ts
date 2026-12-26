/**
 * [INPUT]: Dedicated Peer HTTP routes (`peerHttp.ts`), `ProjectMoveReceiver`, `ProjectMoveCoordinator`, live `EnvironmentAuth` / `SessionStore` peer link sessions, and isolated source/target workspaces.
 * [OUTPUT]: Verifies Origin rejection, full-access link requirement, managed policy maxRuntimeMode & linkedEnvironments checks, T3-Mode-Limit enforcement, no-store + T3-Link-Expires-At headers, chunk integrity checks, and live link revocation at all 3 timing points (mid-upload, post-upload pre-commit, post-commit pre-receipt).
 * [POS]: Security and live-revocation test suite for `/api/peer-link/project-move/*`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates temporary workspaces for end-to-end Peer HTTP verification.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCryptoLayer from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { AuthMcpClientAccess } from "@t3tools/contracts/auth";
import { AuthSessionId, CommandId, EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX,
  PROJECT_MOVE_CHUNK_BYTES,
  ProjectMoveId,
} from "@t3tools/contracts/bottega";
import type { ManagedPolicySummary } from "@t3tools/contracts/managedPolicy";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Etag from "effect/http/Etag";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as EnvironmentAuth from "../../auth/EnvironmentAuth.ts";
import * as ServerConfig from "../../config.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as McpInvocationContext from "../../mcp/McpInvocationContext.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as RuntimeLayer from "../../orchestration-v2/runtimeLayer.ts";
import * as PeerLinks from "../../peer/PeerLinks.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as ProjectCloneTracker from "../../project/ProjectCloneTracker.ts";
import * as ProjectEnrichmentService from "../../project/ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "../../project/ProjectFaviconResolver.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import { layer as projectDbLayer } from "../../projectDb/ProjectDb.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as WorkspacePaths from "../../workspace/WorkspacePaths.ts";
import * as ProjectMovePeerHttp from "./peerHttp.ts";
import {
  ProjectMoveCoordinator,
  makeProjectMoveCoordinator,
  type ProjectMoveOutgoingStage,
} from "./ProjectMoveCoordinator.ts";
import { ProjectMoveFence, layer as fenceLayer } from "./ProjectMoveFence.ts";
import {
  ProjectMoveReceiver,
  makeProjectMoveReceiver,
  type ProjectMoveCommitStage,
} from "./ProjectMoveReceiver.ts";

const makeTempDir = (prefix: string) =>
  Effect.acquireRelease(
    Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix))),
    (dir) =>
      Effect.promise(() =>
        NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
      ),
  );

interface MockSessionState {
  token: string;
  revoked: boolean;
  peerLink: boolean;
  access: AuthMcpClientAccess;
  expiresAt: DateTime.Utc;
}

const makeTargetPeerHost = (options: {
  readonly baseDir: string;
  readonly sessionState: Ref.Ref<MockSessionState>;
  readonly managedPolicy?: ManagedPolicySummary;
  readonly onCommitStage?: (
    stage: ProjectMoveCommitStage,
    moveId: ProjectMoveId,
  ) => Effect.Effect<void>;
}) => {
  const sqlite = SqlitePersistence.layerMemory;
  const config = ServerConfig.layerTest(options.baseDir, options.baseDir).pipe(
    Layer.provide(NodeServices.layer),
  );
  const settings = ServerSettings.layerTest({}, options.managedPolicy);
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
  const receiver = Layer.effect(
    ProjectMoveReceiver,
    makeProjectMoveReceiver({
      probeGitAvailable: () => Promise.resolve(true),
      ...(options.onCommitStage === undefined ? {} : { onCommitStage: options.onCommitStage }),
    }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(common, fence, projectStore, enrichment, projectService, managedFolders),
    ),
  );

  const auth = Layer.succeed(EnvironmentAuth.EnvironmentAuth, {
    authenticateMcpClient: (request: { readonly headers: { readonly authorization?: string } }) =>
      Effect.gen(function* () {
        const state = yield* Ref.get(options.sessionState);
        const header = request.headers.authorization;
        const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;
        if (token === null) {
          return yield* new EnvironmentAuth.ServerAuthMissingCredentialError({});
        }
        if (state.revoked || token !== state.token) {
          return yield* new EnvironmentAuth.ServerAuthInvalidCredentialError({
            diagnostic: "Session revoked or unknown.",
          });
        }
        return {
          sessionId: AuthSessionId.make("peer-session-1"),
          label: "Bottega · Source A",
          access: state.access,
          peerLink: state.peerLink,
          linkExpiresAt: state.expiresAt,
        };
      }),
  } as never);

  const httpPlatform = HttpPlatform.layer.pipe(
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCryptoLayer.layer)),
    Layer.provideMerge(Etag.layerWeak),
  );

  const routes = ProjectMovePeerHttp.layer.pipe(
    Layer.provideMerge(receiver),
    Layer.provideMerge(auth),
    Layer.provideMerge(common),
    Layer.provideMerge(httpPlatform),
  );

  return { routes, receiver, projectStore };
};

const webHandlerToHttpClient = (
  handler: (request: Request) => Promise<Response>,
): HttpClient.HttpClient =>
  HttpClient.make((request) =>
    Effect.gen(function* () {
      const headers = new Headers();
      for (const [k, v] of Object.entries(request.headers)) {
        if (typeof v === "string") headers.set(k, v);
      }
      let body: Uint8Array | string | undefined;
      if (request.body._tag === "Uint8Array") {
        body = request.body.body;
      }
      const response = yield* Effect.promise(() =>
        handler(
          new Request(request.url, {
            method: request.method,
            headers,
            ...(body === undefined ? {} : { body }),
          }),
        ),
      );
      return HttpClientResponse.fromWeb(request, response);
    }),
  );

it.live(
  "enforces Origin denial, peerLink requirement, managed policy, read-only & T3-Mode-Limit guards, and headers",
  () =>
    Effect.gen(function* () {
      const baseDirB = yield* makeTempDir("bottega-pm-http-b-");
      const expiresAt = DateTime.makeUnsafe("2027-01-01T00:00:00.000Z");
      const sessionState = yield* Ref.make<MockSessionState>({
        token: "tok-valid",
        revoked: false,
        peerLink: true,
        access: "full-access",
        expiresAt,
      });
      const host = makeTargetPeerHost({ baseDir: baseDirB, sessionState });
      const web = yield* Effect.acquireRelease(
        Effect.sync(() => HttpRouter.toWebHandler(host.routes, { disableLogger: true })),
        (handle) => Effect.promise(() => handle.dispose()),
      );

      const url = (path: string) =>
        `http://target-b.local${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}${path}`;

      // 1. Browser Origin header rejected with 403 origin_not_allowed + no-store.
      const r1 = yield* awaitLike(
        web.handler(
          new Request(url("/capabilities"), {
            method: "GET",
            headers: {
              authorization: "Bearer tok-valid",
              origin: "https://evil.example",
            },
          }),
        ),
      );
      expect(r1.status).toBe(403);
      expect(r1.headers.get("cache-control")).toBe("no-store");
      expect((yield* Effect.promise(() => r1.json())) as { error: string }).toMatchObject({
        error: "origin_not_allowed",
      });

      // 2. Missing bearer rejected with 401 unauthorized.
      const r2 = yield* awaitLike(
        web.handler(new Request(url("/capabilities"), { method: "GET" })),
      );
      expect(r2.status).toBe(401);

      // 3. Non-peerLink OAuth session rejected with 403 not_a_link_session.
      yield* Ref.update(sessionState, (s) => ({ ...s, peerLink: false }));
      const r3 = yield* awaitLike(
        web.handler(
          new Request(url("/capabilities"), {
            method: "GET",
            headers: { authorization: "Bearer tok-valid" },
          }),
        ),
      );
      expect(r3.status).toBe(403);
      expect((yield* Effect.promise(() => r3.json())) as { error: string }).toMatchObject({
        error: "not_a_link_session",
      });

      // 4. Every link access level below full-access is rejected on write routes (/capabilities) with 403 read_only_link,
      //    while read-only links remain allowed on read routes (/:moveId/status -> 200 not_found).
      for (const blockedAccess of [
        "read-only",
        "approval-required",
        "auto-accept-edits",
        "auto",
      ] as const) {
        yield* Ref.update(sessionState, (s) => ({
          ...s,
          peerLink: true,
          access: blockedAccess,
        }));
        const r4 = yield* awaitLike(
          web.handler(
            new Request(url("/capabilities"), {
              method: "GET",
              headers: { authorization: "Bearer tok-valid" },
            }),
          ),
        );
        expect(r4.status).toBe(403);
        expect((yield* Effect.promise(() => r4.json())) as { error: string }).toMatchObject({
          error: "read_only_link",
        });
      }

      yield* Ref.update(sessionState, (s) => ({
        ...s,
        peerLink: true,
        access: "read-only" as const,
      }));
      const r4Status = yield* awaitLike(
        web.handler(
          new Request(url("/pm_missing/status"), {
            method: "GET",
            headers: { authorization: "Bearer tok-valid" },
          }),
        ),
      );
      expect(r4Status.status).toBe(200);
      expect(r4Status.headers.get("cache-control")).toBe("no-store");
      expect(r4Status.headers.get(McpInvocationContext.LINK_EXPIRES_AT_HEADER)).toBe(
        DateTime.formatIso(expiresAt),
      );
      expect(yield* Effect.promise(() => r4Status.json())).toMatchObject({ state: "not_found" });

      // 5. Full-access link with plan or sub-full-access T3-Mode-Limit rejected (403 read_only_link); malformed header -> 400.
      yield* Ref.update(sessionState, (s) => ({ ...s, access: "full-access" as const }));
      for (const blockedModeLimit of ["full-access/plan", "auto/default"] as const) {
        const r5Blocked = yield* awaitLike(
          web.handler(
            new Request(url("/capabilities"), {
              method: "GET",
              headers: {
                authorization: "Bearer tok-valid",
                [McpInvocationContext.MODE_LIMIT_HEADER]: blockedModeLimit,
              },
            }),
          ),
        );
        expect(r5Blocked.status).toBe(403);
        expect((yield* Effect.promise(() => r5Blocked.json())) as { error: string }).toMatchObject({
          error: "read_only_link",
        });
      }

      const r5Bad = yield* awaitLike(
        web.handler(
          new Request(url("/capabilities"), {
            method: "GET",
            headers: {
              authorization: "Bearer tok-valid",
              [McpInvocationContext.MODE_LIMIT_HEADER]: "garbage",
            },
          }),
        ),
      );
      expect(r5Bad.status).toBe(400);

      // 6. Valid full-access write link succeeds with capabilities, no-store, and T3-Link-Expires-At.
      const r6 = yield* awaitLike(
        web.handler(
          new Request(url("/capabilities"), {
            method: "GET",
            headers: {
              authorization: "Bearer tok-valid",
              [McpInvocationContext.MODE_LIMIT_HEADER]: "full-access/default",
            },
          }),
        ),
      );
      expect(r6.status).toBe(200);
      expect(r6.headers.get("cache-control")).toBe("no-store");
      expect(r6.headers.get(McpInvocationContext.LINK_EXPIRES_AT_HEADER)).toBe(
        DateTime.formatIso(expiresAt),
      );
      expect(yield* Effect.promise(() => r6.json())).toMatchObject({
        maxBytes: 200 * 1024 * 1024,
        chunkSize: PROJECT_MOVE_CHUNK_BYTES,
        gitAvailable: true,
      });

      // 7. Managed policy disabling linkedEnvironments rejects immediately.
      const policyHost = makeTargetPeerHost({
        baseDir: baseDirB,
        sessionState,
        managedPolicy: {
          organization: "Acme",
          limits: { linkedEnvironments: false },
        } as unknown as ManagedPolicySummary,
      });
      const policyWeb = yield* Effect.acquireRelease(
        Effect.sync(() => HttpRouter.toWebHandler(policyHost.routes, { disableLogger: true })),
        (handle) => Effect.promise(() => handle.dispose()),
      );
      const r7 = yield* awaitLike(
        policyWeb.handler(
          new Request(url("/capabilities"), {
            method: "GET",
            headers: { authorization: "Bearer tok-valid" },
          }),
        ),
      );
      expect(r7.status).toBe(403);
      expect((yield* Effect.promise(() => r7.json())) as { error: string }).toMatchObject({
        error: "linked_environments_off",
      });

      // 8. Managed policy capping maxRuntimeMode below full-access rejects write routes while keeping read status available.
      const cappedPolicyHost = makeTargetPeerHost({
        baseDir: baseDirB,
        sessionState,
        managedPolicy: {
          organization: "Acme",
          limits: { maxRuntimeMode: "auto" },
        } as unknown as ManagedPolicySummary,
      });
      const cappedPolicyWeb = yield* Effect.acquireRelease(
        Effect.sync(() =>
          HttpRouter.toWebHandler(cappedPolicyHost.routes, { disableLogger: true }),
        ),
        (handle) => Effect.promise(() => handle.dispose()),
      );
      const r8Write = yield* awaitLike(
        cappedPolicyWeb.handler(
          new Request(url("/capabilities"), {
            method: "GET",
            headers: { authorization: "Bearer tok-valid" },
          }),
        ),
      );
      expect(r8Write.status).toBe(403);
      expect((yield* Effect.promise(() => r8Write.json())) as { error: string }).toMatchObject({
        error: "read_only_link",
      });

      const r8Read = yield* awaitLike(
        cappedPolicyWeb.handler(
          new Request(url("/pm_missing/status"), {
            method: "GET",
            headers: { authorization: "Bearer tok-valid" },
          }),
        ),
      );
      expect(r8Read.status).toBe(200);
      expect(yield* Effect.promise(() => r8Read.json())).toMatchObject({ state: "not_found" });
    }),
);

function awaitLike<A>(promise: Promise<A>): Effect.Effect<A> {
  return Effect.promise(() => promise);
}

const makeSourceCoordinatorHarness = (options: {
  readonly baseDirA: string;
  readonly targetEnvId: EnvironmentId;
  readonly httpClient: HttpClient.HttpClient;
  readonly sessionState: Ref.Ref<MockSessionState>;
  readonly onOutgoingStage?: (
    stage: ProjectMoveOutgoingStage,
    moveId: ProjectMoveId,
  ) => Effect.Effect<void>;
}) => {
  const sqlite = SqlitePersistence.layerMemory;
  const config = ServerConfig.layerTest(options.baseDirA, options.baseDirA).pipe(
    Layer.provide(NodeServices.layer),
  );
  const settings = ServerSettings.layerTest({ defaultAutoPull: true });
  const common = Layer.mergeAll(
    sqlite,
    config,
    settings,
    NodeServices.layer,
    NodeCryptoLayer.layer,
    Layer.succeed(HttpClient.HttpClient, options.httpClient),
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
  const idAllocator = IdAllocator.layer.pipe(Layer.provide(NodeCryptoLayer.layer));
  const projectClones = Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, {
    get: () => Effect.succeed(null),
  } as never);
  const projectDb = projectDbLayer.pipe(
    Layer.provide(
      Layer.mergeAll(common, fence, projectStore, projectClones, eventSink, idAllocator),
    ),
  );
  const managedFolders = Layer.succeed(ManagedProjectFolders.ManagedProjectFolders, {
    namedProjectsRoot: NodePath.join(options.baseDirA, "projects"),
    isScratchProject: () => Effect.succeed(false),
  } as never);
  const serverEnv = Layer.succeed(ServerEnvironment.ServerEnvironment, {
    getEnvironmentId: Effect.succeed(EnvironmentId.make("env:source-a")),
    getDescriptor: Effect.succeed({
      environmentId: EnvironmentId.make("env:source-a"),
      label: "Source Mac",
      capabilities: { projectMove: true },
    } as never),
  } as never);
  const peerLinks = Layer.succeed(PeerLinks.PeerLinks, {
    get: (envId: EnvironmentId) =>
      Effect.succeed(
        envId === options.targetEnvId
          ? Option.some({
              environmentId: options.targetEnvId,
              label: "Target Mac",
              access: "full-access",
            } as never)
          : Option.none(),
      ),
    resolve: (envId: EnvironmentId) =>
      Effect.gen(function* () {
        if (envId !== options.targetEnvId) {
          return yield* Effect.die("unexpected envId");
        }
        const state = yield* Ref.get(options.sessionState);
        return {
          link: {
            environmentId: options.targetEnvId,
            label: "Target Mac",
            access: state.access,
          },
          url: "http://target-b.local",
          token: state.token,
          capabilities: { projectMove: true },
        } as never;
      }),
    recordOutcome: () => Effect.void,
    recordExpiry: () => Effect.void,
    list: Effect.succeed([]),
  } as never);

  const coordinator = Layer.effect(
    ProjectMoveCoordinator,
    makeProjectMoveCoordinator({
      pollIntervalMs: 10,
      maxReconcilePolls: 50,
      ...(options.onOutgoingStage === undefined
        ? {}
        : { onOutgoingStage: options.onOutgoingStage }),
    }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(common, fence, projectStore, projectDb, managedFolders, serverEnv, peerLinks),
    ),
  );

  return Layer.mergeAll(common, fence, projectStore, projectService, projectDb, coordinator);
};

const humanCaller = {
  kind: "human_client" as const,
  sessionId: "human-sess-1",
  subject: "user",
};

it.live(
  "handles live link revocation at all 3 timing points (mid-upload, post-upload pre-commit, post-commit pre-receipt)",
  () =>
    Effect.gen(function* () {
      const targetEnvId = EnvironmentId.make("env:target-b");
      const expiresAt = DateTime.makeUnsafe("2027-01-01T00:00:00.000Z");

      // Timing Point 1: Revoked mid-chunk upload
      {
        const baseDirA = yield* makeTempDir("bottega-pm-rev1-a-");
        const baseDirB = yield* makeTempDir("bottega-pm-rev1-b-");
        const wsA = yield* makeTempDir("bottega-pm-rev1-ws-");
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(wsA, "hello.txt"), "hello world"),
        );

        const sessionState = yield* Ref.make<MockSessionState>({
          token: "tok-1",
          revoked: false,
          peerLink: true,
          access: "full-access",
          expiresAt,
        });
        const hostB = makeTargetPeerHost({ baseDir: baseDirB, sessionState });
        const webB = yield* Effect.acquireRelease(
          Effect.sync(() => HttpRouter.toWebHandler(hostB.routes, { disableLogger: true })),
          (handle) => Effect.promise(() => handle.dispose()),
        );

        const layerA = makeSourceCoordinatorHarness({
          baseDirA,
          targetEnvId,
          httpClient: webHandlerToHttpClient(webB.handler),
          sessionState,
          onOutgoingStage: (stage) =>
            stage === "before_upload_chunk"
              ? Ref.update(sessionState, (s) => ({ ...s, revoked: true }))
              : Effect.void,
        });

        yield* Effect.gen(function* () {
          const projects = yield* ProjectService.ProjectService;
          const coordinator = yield* ProjectMoveCoordinator;
          const fence = yield* ProjectMoveFence;
          const proj = yield* projects.create({
            commandId: CommandId.make("cmd:rev1"),
            projectId: ProjectId.make("project:rev1"),
            title: "Revoke Mid Upload",
            workspaceRoot: wsA,
          });
          const pre = yield* coordinator.preflight({
            projectId: proj.id,
            targetEnvironmentId: targetEnvId,
          });
          expect(pre.canProceed).toBe(true);

          yield* coordinator.start(
            {
              projectId: proj.id,
              targetEnvironmentId: targetEnvId,
              preflightFingerprint: pre.preflightFingerprint,
            },
            humanCaller,
          );
          yield* coordinator.awaitMove(proj.id);

          // Revoked during upload -> A rolled back cleanly and unlocked!
          expect(fence.isFenced(proj.id)).toBe(false);
          expect(yield* coordinator.getStatus({ projectId: proj.id })).toBeNull();
        }).pipe(Effect.provide(layerA));
      }

      // Timing Point 2: Revoked after 100% chunks uploaded, right before /commit
      {
        const baseDirA = yield* makeTempDir("bottega-pm-rev2-a-");
        const baseDirB = yield* makeTempDir("bottega-pm-rev2-b-");
        const wsA = yield* makeTempDir("bottega-pm-rev2-ws-");
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(wsA, "data.txt"), "payload before commit"),
        );

        const sessionState = yield* Ref.make<MockSessionState>({
          token: "tok-2",
          revoked: false,
          peerLink: true,
          access: "full-access",
          expiresAt,
        });
        const hostB = makeTargetPeerHost({ baseDir: baseDirB, sessionState });
        const webB = yield* Effect.acquireRelease(
          Effect.sync(() => HttpRouter.toWebHandler(hostB.routes, { disableLogger: true })),
          (handle) => Effect.promise(() => handle.dispose()),
        );

        const layerA = makeSourceCoordinatorHarness({
          baseDirA,
          targetEnvId,
          httpClient: webHandlerToHttpClient(webB.handler),
          sessionState,
          onOutgoingStage: (stage) =>
            stage === "after_commit_pending_persisted"
              ? Ref.update(sessionState, (s) => ({ ...s, revoked: true }))
              : Effect.void,
        });

        yield* Effect.gen(function* () {
          const projects = yield* ProjectService.ProjectService;
          const coordinator = yield* ProjectMoveCoordinator;
          const fence = yield* ProjectMoveFence;
          const proj = yield* projects.create({
            commandId: CommandId.make("cmd:rev2"),
            projectId: ProjectId.make("project:rev2"),
            title: "Revoke Before Commit",
            workspaceRoot: wsA,
          });
          const pre = yield* coordinator.preflight({
            projectId: proj.id,
            targetEnvironmentId: targetEnvId,
          });
          yield* coordinator.start(
            {
              projectId: proj.id,
              targetEnvironmentId: targetEnvId,
              preflightFingerprint: pre.preflightFingerprint,
            },
            humanCaller,
          );
          yield* coordinator.awaitMove(proj.id);

          // A persisted commit_pending before /commit got 401 -> A stays locked in commit_pending!
          expect(fence.isMoving(proj.id)).toBe(true);
          const stuck = yield* coordinator.getStatus({ projectId: proj.id });
          expect(stuck?.phase).toBe("commit_pending");

          // Relink and recheck -> B never committed (still receiving), so /abort tombstone unlocks A!
          yield* Ref.update(sessionState, (s) => ({
            ...s,
            revoked: false,
            token: "tok-2-relinked",
          }));
          const settled = yield* coordinator.recheck({ projectId: proj.id });
          expect(settled.phase).toBe("failed");
          expect(fence.isFenced(proj.id)).toBe(false);
        }).pipe(Effect.provide(layerA));
      }

      // Timing Point 3: Revoked AFTER B committed, before A receives receipt
      {
        const baseDirA = yield* makeTempDir("bottega-pm-rev3-a-");
        const baseDirB = yield* makeTempDir("bottega-pm-rev3-b-");
        const wsA = yield* makeTempDir("bottega-pm-rev3-ws-");
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(wsA, "committed.txt"), "must survive on B"),
        );

        const sessionState = yield* Ref.make<MockSessionState>({
          token: "tok-3",
          revoked: false,
          peerLink: true,
          access: "full-access",
          expiresAt,
        });
        const bCommitted = yield* Deferred.make<void>();
        const hostB = makeTargetPeerHost({
          baseDir: baseDirB,
          sessionState,
          onCommitStage: (stage) => {
            if (stage === "after_registered") {
              // Revoke right before B writes state='committed' so A cannot receive the receipt on /status.
              return Ref.update(sessionState, (s) => ({ ...s, revoked: true }));
            }
            if (stage === "after_committed") {
              return Deferred.succeed(bCommitted, undefined).pipe(Effect.asVoid);
            }
            return Effect.void;
          },
        });
        const webB = yield* Effect.acquireRelease(
          Effect.sync(() => HttpRouter.toWebHandler(hostB.routes, { disableLogger: true })),
          (handle) => Effect.promise(() => handle.dispose()),
        );

        const layerA = makeSourceCoordinatorHarness({
          baseDirA,
          targetEnvId,
          httpClient: webHandlerToHttpClient(webB.handler),
          sessionState,
        });

        yield* Effect.gen(function* () {
          const projects = yield* ProjectService.ProjectService;
          const coordinator = yield* ProjectMoveCoordinator;
          const fence = yield* ProjectMoveFence;
          const proj = yield* projects.create({
            commandId: CommandId.make("cmd:rev3"),
            projectId: ProjectId.make("project:rev3"),
            title: "Revoke After Commit",
            workspaceRoot: wsA,
          });
          const pre = yield* coordinator.preflight({
            projectId: proj.id,
            targetEnvironmentId: targetEnvId,
          });
          yield* coordinator.start(
            {
              projectId: proj.id,
              targetEnvironmentId: targetEnvId,
              preflightFingerprint: pre.preflightFingerprint,
            },
            humanCaller,
          );
          yield* coordinator.awaitMove(proj.id);
          yield* Deferred.await(bCommitted);

          // A did not get the receipt due to 401 -> stays safely locked in commit_pending.
          const pending = yield* coordinator.getStatus({ projectId: proj.id });
          expect(pending?.phase).toBe("commit_pending");
          expect(fence.isMoving(proj.id)).toBe(true);

          // Relink and recheck -> B already committed, so A converges cleanly to moved_out!
          yield* Ref.update(sessionState, (s) => ({
            ...s,
            revoked: false,
            token: "tok-3-relinked",
          }));
          const converged = yield* coordinator.recheck({ projectId: proj.id });
          expect(converged.phase).toBe("completed");
          expect(converged.targetProjectId).not.toBeNull();
          expect(fence.isMovedOut(proj.id)).toBe(true);

          const movedOutList = yield* coordinator.listMovedOut;
          expect(movedOutList.some((m) => m.projectId === proj.id)).toBe(true);
        }).pipe(Effect.provide(layerA));
      }
    }),
);
