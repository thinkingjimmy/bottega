/**
 * [INPUT]: Isolated temporary Open Artifact homes, project workspaces, collided records/trash entries, and a live managed-mode Open Artifact daemon.
 * [OUTPUT]: Verifies source artifact scanning/desensitization, external-artifact blocking, target atomic registration, ID collision remapping, mid-batch rollback, and zero-restart visibility on Daemon B.
 * [POS]: Unit and live-daemon tests for apps/server/src/bottega/projectMove/openArtifactReg.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercises real Open Artifact disk records and loopback HTTP requests to an isolated managed-mode daemon.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { SanitizedOpenArtifactRecord } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";
import { startDaemon } from "../../openArtifact/Daemon.ts";
import { connectHarness } from "../../openArtifact/Harness.ts";
import { toOpenArtifactSummary, type DaemonArtifactView } from "../../openArtifact/Library.ts";
import {
  generateOpenArtifactId,
  registerMovedOpenArtifacts,
  scanProjectOpenArtifacts,
} from "./openArtifactReg.ts";

async function makeTempDir(stack: AsyncDisposableStack, prefix: string): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  stack.defer(() => NodeFSP.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  await NodeFSP.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

describe("projectMove openArtifactReg", () => {
  it("scans project artifacts, blocks external roots, strips host-A private fields, and ignores missing store dirs", async () => {
    await using stack = new AsyncDisposableStack();
    const base = await makeTempDir(stack, "bottega-pm-oa-scan-");
    const homeA = NodePath.join(base, "home-a");
    const workspaceA = NodePath.join(base, "projects", "accounting");
    const worktreeA = NodePath.join(base, "worktrees", "accounting-wt");
    const otherProject = NodePath.join(base, "projects", "unrelated");

    // Missing <homeA>/artifacts directory is treated as empty.
    expect(
      await scanProjectOpenArtifacts({
        openArtifactHome: homeA,
        workspaceRoot: workspaceA,
      }),
    ).toEqual({
      artifacts: [],
      externalArtifactPaths: [],
      hasExternalDependencyNotice: false,
    });

    const inProjectDocRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "ledger-guide");
    const inProjectDataRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "cashflow-dash");
    const externalWorktreeRoot = NodePath.join(worktreeA, ".bottega", "artifacts", "wt-board");
    const externalOtherFolder = NodePath.join(workspaceA, "docs", "outside-bottega-dir");
    const unrelatedRoot = NodePath.join(otherProject, ".bottega", "artifacts", "other-doc");

    await Promise.all([
      NodeFSP.mkdir(inProjectDocRoot, { recursive: true }),
      NodeFSP.mkdir(inProjectDataRoot, { recursive: true }),
      NodeFSP.mkdir(externalWorktreeRoot, { recursive: true }),
      NodeFSP.mkdir(externalOtherFolder, { recursive: true }),
      NodeFSP.mkdir(unrelatedRoot, { recursive: true }),
    ]);

    const id1 = "art_000000001abcdef0123456";
    const id2 = "art_000000002abcdef0123456";
    const idWorktree = "art_000000003abcdef0123456";
    const idOutsideSubdir = "art_000000004abcdef0123456";
    const idUnrelated = "art_000000005abcdef0123456";

    await writeJson(NodePath.join(homeA, "artifacts", `${id1}.json`), {
      id: id1,
      root: inProjectDocRoot,
      project: workspaceA,
      type: "docs",
      typeSource: "bundled",
      typeRelease: "0.32.1",
      owner: { harness: "bottega", session: "thread-a-1", workspace: workspaceA },
      createdBy: { harness: "bottega", session: "thread-a-1" },
      share: { url: "https://share.example/secret" },
      folderId: "fld_local_a",
      title: "2026 Ledger Guide",
      pinnedAt: "2026-12-20T09:00:00.000Z",
      createdAt: "2026-12-20T08:00:00.000Z",
      updatedAt: "2026-12-20T10:00:00.000Z",
      agentSeenAt: "2026-12-20T10:00:00.000Z",
      lastUserEditAt: null,
    });

    await writeJson(NodePath.join(homeA, "artifacts", `${id2}.json`), {
      id: id2,
      root: inProjectDataRoot,
      project: workspaceA,
      type: "data",
      owner: null,
      createdBy: null,
      title: "Cashflow Dashboard",
      pinnedAt: null,
      createdAt: "2026-12-20T08:30:00.000Z",
      updatedAt: "2026-12-20T09:30:00.000Z",
    });

    // Owned by a thread of this project, but stored in a separate worktree -> external blocker!
    await writeJson(NodePath.join(homeA, "artifacts", `${idWorktree}.json`), {
      id: idWorktree,
      root: externalWorktreeRoot,
      project: worktreeA,
      type: "whiteboard",
      owner: { harness: "bottega", session: "thread-a-wt", workspace: worktreeA },
      createdBy: { harness: "bottega", session: "thread-a-wt" },
      title: "Worktree Diagram",
      pinnedAt: null,
      createdAt: "2026-12-20T08:00:00.000Z",
      updatedAt: "2026-12-20T08:00:00.000Z",
    });

    // Stored inside workspaceA, but outside `.bottega/artifacts/` -> external blocker!
    await writeJson(NodePath.join(homeA, "artifacts", `${idOutsideSubdir}.json`), {
      id: idOutsideSubdir,
      root: externalOtherFolder,
      project: workspaceA,
      type: "docs",
      owner: null,
      title: "Outside Folder Doc",
      pinnedAt: null,
      createdAt: "2026-12-20T08:00:00.000Z",
      updatedAt: "2026-12-20T08:00:00.000Z",
    });

    // Belongs to another project -> ignored completely.
    await writeJson(NodePath.join(homeA, "artifacts", `${idUnrelated}.json`), {
      id: idUnrelated,
      root: unrelatedRoot,
      project: otherProject,
      type: "docs",
      owner: null,
      title: "Other Project Doc",
      pinnedAt: null,
      createdAt: "2026-12-20T08:00:00.000Z",
      updatedAt: "2026-12-20T08:00:00.000Z",
    });

    const scanned = await scanProjectOpenArtifacts({
      openArtifactHome: homeA,
      workspaceRoot: workspaceA,
      projectThreadIds: new Set(["thread-a-1", "thread-a-wt"]),
      worktreeRoots: [worktreeA],
      otherProjectRoots: [otherProject],
    });

    expect(scanned.externalArtifactPaths).toEqual(
      [externalOtherFolder, externalWorktreeRoot].toSorted(),
    );
    expect(scanned.hasExternalDependencyNotice).toBe(true);
    expect(scanned.artifacts).toEqual([
      {
        id: id1,
        type: "docs",
        typeSource: "bundled",
        typeRelease: "0.32.1",
        relativeRoot: ".bottega/artifacts/ledger-guide",
        title: "2026 Ledger Guide",
        pinnedAt: "2026-12-20T09:00:00.000Z",
        createdAt: "2026-12-20T08:00:00.000Z",
        updatedAt: "2026-12-20T10:00:00.000Z",
        agentSeenAt: "2026-12-20T10:00:00.000Z",
        lastUserEditAt: null,
      },
      {
        id: id2,
        type: "data",
        relativeRoot: ".bottega/artifacts/cashflow-dash",
        title: "Cashflow Dashboard",
        pinnedAt: null,
        createdAt: "2026-12-20T08:30:00.000Z",
        updatedAt: "2026-12-20T09:30:00.000Z",
      },
    ]);

    // Verify zero machine-A absolute paths, owner, createdBy, share, or folderId leak into sanitized records.
    const serialized = JSON.stringify(scanned.artifacts);
    expect(serialized).not.toContain(workspaceA);
    expect(serialized).not.toContain("thread-a-1");
    expect(serialized).not.toContain("share.example");
    expect(serialized).not.toContain("fld_local_a");
  });

  it("handles ID collisions against both artifacts/ and trash/, updates .artifact.json atomically, and rolls back on mid-batch failure", async () => {
    await using stack = new AsyncDisposableStack();
    const base = await makeTempDir(stack, "bottega-pm-oa-reg-");
    const homeB = NodePath.join(base, "home-b");
    const finalDir = NodePath.join(base, "projects", "accounting-b");

    const artActiveCollisionId = "art_100000001abcdef0123456";
    const artTrashCollisionId = "art_100000002abcdef0123456";
    const artCleanId = "art_100000003abcdef0123456";

    // Pre-populate collisions in both artifacts/ and trash/ on host B.
    const existingActiveRecordPath = NodePath.join(
      homeB,
      "artifacts",
      `${artActiveCollisionId}.json`,
    );
    await writeJson(existingActiveRecordPath, {
      id: artActiveCollisionId,
      root: "/existing/on/b",
      title: "Existing B Artifact",
    });
    await writeJson(NodePath.join(homeB, "trash", `${artTrashCollisionId}.json`), {
      id: artTrashCollisionId,
      root: "/trashed/on/b",
      title: "Trashed B Artifact",
    });

    // Create unpacked artifact folders in finalDir/.bottega/artifacts/.
    const dir1 = NodePath.join(finalDir, ".bottega", "artifacts", "doc-1");
    const dir2 = NodePath.join(finalDir, ".bottega", "artifacts", "doc-2");
    const dir3 = NodePath.join(finalDir, ".bottega", "artifacts", "doc-3");
    await writeJson(NodePath.join(dir1, ".artifact.json"), {
      type: "docs",
      id: artActiveCollisionId,
      release: "0.32.1",
    });
    await writeJson(NodePath.join(dir2, ".artifact.json"), {
      type: "whiteboard",
      id: artTrashCollisionId,
      release: "0.32.1",
    });
    await writeJson(NodePath.join(dir3, ".artifact.json"), {
      type: "docs",
      id: artCleanId,
      release: "0.32.1",
    });

    const makeRecord = (
      id: string,
      type: "docs" | "whiteboard",
      relativeRoot: string,
      title: string,
    ): SanitizedOpenArtifactRecord =>
      ({
        id,
        type,
        typeRelease: "0.32.1",
        relativeRoot,
        title,
        pinnedAt: null,
        createdAt: "2026-12-20T08:00:00.000Z",
        updatedAt: "2026-12-20T09:00:00.000Z",
      }) as SanitizedOpenArtifactRecord;

    const result = await registerMovedOpenArtifacts({
      openArtifactHome: homeB,
      finalDir,
      records: [
        makeRecord(artActiveCollisionId, "docs", ".bottega/artifacts/doc-1", "Doc 1"),
        makeRecord(artTrashCollisionId, "whiteboard", ".bottega/artifacts/doc-2", "Board 2"),
        makeRecord(artCleanId, "docs", ".bottega/artifacts/doc-3", "Doc 3"),
      ],
    });

    expect(result.registeredIds).toHaveLength(3);
    const remapped1 = result.idRemap.get(artActiveCollisionId);
    const remapped2 = result.idRemap.get(artTrashCollisionId);
    expect(remapped1).toBeDefined();
    expect(remapped1).not.toBe(artActiveCollisionId);
    expect(remapped2).toBeDefined();
    expect(remapped2).not.toBe(artTrashCollisionId);
    expect(result.idRemap.has(artCleanId)).toBe(false);
    expect(result.registeredIds).toEqual([remapped1, remapped2, artCleanId]);

    // Existing collided file on host B was NOT overwritten.
    expect(JSON.parse(await NodeFSP.readFile(existingActiveRecordPath, "utf8")).title).toBe(
      "Existing B Artifact",
    );

    // Collided `.artifact.json` markers were updated with the new IDs, preserving `type` and `release`.
    expect(
      JSON.parse(await NodeFSP.readFile(NodePath.join(dir1, ".artifact.json"), "utf8")),
    ).toEqual({
      type: "docs",
      id: remapped1,
      release: "0.32.1",
    });
    expect(
      JSON.parse(await NodeFSP.readFile(NodePath.join(dir2, ".artifact.json"), "utf8")),
    ).toEqual({
      type: "whiteboard",
      id: remapped2,
      release: "0.32.1",
    });

    // Registered JSON on disk has 0o600 permissions, rewritten root/project, and null owner/createdBy.
    const writtenPath3 = NodePath.join(homeB, "artifacts", `${artCleanId}.json`);
    const stat3 = await NodeFSP.lstat(writtenPath3);
    expect(stat3.mode & 0o777).toBe(0o600);
    expect(JSON.parse(await NodeFSP.readFile(writtenPath3, "utf8"))).toMatchObject({
      id: artCleanId,
      root: dir3,
      project: finalDir,
      owner: null,
      createdBy: null,
      title: "Doc 3",
    });

    // Replay idempotency (`dir_moved` crash recovery): replaying the exact same registration
    // batch for finalDir must reuse existing (including remapped) IDs with zero duplicate files.
    const filesBeforeReplay = (await NodeFSP.readdir(NodePath.join(homeB, "artifacts"))).toSorted();
    const replayed = await registerMovedOpenArtifacts({
      openArtifactHome: homeB,
      finalDir,
      records: [
        makeRecord(artActiveCollisionId, "docs", ".bottega/artifacts/doc-1", "Doc 1"),
        makeRecord(artTrashCollisionId, "whiteboard", ".bottega/artifacts/doc-2", "Board 2"),
        makeRecord(artCleanId, "docs", ".bottega/artifacts/doc-3", "Doc 3"),
      ],
    });
    expect(replayed.registeredIds).toEqual(result.registeredIds);
    expect([...replayed.idRemap.entries()]).toEqual([...result.idRemap.entries()]);
    expect((await NodeFSP.readdir(NodePath.join(homeB, "artifacts"))).toSorted()).toEqual(
      filesBeforeReplay,
    );

    // Concurrent imports claiming the same source ID must atomically publish distinct IDs with zero overwrite.
    const concurrentId = "art_700000001abcdef0123456";
    const concurrentFinalA = NodePath.join(base, "projects", "concurrent-a");
    const concurrentFinalB = NodePath.join(base, "projects", "concurrent-b");
    await writeJson(
      NodePath.join(concurrentFinalA, ".bottega", "artifacts", "doc-c", ".artifact.json"),
      { type: "docs", id: concurrentId, release: "0.32.1" },
    );
    await writeJson(
      NodePath.join(concurrentFinalB, ".bottega", "artifacts", "doc-c", ".artifact.json"),
      { type: "docs", id: concurrentId, release: "0.32.1" },
    );
    const fallbackQueue = [
      concurrentId,
      "art_700000002abcdef0123456",
      "art_700000003abcdef0123456",
    ];
    let fallbackIdx = 0;
    const collidingGenerateId = () => fallbackQueue[fallbackIdx++] ?? generateOpenArtifactId();
    const [raceA, raceB] = await Promise.all([
      registerMovedOpenArtifacts({
        openArtifactHome: homeB,
        finalDir: concurrentFinalA,
        generateId: collidingGenerateId,
        records: [makeRecord(concurrentId, "docs", ".bottega/artifacts/doc-c", "Race A")],
      }),
      registerMovedOpenArtifacts({
        openArtifactHome: homeB,
        finalDir: concurrentFinalB,
        generateId: collidingGenerateId,
        records: [makeRecord(concurrentId, "docs", ".bottega/artifacts/doc-c", "Race B")],
      }),
    ]);
    const raceIdA = raceA.registeredIds[0]!;
    const raceIdB = raceB.registeredIds[0]!;
    expect(raceIdA).not.toBe(raceIdB);
    expect([raceIdA, raceIdB]).toContain(concurrentId);
    const savedA = JSON.parse(
      await NodeFSP.readFile(NodePath.join(homeB, "artifacts", `${raceIdA}.json`), "utf8"),
    );
    const savedB = JSON.parse(
      await NodeFSP.readFile(NodePath.join(homeB, "artifacts", `${raceIdB}.json`), "utf8"),
    );
    expect(savedA.title).toBe("Race A");
    expect(savedB.title).toBe("Race B");

    // Concurrent registrations targeting the IDENTICAL artifact root must serialize and reuse one ID (no duplicates).
    const sameRootId = "art_800000001abcdef0123456";
    const sameRootFinalDir = NodePath.join(base, "projects", "concurrent-same-root");
    await writeJson(
      NodePath.join(sameRootFinalDir, ".bottega", "artifacts", "doc-same", ".artifact.json"),
      { type: "docs", id: sameRootId, release: "0.32.1" },
    );
    const filesBeforeSameRoot = new Set(await NodeFSP.readdir(NodePath.join(homeB, "artifacts")));
    const [same1, same2] = await Promise.all([
      registerMovedOpenArtifacts({
        openArtifactHome: homeB,
        finalDir: sameRootFinalDir,
        records: [makeRecord(sameRootId, "docs", ".bottega/artifacts/doc-same", "Same Root")],
      }),
      registerMovedOpenArtifacts({
        openArtifactHome: homeB,
        finalDir: sameRootFinalDir,
        records: [makeRecord(sameRootId, "docs", ".bottega/artifacts/doc-same", "Same Root")],
      }),
    ]);
    expect(same1.registeredIds).toEqual([sameRootId]);
    expect(same2.registeredIds).toEqual([sameRootId]);
    const addedForSameRoot = (await NodeFSP.readdir(NodePath.join(homeB, "artifacts"))).filter(
      (name) => !filesBeforeSameRoot.has(name),
    );
    expect(addedForSameRoot).toEqual([`${sameRootId}.json`]);

    // Mid-batch failure rollback: record #1 collides & updates .artifact.json, record #2 has missing folder!
    const rollbackDir = NodePath.join(finalDir, ".bottega", "artifacts", "rollback-doc");
    const originalMarker = {
      type: "docs",
      id: artActiveCollisionId,
      release: "0.32.1",
    };
    await writeJson(NodePath.join(rollbackDir, ".artifact.json"), originalMarker);
    const allocatedRollbackId = generateOpenArtifactId();

    await expect(
      registerMovedOpenArtifacts({
        openArtifactHome: homeB,
        finalDir,
        generateId: () => allocatedRollbackId,
        records: [
          makeRecord(artActiveCollisionId, "docs", ".bottega/artifacts/rollback-doc", "Rollback 1"),
          makeRecord(
            "art_900000001abcdef0123456",
            "docs",
            ".bottega/artifacts/does-not-exist",
            "Missing 2",
          ),
        ],
      }),
    ).rejects.toThrow(/missing on target/);

    // Both the newly written record AND the `.artifact.json` edit must be rolled back!
    expect(
      NodeFS.existsSync(NodePath.join(homeB, "artifacts", `${allocatedRollbackId}.json`)),
    ).toBe(false);
    expect(
      JSON.parse(await NodeFSP.readFile(NodePath.join(rollbackDir, ".artifact.json"), "utf8")),
    ).toEqual(originalMarker);
  });

  it("scans real Daemon A artifacts and registers them (including remapped collisions) into a live managed-mode Daemon B without restarting or relaxing 409", async () => {
    await using stack = new AsyncDisposableStack();
    const base = await makeTempDir(stack, "bottega-pm-oa-live-");
    const homeA = NodePath.join(base, "machine-a", "open-artifact");
    const projectA = NodePath.join(base, "machine-a", "projects", "accounting");
    const homeB = NodePath.join(base, "machine-b", "open-artifact");
    const projectB = NodePath.join(base, "machine-b", "projects", "accounting-b");

    await Promise.all([
      NodeFSP.mkdir(homeA, { recursive: true }),
      NodeFSP.mkdir(NodePath.join(projectA, ".bottega", "artifacts"), { recursive: true }),
      NodeFSP.mkdir(homeB, { recursive: true }),
      NodeFSP.mkdir(NodePath.join(projectB, ".bottega", "artifacts"), { recursive: true }),
    ]);

    const daemonA = await startDaemon(homeA, {});
    stack.defer(() => daemonA.close());
    const harnessA = await connectHarness(daemonA, async () => ({ opened: true }));
    stack.defer(() => harnessA.close());

    const daemonB = await startDaemon(homeB, {});
    stack.defer(() => daemonB.close());

    const daemonFetch = (
      daemon: { readonly origin: string; readonly token: string },
      route: string,
      body?: unknown,
    ): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> =>
      new Promise((resolve, reject) => {
        const url = new URL(`/api/open-artifacts.${route}`, daemon.origin);
        const payload = body === undefined ? undefined : JSON.stringify(body);
        const req = NodeHttp.request(
          {
            hostname: url.hostname,
            port: Number(url.port),
            path: `${url.pathname}${url.search}`,
            method: payload === undefined ? "GET" : "POST",
            headers: {
              Authorization: `Bearer ${daemon.token}`,
              ...(payload === undefined
                ? {}
                : {
                    "Content-Type": "application/json",
                    "Content-Length": String(Buffer.byteLength(payload)),
                  }),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => {
              const text = Buffer.concat(chunks).toString("utf8");
              resolve({
                status: res.statusCode ?? 0,
                json: JSON.parse(text) as Record<string, unknown>,
              });
            });
          },
        );
        req.once("error", reject);
        if (payload !== undefined) req.write(payload);
        req.end();
      });

    // Before registration: managed mode on Daemon B blocks artifacts.add with 409 and library is empty.
    expect((await daemonFetch(daemonB, "artifacts.add", { folder: projectB })).status).toBe(409);
    expect((await daemonFetch(daemonB, "artifacts")).json.artifacts).toEqual([]);

    // Create two real artifacts on Daemon A inside projectA/.bottega/artifacts/.
    const threadA = ThreadId.make("thread-a-live-1");
    await harnessA.call("session.attach", {
      session: threadA,
      workspace: projectA,
      title: "Accounting on A",
    });
    const pub1 = (await harnessA.call("tools.call", {
      name: "Artifact",
      arguments: {
        action: "publish",
        type_url: "open-artifacts://type/docs",
        title: "Ledger Guide",
        open: "never",
      },
      caller: { session: threadA, workspace: projectA },
    })) as { readonly url: string; readonly root: string };
    const pub2 = (await harnessA.call("tools.call", {
      name: "Artifact",
      arguments: {
        action: "publish",
        type_url: "open-artifacts://type/docs",
        title: "Collided Guide",
        open: "never",
      },
      caller: { session: threadA, workspace: projectA },
    })) as { readonly url: string; readonly root: string };

    const docId = pub1.url.split("/").at(-1)!;
    const collidedId = pub2.url.split("/").at(-1)!;
    expect((await daemonFetch(daemonA, "artifacts.blank", { id: docId })).status).toBe(200);
    expect((await daemonFetch(daemonA, "artifacts.blank", { id: collidedId })).status).toBe(200);
    expect(
      (await daemonFetch(daemonA, "artifacts.update", { id: docId, pinned: true })).status,
    ).toBe(200);

    // Scan and desensitize directly from Daemon A's real on-disk 0.32.1 store.
    const scannedA = await scanProjectOpenArtifacts({
      openArtifactHome: homeA,
      workspaceRoot: projectA,
      projectThreadIds: new Set([threadA]),
    });
    expect(scannedA.externalArtifactPaths).toEqual([]);
    expect(scannedA.artifacts.map((a) => a.id).toSorted()).toEqual([docId, collidedId].toSorted());

    // Copy artifact folders to projectB/.bottega/artifacts/ and inject a trash collision on B.
    for (const record of scannedA.artifacts) {
      await NodeFSP.cp(
        NodePath.join(projectA, ...record.relativeRoot.split("/")),
        NodePath.join(projectB, ...record.relativeRoot.split("/")),
        { recursive: true },
      );
    }
    await writeJson(NodePath.join(homeB, "trash", `${collidedId}.json`), {
      id: collidedId,
      root: "/trashed/prior",
      title: "Prior Trashed",
    });

    // Register into the ALREADY-RUNNING Daemon B with zero restart!
    const reg = await registerMovedOpenArtifacts({
      openArtifactHome: homeB,
      finalDir: projectB,
      records: scannedA.artifacts,
    });

    const remappedId = reg.idRemap.get(collidedId)!;
    expect(remappedId).toBeDefined();
    expect(remappedId).not.toBe(collidedId);
    expect(reg.registeredIds.toSorted()).toEqual([docId, remappedId].toSorted());

    // Live Daemon B immediately lists both artifacts with zero restart!
    const listed = await daemonFetch(daemonB, "artifacts");
    expect(listed.status).toBe(200);
    const views = listed.json.artifacts as DaemonArtifactView[];
    expect(views.map((v) => v.id).toSorted()).toEqual([docId, remappedId].toSorted());

    // Library.toOpenArtifactSummary maps both cleanly to projectB with threadState = "none".
    const projectRowB = {
      projectId: ProjectId.make("proj-b-accounting"),
      title: "记账（来自 MacBook）",
      workspaceRoot: projectB,
      createdAt: "2026-12-20T00:00:00.000Z",
    } as never;
    const summaries = views.map((v) => toOpenArtifactSummary(v, [projectRowB], null, null));
    expect(summaries.find((s) => s?.id === docId)).toMatchObject({
      projectId: ProjectId.make("proj-b-accounting"),
      threadId: null,
      threadState: "none",
      pinned: true,
    });
    expect(summaries.find((s) => s?.id === remappedId)).toMatchObject({
      projectId: ProjectId.make("proj-b-accounting"),
      threadId: null,
      threadState: "none",
      pinned: false,
    });

    // Both copied artifacts open cleanly through Daemon B, and managed mode still enforces 409!
    for (const id of [docId, remappedId]) {
      const opened = await daemonFetch(daemonB, "artifacts.open", { id, host: false });
      expect(opened.status).toBe(200);
      expect(typeof opened.json.view_url).toBe("string");
    }
    expect((await daemonFetch(daemonB, "artifacts.add", { folder: projectB })).status).toBe(409);
  });
});
