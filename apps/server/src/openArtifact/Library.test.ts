/**
 * [INPUT]: Daemon artifact views, Bottega projects, and an in-memory AssetSigner.
 * [OUTPUT]: Unit tests for project/thread resolution, chosen covers and signed thumbnail grants in Open Artifact Library.
 * [POS]: Verifies the mapping and authorization boundary for Space's Open Artifact feed.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates real temporary directories to test realpath workspace boundaries.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { it as effectIt } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { expect, it } from "vite-plus/test";
import type * as AssetSigner from "../assets/AssetSigner.ts";
import type { ProjectRow } from "../orchestration-v2/ProjectStore.ts";
import {
  deriveArtifactThreadState,
  isArtifactPathAuthorized,
  matchProjectForArtifact,
  signThumbnailUrl,
  thumbnailVersions,
  toOpenArtifactSummary,
  verifyThumbnailGrant,
  type DaemonArtifactView,
} from "./Library.ts";
import { makeThumbnailReader } from "./ThumbnailReader.ts";

const projects: ReadonlyArray<ProjectRow> = [
  {
    projectId: ProjectId.make("proj-outer"),
    title: "Workspace",
    workspaceRoot: "/work",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as ProjectRow,
  {
    projectId: ProjectId.make("proj-bottega"),
    title: "bottega",
    workspaceRoot: "/work/bottega",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as ProjectRow,
];

const baseView: DaemonArtifactView = {
  id: "art_0123456789abcd",
  title: "Space prototype",
  type: "design",
  root: "/work/bottega/.bottega/artifacts/space-proto",
  project: null,
  owner: {
    harness: "bottega",
    session: "thread-1",
    workspace: "/work/bottega",
  },
  pinned: true,
  createdAt: "2026-05-01T10:00:00.000Z",
  updatedAt: "2026-05-02T10:00:00.000Z",
  openedAt: "2026-05-03T10:00:00.000Z",
  thumbnail: "/api/open-artifacts.artifacts.thumbnail?id=art_0123456789abcd&v=42",
};

it("matches the deepest project root and preserves Bottega thread ownership", () => {
  expect(matchProjectForArtifact(baseView, projects, null)?.projectId).toBe(
    ProjectId.make("proj-bottega"),
  );

  const summary = toOpenArtifactSummary(
    baseView,
    projects,
    { projectId: ProjectId.make("proj-bottega"), state: "active", title: "Space design chat" },
    "/api/open-artifacts/thumbnail/x",
  );
  expect(summary).toMatchObject({
    id: "art_0123456789abcd",
    title: "Space prototype",
    type: "design",
    projectId: ProjectId.make("proj-bottega"),
    projectName: "bottega",
    threadId: "thread-1",
    threadState: "active",
    threadTitle: "Space design chat",
    pinned: true,
  });
});

it("prefers the owning thread's project even when the artifact lives in a worktree", () => {
  const worktreeView: DaemonArtifactView = {
    ...baseView,
    root: "/tmp/worktrees/feat-space/.bottega/artifacts/proto",
    owner: { harness: "bottega", session: "thread-wt", workspace: "/tmp/worktrees/feat-space" },
  };
  const summary = toOpenArtifactSummary(
    worktreeView,
    projects,
    { projectId: ProjectId.make("proj-bottega"), state: "archived", title: "Archived worktree" },
    null,
  );
  expect(summary?.projectId).toBe(ProjectId.make("proj-bottega"));
  expect(summary?.projectName).toBe("bottega");
  expect(summary?.threadState).toBe("archived");
  expect(summary?.threadTitle).toBe("Archived worktree");
});

it("derives active, settled, archived, and none thread states", () => {
  expect(deriveArtifactThreadState(null)).toBe("none");
  expect(
    deriveArtifactThreadState({
      deletedAt: "2026-05-01T00:00:00Z",
      archivedAt: null,
      settledAt: null,
      settledOverride: null,
    }),
  ).toBe("none");
  expect(
    deriveArtifactThreadState({
      deletedAt: null,
      archivedAt: "2026-05-01T00:00:00Z",
      settledAt: null,
      settledOverride: null,
    }),
  ).toBe("archived");
  expect(
    deriveArtifactThreadState({
      deletedAt: null,
      archivedAt: null,
      settledAt: "2026-05-01T00:00:00Z",
      settledOverride: null,
    }),
  ).toBe("settled");
  expect(
    deriveArtifactThreadState({
      deletedAt: null,
      archivedAt: null,
      settledAt: null,
      settledOverride: "settled",
    }),
  ).toBe("settled");
  expect(
    deriveArtifactThreadState({
      deletedAt: null,
      archivedAt: null,
      settledAt: null,
      settledOverride: null,
    }),
  ).toBe("active");
});

effectIt.effect("reads the latest cover when an edit overlaps an earlier request", () =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<void>();
    let version = "first";
    const http = HttpClient.make((request, url) => {
      const stamp = version;
      if (url.pathname.endsWith(".artifact")) {
        const view = { ...baseView, contentAt: stamp, thumbnail: `/cover?v=${stamp}~f2` };
        return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(view)));
      }
      return Effect.gen(function* () {
        if (stamp === "first") {
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(finish);
        }
        return HttpClientResponse.fromWeb(request, new Response(stamp));
      });
    });
    const daemon = {
      origin: "http://127.0.0.1",
      token: "test",
      alive: () => true,
      close: async () => {},
    };
    const read = yield* makeThumbnailReader(Effect.succeed(daemon), () =>
      Effect.succeed(false),
    ).pipe(Effect.provideService(HttpClient.HttpClient, http));
    const first = yield* Effect.forkChild(read(baseView.id));
    yield* Deferred.await(started);
    version = "next";
    const next = yield* Effect.forkChild(read(baseView.id), { startImmediately: true });
    yield* Deferred.succeed(finish, undefined);
    expect((yield* Fiber.join(first))?.version).toBe("first~f2");
    expect((yield* Fiber.join(next))?.version).toBe("next~f2");
  }),
);

it("enforces same-workspace, cross-project, and worktree boundaries via realpath", async () => {
  const tmp = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-oa-auth-"));
  try {
    const projectA = NodePath.join(tmp, "project-a");
    const projectB = NodePath.join(tmp, "project-b");
    const nestedProject = NodePath.join(projectA, "nested-app");
    const nestedWorktree = NodePath.join(projectA, ".worktrees", "wt-1");
    const siblingWorktree = NodePath.join(tmp, "wt-sibling");
    const artA = NodePath.join(projectA, ".bottega", "artifacts", "doc-a");
    const artNestedProject = NodePath.join(nestedProject, ".bottega", "artifacts", "doc-nested");
    const artNestedWt = NodePath.join(nestedWorktree, ".bottega", "artifacts", "doc-wt");
    const artSiblingWt = NodePath.join(siblingWorktree, ".bottega", "artifacts", "doc-sibling");
    await Promise.all(
      [
        projectA,
        projectB,
        nestedProject,
        nestedWorktree,
        siblingWorktree,
        artA,
        artNestedProject,
        artNestedWt,
        artSiblingWt,
      ].map((dir) => NodeFSP.mkdir(dir, { recursive: true })),
    );
    const allProjectRoots = [projectA, projectB, nestedProject];

    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artA,
        artifactOwnerWorkspace: projectA,
        threadWorkspace: projectA,
        allProjectRoots,
      }),
    ).toBe(true);
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artA,
        artifactOwnerWorkspace: projectA,
        threadWorkspace: projectB,
        allProjectRoots,
      }),
    ).toBe(false);
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artNestedProject,
        artifactOwnerWorkspace: nestedProject,
        threadWorkspace: projectA,
        allProjectRoots,
      }),
    ).toBe(false);
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artNestedWt,
        artifactOwnerWorkspace: nestedWorktree,
        threadWorkspace: projectA,
        allProjectRoots,
      }),
    ).toBe(false);
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artNestedWt,
        artifactOwnerWorkspace: nestedWorktree,
        threadWorkspace: nestedWorktree,
        allProjectRoots,
      }),
    ).toBe(true);
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artSiblingWt,
        artifactOwnerWorkspace: siblingWorktree,
        threadWorkspace: projectA,
        allProjectRoots,
      }),
    ).toBe(false);

    // F4: Preserved worktree boundary still blocks sibling main-workspace threads after adoption.
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: artNestedWt,
        artifactOwnerWorkspace: projectA,
        artifactBoundaryWorkspace: nestedWorktree,
        threadWorkspace: projectA,
        allProjectRoots,
      }),
    ).toBe(false);

    // F2: Personal Space drafts remain excluded even when a project workspace is an ancestor.
    const spaceDraftsDir = NodePath.join(projectA, "space-artifacts");
    const personalDraftRoot = NodePath.join(spaceDraftsDir, "personal-draft");
    await NodeFSP.mkdir(personalDraftRoot, { recursive: true });
    expect(
      await isArtifactPathAuthorized({
        artifactRoot: personalDraftRoot,
        artifactOwnerWorkspace: null,
        threadWorkspace: projectA,
        allProjectRoots,
        spaceArtifactsDir: spaceDraftsDir,
      }),
    ).toBe(false);
  } finally {
    await NodeFSP.rm(tmp, { recursive: true, force: true });
  }
});

it("drops unsupported types and maps personal drafts to null project", () => {
  expect(
    toOpenArtifactSummary({ ...baseView, type: "unknown-type" }, projects, null, null),
  ).toBeNull();

  const personal = toOpenArtifactSummary(
    {
      ...baseView,
      root: "/home/user/.bottega/open-artifact/drafts/a",
      owner: null,
    },
    projects,
    null,
    null,
  );
  expect(personal?.projectId).toBeNull();
  expect(personal?.projectName).toBeNull();
  expect(personal?.threadId).toBeNull();
});

effectIt.effect("signs and verifies thumbnail grants scoped to a single artifact", () =>
  Effect.gen(function* () {
    const signer: AssetSigner.AssetSigner["Service"] = {
      sign: (payload) => Effect.succeed(`sig_${payload.length}`),
      verify: (payload, signature) => Effect.succeed(signature === `sig_${payload.length}`),
    };

    const url = yield* signThumbnailUrl(signer, {
      ...baseView,
      contentAt: baseView.updatedAt,
      thumbnailPicked: true,
    });
    expect(url).toMatch(/^\/api\/open-artifacts\/thumbnail\/~[^/]+\/art_0123456789abcd\?v=42$/);

    const mount = url!.split("/")[4]!;
    expect(yield* verifyThumbnailGrant(signer, mount, baseView.id)).toBe(true);
    expect(yield* verifyThumbnailGrant(signer, mount, "art_otherartifact99")).toBe(false);
    expect(yield* verifyThumbnailGrant(signer, `${mount}tampered`, baseView.id)).toBe(false);

    // Repeated list refreshes within the same time bucket reuse the exact signed URL so browser caching stays warm.
    yield* TestClock.adjust("5 minutes");
    const urlAfterFiveMinutes = yield* signThumbnailUrl(signer, {
      ...baseView,
      contentAt: baseView.updatedAt,
      thumbnailPicked: true,
    });
    expect(urlAfterFiveMinutes).toBe(url);

    // Grants stay valid past the client list's 55-minute refresh interval, then expire cleanly.
    yield* TestClock.adjust("55 minutes");
    expect(yield* verifyThumbnailGrant(signer, mount, baseView.id)).toBe(true);
    yield* TestClock.adjust("35 minutes");
    expect(yield* verifyThumbnailGrant(signer, mount, baseView.id)).toBe(false);
    const refreshedUrl = yield* signThumbnailUrl(signer, {
      ...baseView,
      contentAt: baseView.updatedAt,
      thumbnailPicked: true,
    });
    expect(refreshedUrl).not.toBe(url);
    expect(yield* verifyThumbnailGrant(signer, refreshedUrl!.split("/")[4]!, baseView.id)).toBe(
      true,
    );

    // Design captures bump their revision once without disturbing user-picked covers.
    expect(
      thumbnailVersions({
        ...baseView,
        contentAt: "2026-05-04T10:00:00.000Z",
        thumbnail: "/cover?v=2026-05-04T10:00:00.000Z",
      }),
    ).toEqual({
      saved: "2026-05-04T10:00:00.000Z",
      current: "2026-05-04T10:00:00.000Z~f2",
    });
    expect(
      thumbnailVersions({
        ...baseView,
        thumbnail: "/cover?v=2026-05-04T10:00:00.000Z~f2",
      }),
    ).toEqual({
      saved: "2026-05-04T10:00:00.000Z~f2",
      current: "2026-05-04T10:00:00.000Z~f2",
    });
  }),
);
