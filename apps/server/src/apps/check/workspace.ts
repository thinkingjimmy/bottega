/**
 * [INPUT]: The checked manifest, simulated read-only state and optional host package policy.
 * [OUTPUT]: A disposable, synthetic project with the same path, version and transfer checks as live Apps.
 * [POS]: One private root and permission authority per browser check pass. No project registry or saved grants.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Mirror the disk service in an isolated temporary directory.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { AuthSessionId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  decodeWorkspaceCall,
  validAppPath,
  workspaceContext,
  type AppManifest,
  type ProjectWriteLimit,
  type ProjectFileRef,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import { appError } from "../AppPaths.ts";
import { resolveRoot } from "../WorkspaceDisk.ts";
import { workspaceFileLockLayer } from "../WorkspaceFileLock.ts";
import { makeWorkspaceFiles } from "../WorkspaceFiles.ts";
import { describe, publishedLimits, type WorkspaceState } from "../WorkspacePermissions.ts";

export const makeCheckWorkspace = Effect.fn("AppCheck.workspace")(function* (
  manifest: AppManifest,
  empty: boolean,
  installed?: readonly ProjectWriteLimit[],
) {
  const files = manifest.projectFiles;
  if (!files) return;
  const dir = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-check-files-")),
      catch: () => appError("Could not create the check workspace."),
    }),
    (root) => Effect.promise(() => NodeFSP.rm(root, { recursive: true, force: true })),
  );
  const root = yield* Effect.tryPromise({
    try: async () => {
      const directories = new Set([
        ...files.read,
        ...(files.write ?? []),
        "notes",
        "content/zh",
        "public/images/websites",
      ]);
      for (const path of directories) {
        if (!validAppPath(path, true)) throw appError("Invalid check directory.");
        const target = NodePath.join(dir, path);
        await NodeFSP.mkdir(target, { recursive: true });
        if (path !== "public/images/websites") {
          const filename =
            path === "." ? "README.md" : path === "content/zh" ? "demo.mdx" : "demo.md";
          await NodeFSP.writeFile(NodePath.join(target, filename), "# Demo\n\nA synthetic note.\n");
        }
      }
      await NodeFSP.writeFile(
        NodePath.join(dir, "public/images/websites/example.png"),
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      );
      return resolveRoot(dir);
    },
    catch: () => appError("Could not prepare synthetic project files."),
  });
  const service = yield* makeWorkspaceFiles.pipe(Effect.provide(workspaceFileLockLayer));
  const version = {
    snapshotId: "check-snapshot",
    activationId: "check-activation",
    grantRevision: 1,
  };
  const state: WorkspaceState = {
    root,
    files,
    version,
    limits: installed ?? publishedLimits,
    prior: {
      reads: files.read,
      writes: files.write ?? [],
      deniedReads: [],
      deniedWrites: [],
      viewOnly: empty,
    },
    save: () => Effect.fail({ status: "permission_denied" }),
  };
  const client = {
    sessionId: AuthSessionId.make("check"),
    connection: "check",
    canRead: true,
    canManage: !empty,
    surface: Effect.succeed("desktop" as const),
  };
  const api = service.handlers(client, () =>
    Effect.succeed({ load: Effect.succeed(state), locked: (run) => run }),
  );
  const projectId = ProjectId.make("synthetic-project");
  const ref: ProjectFileRef = installed
    ? {
        kind: "installedProject",
        installationId: "inst_checkproject",
        bindingId: "check-binding",
        projectId,
      }
    : { kind: "project", appId: manifest.id, projectId };
  const context = workspaceContext(describe(state, !empty));
  const run = Effect.runPromiseWith(yield* Effect.context<never>());
  async function dispatch(method: string, params: unknown) {
    const op = decodeWorkspaceCall(method, params);
    if (!op) return { status: "permission_denied" as const };
    return op.kind === "read"
      ? run(api[WS_METHODS.appsWorkspaceRead]({ ref, version, request: op.request }))
      : run(api[WS_METHODS.appsWorkspaceWrite]({ ref, version, request: op.request }));
  }
  return { context, dispatch };
});
