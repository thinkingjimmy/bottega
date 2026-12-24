/**
 * [INPUT]: Two real OS child processes running `projectMoveRuntimeFixture.ts` over loopback HTTP + on-disk SQLite WAL databases.
 * [OUTPUT]: End-to-end real `SIGKILL` crash & cancellation convergence verification covering all 9 scenarios from `verification.md` plus `exportReadOnlyArchive`.
 * [POS]: Real dual-process crash-recovery suite for Bottega project move PR 3.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Spawns real Node 24 child processes and inspects on-disk SQLite and tar backups after SIGKILL.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import type * as NodeStream from "node:stream";
import { expect, it } from "@effect/vitest";
import {
  PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX,
  PROJECT_MOVE_CHUNK_BYTES,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import { packProjectArchive } from "./archive.ts";
import {
  RUNTIME_FIXTURE_PATH,
  type SourceFixtureArgs,
  type TargetFixtureArgs,
} from "./projectMoveRuntimeFixture.ts";

interface FixtureEvent {
  readonly event: string;
  readonly [key: string]: unknown;
}

function httpRequest(
  url: string,
  options: {
    readonly method: string;
    readonly headers?: Record<string, string>;
    readonly body?: string | Uint8Array;
  },
): Promise<{ readonly status: number; readonly json: () => unknown }> {
  return new Promise((resolve, reject) => {
    const req = NodeHttp.request(
      url,
      { method: options.method, headers: options.headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: res.statusCode ?? 0,
            json: () => JSON.parse(text) as unknown,
          });
        });
      },
    );
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

class RunningHost {
  readonly child: NodeChildProcess.ChildProcessByStdio<
    NodeStream.Writable,
    NodeStream.Readable,
    null
  >;
  readonly exited: Promise<readonly [number | null, NodeJS.Signals | null]>;
  private readonly lines: AsyncIterator<string>;

  constructor(args: SourceFixtureArgs | TargetFixtureArgs) {
    this.child = NodeChildProcess.spawn(
      process.execPath,
      [RUNTIME_FIXTURE_PATH, JSON.stringify(args)],
      {
        stdio: ["pipe", "pipe", "inherit"],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      },
    );
    this.exited = NodeEvents.EventEmitter.once(this.child, "exit") as unknown as Promise<
      readonly [number | null, NodeJS.Signals | null]
    >;
    this.lines = NodeReadline.createInterface({ input: this.child.stdout })[Symbol.asyncIterator]();
  }

  private readonly seenEvents: FixtureEvent[] = [];

  async nextEvent(): Promise<FixtureEvent> {
    while (true) {
      const next = await this.lines.next();
      if (next.done) {
        throw new Error(
          `Fixture process stdout closed before emitting expected event. Seen events: ${JSON.stringify(this.seenEvents)}`,
        );
      }
      const trimmed = next.value.trim();
      if (!trimmed.startsWith("{")) continue;
      const ev = JSON.parse(trimmed) as FixtureEvent;
      this.seenEvents.push(ev);
      return ev;
    }
  }

  async waitForEvent(name: string): Promise<FixtureEvent> {
    while (true) {
      const ev = await this.nextEvent();
      if (ev.event === "fatal" || ev.event === "error") {
        throw new Error(`Fixture ${ev.event}: ${JSON.stringify(ev)}`);
      }
      if (ev.event === name) return ev;
    }
  }

  kill(signal: NodeJS.Signals): void {
    this.child.kill(signal);
  }

  async stop(): Promise<void> {
    this.child.stdin.end();
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.child.kill("SIGTERM");
    }
    await this.exited;
  }
}

async function createScenarioDirs(prefix: string): Promise<{
  readonly root: string;
  readonly baseDirA: string;
  readonly baseDirB: string;
  readonly dbPathA: string;
  readonly dbPathB: string;
  readonly wsA: string;
  readonly commitLogPath: string;
  readonly cleanup: () => Promise<void>;
}> {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  const baseDirA = NodePath.join(root, "host-a");
  const baseDirB = NodePath.join(root, "host-b");
  const wsA = NodePath.join(root, "workspace-a");
  await NodeFSP.mkdir(baseDirA, { recursive: true });
  await NodeFSP.mkdir(baseDirB, { recursive: true });
  await NodeFSP.mkdir(wsA, { recursive: true });
  await NodeFSP.writeFile(NodePath.join(wsA, "README.md"), "# Moved Project\n");
  await NodeFSP.writeFile(NodePath.join(wsA, "notes.txt"), "important data\n");
  const commitLogPath = NodePath.join(root, "commit-calls.log");
  await NodeFSP.writeFile(commitLogPath, "");
  return {
    root,
    baseDirA,
    baseDirB,
    dbPathA: NodePath.join(baseDirA, "state.sqlite"),
    dbPathB: NodePath.join(baseDirB, "state.sqlite"),
    wsA,
    commitLogPath,
    cleanup: () => NodeFSP.rm(root, { recursive: true, force: true }),
  };
}

function readCommitLogCount(path: string): number {
  const content = NodeFS.readFileSync(path, "utf8").trim();
  return content.length === 0 ? 0 : content.split("\n").length;
}

const TOKEN = "runtime-peer-token";

it.live(
  "Scenario 1 & Bonus: A SIGKILL after commit_pending before /commit -> exportReadOnlyArchive works -> restart tombstones B, unlocks A, late /commit returns 409",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s1-");
      const target = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
      });
      try {
        const ready = await target.waitForEvent("ready");
        const targetUrl = `http://127.0.0.1:${String(ready.port)}`;

        // 1. Source A starts and SIGKILLs immediately after persisting commit_pending (before sending /commit).
        const source1 = new RunningHost({
          role: "source",
          action: "start",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s1",
          targetUrl,
          targetToken: TOKEN,
          killAtStage: "after_commit_pending_persisted",
        });
        const killing = await source1.waitForEvent("killing");
        const moveId = String(killing.moveId);
        const [, signal] = await source1.exited;
        expect(signal).toBe("SIGKILL");
        expect(readCommitLogCount(env.commitLogPath)).toBe(0);

        // Bonus: While stuck in commit_pending, user can export a read-only .tar backup!
        const exporter = new RunningHost({
          role: "source",
          action: "export-readonly",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s1",
          targetUrl,
          targetToken: TOKEN,
        });
        const exported = await exporter.waitForEvent("exported");
        await exporter.exited;
        const exp = exported.exported as { archivePath: string; sizeBytes: number; sha256: string };
        expect(NodeFS.existsSync(exp.archivePath)).toBe(true);
        expect(exp.sizeBytes).toBeGreaterThan(0);
        expect(exp.sha256).toMatch(/^[0-9a-f]{64}$/);

        // 2. Restart A -> recoverOutgoingOnStartup sees B is still `receiving`, sends /abort tombstone, unlocks A!
        const source2 = new RunningHost({
          role: "source",
          action: "recover",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s1",
          targetUrl,
          targetToken: TOKEN,
        });
        const done = await source2.waitForEvent("done");
        await source2.exited;
        expect(done.fenced).toBe(false);
        expect(done.movedOut).toBe(false);
        expect(done.outgoing).toEqual([]);

        // 3. A delayed /commit arriving on B afterwards MUST get 409 move_tombstoned!
        const lateCommit = await httpRequest(
          `${targetUrl}${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/${encodeURIComponent(moveId)}/commit`,
          { method: "POST", headers: { authorization: `Bearer ${TOKEN}` } },
        );
        expect(lateCommit.status).toBe(409);
        expect(lateCommit.json()).toMatchObject({ error: "move_tombstoned" });
      } finally {
        await target.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenario 2: A persists cancel_requested=1 + cancelling then SIGKILL -> restart NEVER calls /commit and converges to unlocked active",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s2-");
      const target = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
      });
      try {
        const ready = await target.waitForEvent("ready");
        const targetUrl = `http://127.0.0.1:${String(ready.port)}`;

        const source1 = new RunningHost({
          role: "source",
          action: "start-cancel-commit-pending",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s2",
          targetUrl,
          targetToken: TOKEN,
          killAtStage: "after_cancel_persisted",
        });
        await source1.waitForEvent("killing");
        const [, signal] = await source1.exited;
        expect(signal).toBe("SIGKILL");
        expect(readCommitLogCount(env.commitLogPath)).toBe(0);

        // Restart A: hard invariant -> ZERO /commit requests may ever be sent!
        const source2 = new RunningHost({
          role: "source",
          action: "recover",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s2",
          targetUrl,
          targetToken: TOKEN,
        });
        const done = await source2.waitForEvent("done");
        await source2.exited;
        expect(readCommitLogCount(env.commitLogPath)).toBe(0);
        expect(done.fenced).toBe(false);
        expect(done.movedOut).toBe(false);
      } finally {
        await target.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenario 3: B SIGKILL before dir_moved -> B restart cleans staging and marks aborted -> A unlocks active",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s3-");
      const target1 = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
        killAtStage: "before_dir_moved",
      });
      let target2: RunningHost | undefined;
      try {
        const ready1 = await target1.waitForEvent("ready");
        const targetUrl1 = `http://127.0.0.1:${String(ready1.port)}`;

        const source1 = new RunningHost({
          role: "source",
          action: "start",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s3",
          targetUrl: targetUrl1,
          targetToken: TOKEN,
        });
        await target1.waitForEvent("killing");
        const [, bSignal] = await target1.exited;
        expect(bSignal).toBe("SIGKILL");
        await source1.waitForEvent("done");
        await source1.exited;

        // Restart B -> recoverIncomingOnStartup cleans staging and marks move aborted.
        target2 = new RunningHost({
          role: "target",
          baseDir: env.baseDirB,
          dbPath: env.dbPathB,
          token: TOKEN,
          commitLogPath: env.commitLogPath,
        });
        const ready2 = await target2.waitForEvent("ready");
        expect(ready2.projectCount).toBe(0);
        expect(ready2.stagingEntries).toEqual([]);
        const targetUrl2 = `http://127.0.0.1:${String(ready2.port)}`;

        // A rechecks against restarted B -> sees `aborted` -> unlocks cleanly!
        const source2 = new RunningHost({
          role: "source",
          action: "recover",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s3",
          targetUrl: targetUrl2,
          targetToken: TOKEN,
        });
        const done = await source2.waitForEvent("done");
        await source2.exited;
        expect(done.fenced).toBe(false);
        expect(done.movedOut).toBe(false);
      } finally {
        await target1.stop();
        if (target2 !== undefined) await target2.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenario 4: B SIGKILL after dir_moved + fs.rename before registration -> B restart completes idempotently (1 project, 0 staging orphans) -> A converges moved_out",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s4-");
      const target1 = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
        killAtStage: "after_dir_moved",
      });
      let target2: RunningHost | undefined;
      try {
        const ready1 = await target1.waitForEvent("ready");
        const targetUrl1 = `http://127.0.0.1:${String(ready1.port)}`;

        const source1 = new RunningHost({
          role: "source",
          action: "start",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s4",
          targetUrl: targetUrl1,
          targetToken: TOKEN,
        });
        await target1.waitForEvent("killing");
        const [, bSignal] = await target1.exited;
        expect(bSignal).toBe("SIGKILL");
        await source1.waitForEvent("done");
        await source1.exited;

        // Restart B -> recoverIncomingOnStartup finishes project/settings/origin registration & cleans staging!
        target2 = new RunningHost({
          role: "target",
          baseDir: env.baseDirB,
          dbPath: env.dbPathB,
          token: TOKEN,
          commitLogPath: env.commitLogPath,
        });
        const ready2 = await target2.waitForEvent("ready");
        expect(ready2.projectCount).toBe(1);
        expect(ready2.originCount).toBe(1);
        expect(ready2.stagingEntries).toEqual([]);
        const targetUrl2 = `http://127.0.0.1:${String(ready2.port)}`;

        // A recovers against restarted B -> converges to moved_out!
        const source2 = new RunningHost({
          role: "source",
          action: "recover",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s4",
          targetUrl: targetUrl2,
          targetToken: TOKEN,
        });
        const done = await source2.waitForEvent("done");
        await source2.exited;
        expect(done.movedOut).toBe(true);
        expect((done.movedOutList as unknown[]).length).toBe(1);
      } finally {
        await target1.stop();
        if (target2 !== undefined) await target2.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenario 5: B SIGKILL after registration before replying committed -> B restart finishes committed -> A converges moved_out keeping tasks & autoPull disabled",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s5-");
      const target1 = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
        killAtStage: "after_registered",
      });
      let target2: RunningHost | undefined;
      try {
        const ready1 = await target1.waitForEvent("ready");
        const targetUrl1 = `http://127.0.0.1:${String(ready1.port)}`;

        const source1 = new RunningHost({
          role: "source",
          action: "start",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s5",
          targetUrl: targetUrl1,
          targetToken: TOKEN,
          seedTasks: true,
        });
        await target1.waitForEvent("killing");
        const [, bSignal] = await target1.exited;
        expect(bSignal).toBe("SIGKILL");
        await source1.waitForEvent("done");
        await source1.exited;

        target2 = new RunningHost({
          role: "target",
          baseDir: env.baseDirB,
          dbPath: env.dbPathB,
          token: TOKEN,
          commitLogPath: env.commitLogPath,
        });
        const ready2 = await target2.waitForEvent("ready");
        expect(ready2.projectCount).toBe(1);
        expect(ready2.originCount).toBe(1);
        const targetUrl2 = `http://127.0.0.1:${String(ready2.port)}`;

        const source2 = new RunningHost({
          role: "source",
          action: "recover",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s5",
          targetUrl: targetUrl2,
          targetToken: TOKEN,
        });
        const done = await source2.waitForEvent("done");
        await source2.exited;
        expect(done.movedOut).toBe(true);
        expect(done.effectiveAutoPull).toBe(false);
        const tasks = done.tasks as Array<{ id: string; enabled: boolean }>;
        expect(tasks.every((t) => !t.enabled)).toBe(true);
      } finally {
        await target1.stop();
        if (target2 !== undefined) await target2.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenario 6: A SIGKILL after target accepts /commit while HTTP response is withheld -> A restart polls /status and converges to moved_out",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s6-");
      const target = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
        holdCommitResponseAfterAccept: true,
      });
      try {
        const ready = await target.waitForEvent("ready");
        const targetUrl = `http://127.0.0.1:${String(ready.port)}`;

        const source1 = new RunningHost({
          role: "source",
          action: "start",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s6",
          targetUrl,
          targetToken: TOKEN,
        });
        // Target accepted /commit and is withholding the HTTP response -> kill A before any receipt arrives.
        await target.waitForEvent("commit_accepted");
        source1.kill("SIGKILL");
        const [, signal] = await source1.exited;
        expect(signal).toBe("SIGKILL");

        const source2 = new RunningHost({
          role: "source",
          action: "recover",
          baseDir: env.baseDirA,
          dbPath: env.dbPathA,
          workspaceRoot: env.wsA,
          projectId: "project:s6",
          targetUrl,
          targetToken: TOKEN,
        });
        const done = await source2.waitForEvent("done");
        await source2.exited;
        expect(done.movedOut).toBe(true);
        expect(done.outgoing).toEqual([]);
      } finally {
        await target.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenarios 7a & 7b: /commit vs /abort mutual exclusion on B (commit wins or abort tombstone wins cleanly)",
  () =>
    Effect.promise(async () => {
      const env = await createScenarioDirs("bottega-pm-s7-");
      const target = new RunningHost({
        role: "target",
        baseDir: env.baseDirB,
        dbPath: env.dbPathB,
        token: TOKEN,
        commitLogPath: env.commitLogPath,
      });
      try {
        const ready = await target.waitForEvent("ready");
        const targetUrl = `http://127.0.0.1:${String(ready.port)}`;
        const api = (path: string) => `${targetUrl}${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}${path}`;
        const authHeader = { authorization: `Bearer ${TOKEN}` };

        const uploadSample = async (moveId: string) => {
          const tarPath = NodePath.join(env.root, `${moveId}.tar`);
          const packed = await packProjectArchive({
            workspaceRoot: env.wsA,
            outputTarPath: tarPath,
            moveId: moveId as never,
            sourceEnvironmentId: "env:source-a" as never,
            sourceLabel: "Source A",
            sourceProjectId: `project:${moveId}` as never,
            project: { title: moveId, hasCustomTitle: true, projectIcon: null, pinnedAt: null },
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
          });
          const bytes = await NodeFSP.readFile(tarPath);
          const initRes = await httpRequest(api("/init"), {
            method: "POST",
            headers: { ...authHeader, "content-type": "application/json" },
            body: JSON.stringify({
              moveId,
              manifest: packed.manifest,
              chunkSize: PROJECT_MOVE_CHUNK_BYTES,
              totalChunks: 1,
            }),
          });
          expect(initRes.status).toBe(200);
          const chunkSha = NodeCrypto.createHash("sha256").update(bytes).digest("hex");
          const putRes = await httpRequest(api(`/${moveId}/chunks/0`), {
            method: "PUT",
            headers: {
              ...authHeader,
              "x-chunk-sha256": chunkSha,
              "content-length": String(bytes.byteLength),
            },
            body: bytes,
          });
          expect(putRes.status).toBe(200);
        };

        // 7a: Concurrent /commit and /abort on a fully uploaded move — verify mutually consistent terminal states.
        await uploadSample("pm_s7a_race");
        const [commitRes, abortRes] = await Promise.all([
          httpRequest(api("/pm_s7a_race/commit"), { method: "POST", headers: authHeader }),
          httpRequest(api("/pm_s7a_race/abort"), { method: "POST", headers: authHeader }),
        ]);
        const commitBody = commitRes.json() as { state?: string; error?: string };
        const abortBody = abortRes.json() as { state?: string; error?: string };
        const commitWon = commitRes.status === 202 || commitRes.status === 200;
        const abortWon = abortRes.status === 200 && commitRes.status === 409;
        expect(commitWon || abortWon).toBe(true);
        if (commitWon) {
          expect(["committing", "committed"]).toContain(commitBody.state);
          if (abortRes.status === 409) {
            expect(abortBody.error).toBe("commit_in_progress");
          } else {
            expect(abortRes.status).toBe(200);
            expect(abortBody.state).toBe("committed");
          }
        } else {
          expect(commitBody.error).toBe("move_tombstoned");
          expect(abortBody.state).toBe("aborted");
        }

        // 7b: Explicit abort first -> /commit MUST fail with 409 move_tombstoned!
        await uploadSample("pm_s7b_abort_first");
        const ab = await httpRequest(api("/pm_s7b_abort_first/abort"), {
          method: "POST",
          headers: authHeader,
        });
        expect(ab.status).toBe(200);
        expect(ab.json()).toMatchObject({ state: "aborted" });

        const cm = await httpRequest(api("/pm_s7b_abort_first/commit"), {
          method: "POST",
          headers: authHeader,
        });
        expect(cm.status).toBe(409);
        expect(cm.json()).toMatchObject({ error: "move_tombstoned" });
      } finally {
        await target.stop();
        await env.cleanup();
      }
    }),
);

it.live(
  "Scenarios 8 & 9 (Extra A & B): Concurrent dual start allows only 1 lease; SIGKILL after pausing tasks restores ONLY originally enabled task & autoPull",
  () =>
    Effect.promise(async () => {
      // Scenario 8 (Extra A): Dual start race on same project.
      {
        const env = await createScenarioDirs("bottega-pm-s8-");
        const target = new RunningHost({
          role: "target",
          baseDir: env.baseDirB,
          dbPath: env.dbPathB,
          token: TOKEN,
          commitLogPath: env.commitLogPath,
        });
        try {
          const ready = await target.waitForEvent("ready");
          const targetUrl = `http://127.0.0.1:${String(ready.port)}`;
          const source = new RunningHost({
            role: "source",
            action: "dual-start",
            baseDir: env.baseDirA,
            dbPath: env.dbPathA,
            workspaceRoot: env.wsA,
            projectId: "project:s8",
            targetUrl,
            targetToken: TOKEN,
          });
          const res = await source.waitForEvent("dual_start_result");
          await source.exited;
          expect(res.successes).toBe(1);
          expect(res.failures).toEqual(["ProjectMoveInProgressError"]);
        } finally {
          await target.stop();
          await env.cleanup();
        }
      }

      // Scenario 9 (Extra B): SIGKILL right after pausing tasks & autoPull before commit -> restart restores ONLY originally enabled task + autoPull!
      {
        const env = await createScenarioDirs("bottega-pm-s9-");
        const target = new RunningHost({
          role: "target",
          baseDir: env.baseDirB,
          dbPath: env.dbPathB,
          token: TOKEN,
          commitLogPath: env.commitLogPath,
        });
        try {
          const ready = await target.waitForEvent("ready");
          const targetUrl = `http://127.0.0.1:${String(ready.port)}`;

          const source1 = new RunningHost({
            role: "source",
            action: "start",
            baseDir: env.baseDirA,
            dbPath: env.dbPathA,
            workspaceRoot: env.wsA,
            projectId: "project:s9",
            targetUrl,
            targetToken: TOKEN,
            seedTasks: true,
            killAtStage: "after_tasks_paused",
          });
          await source1.waitForEvent("killing");
          const [, signal] = await source1.exited;
          expect(signal).toBe("SIGKILL");

          const source2 = new RunningHost({
            role: "source",
            action: "recover",
            baseDir: env.baseDirA,
            dbPath: env.dbPathA,
            workspaceRoot: env.wsA,
            projectId: "project:s9",
            targetUrl,
            targetToken: TOKEN,
          });
          const done = await source2.waitForEvent("done");
          await source2.exited;

          expect(done.fenced).toBe(false);
          expect(done.movedOut).toBe(false);
          expect(done.effectiveAutoPull).toBe(true);
          const tasks = done.tasks as Array<{ id: string; enabled: boolean }>;
          expect(tasks.find((t) => t.id === "task:enabled-orig")?.enabled).toBe(true);
          expect(tasks.find((t) => t.id === "task:disabled-orig")?.enabled).toBe(false);
        } finally {
          await target.stop();
          await env.cleanup();
        }
      }
    }),
);
