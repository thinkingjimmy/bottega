/**
 * [INPUT]: Temporary project and external directories with regular files, folders, and symlinks.
 * [OUTPUT]: Verifies strict realpath workspace boundary enforcement, project-root resolution, and file-only search handler scoping.
 * [POS]: Unit tests for server-side App/Base project file resolution and search handlers.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Filesystem fixture setup uses real directories and symlinks.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { describe, expect, it } from "@effect/vitest";
import { makeAppProjectFileHandlers } from "./AppProjectFileHandlers.ts";
import { resolveProjectFile } from "./AppProjectFiles.ts";

async function withTempDirs<A>(
  run: (dirs: { root: string; workspace: string; outside: string }) => Promise<A>,
): Promise<A> {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-project-files-"));
  const workspace = NodePath.join(root, "workspace");
  const outside = NodePath.join(root, "outside");
  await Promise.all([
    NodeFSP.mkdir(workspace, { recursive: true }),
    NodeFSP.mkdir(outside, { recursive: true }),
  ]);
  try {
    return await run({ root, workspace, outside });
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
}

describe("resolveProjectFile", () => {
  it("resolves existing workspace files and normalizes leading ./", async () => {
    await withTempDirs(async ({ workspace }) => {
      const skillDir = NodePath.join(workspace, ".agents/skills/find-clean-domain");
      await NodeFSP.mkdir(skillDir, { recursive: true });
      await NodeFSP.writeFile(NodePath.join(skillDir, "SKILL.md"), "# Skill\n");

      expect(
        await resolveProjectFile({
          workspaceRoot: workspace,
          path: ".agents/skills/find-clean-domain/SKILL.md",
        }),
      ).toEqual({
        status: "ok",
        relativePath: ".agents/skills/find-clean-domain/SKILL.md",
      });

      expect(
        await resolveProjectFile({
          workspaceRoot: workspace,
          path: "./.agents/skills/find-clean-domain/SKILL.md",
        }),
      ).toEqual({
        status: "ok",
        relativePath: ".agents/skills/find-clean-domain/SKILL.md",
      });
    });
  });

  it("reports missing files and directories cleanly without throwing", async () => {
    await withTempDirs(async ({ workspace }) => {
      await NodeFSP.mkdir(NodePath.join(workspace, "docs"), { recursive: true });

      expect(
        await resolveProjectFile({ workspaceRoot: workspace, path: "docs/missing.md" }),
      ).toEqual({ status: "not_found" });

      expect(await resolveProjectFile({ workspaceRoot: workspace, path: "docs" })).toEqual({
        status: "not_a_file",
      });
    });
  });

  it("rejects traversal, absolute paths, invalid characters, and escaping symlinks", async () => {
    await withTempDirs(async ({ workspace, outside }) => {
      const secretFile = NodePath.join(outside, "secret.txt");
      await NodeFSP.writeFile(secretFile, "top-secret");
      await NodeFSP.writeFile(NodePath.join(workspace, "real.md"), "ok");

      // Symlink pointing outside workspace
      await NodeFSP.symlink(secretFile, NodePath.join(workspace, "escape-file.md"));
      // Directory symlink pointing outside workspace
      await NodeFSP.symlink(outside, NodePath.join(workspace, "escape-dir"));
      // Broken symlink pointing outside workspace
      await NodeFSP.symlink(
        NodePath.join(outside, "does-not-exist.txt"),
        NodePath.join(workspace, "broken-escape.md"),
      );
      // Symlink staying inside workspace
      await NodeFSP.symlink(
        NodePath.join(workspace, "real.md"),
        NodePath.join(workspace, "inside-link.md"),
      );

      expect(
        await resolveProjectFile({ workspaceRoot: workspace, path: "../outside/secret.txt" }),
      ).toEqual({ status: "outside_workspace" });
      expect(await resolveProjectFile({ workspaceRoot: workspace, path: secretFile })).toEqual({
        status: "outside_workspace",
      });
      expect(await resolveProjectFile({ workspaceRoot: workspace, path: "real.md\0.txt" })).toEqual(
        { status: "invalid_path" },
      );
      expect(
        await resolveProjectFile({ workspaceRoot: workspace, path: "escape-file.md" }),
      ).toEqual({ status: "outside_workspace" });
      expect(
        await resolveProjectFile({ workspaceRoot: workspace, path: "escape-dir/secret.txt" }),
      ).toEqual({ status: "outside_workspace" });
      expect(
        await resolveProjectFile({ workspaceRoot: workspace, path: "broken-escape.md" }),
      ).toEqual({ status: "outside_workspace" });
      expect(
        await resolveProjectFile({ workspaceRoot: workspace, path: "inside-link.md" }),
      ).toEqual({
        status: "ok",
        relativePath: "inside-link.md",
      });
    });
  });
});

describe("makeAppProjectFileHandlers", () => {
  it.effect(
    "resolves files against the project workspaceRoot and passes kind: file to workspaceEntries.search",
    () =>
      Effect.gen(function* () {
        const root = yield* Effect.acquireRelease(
          Effect.promise(() =>
            NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-project-files-")),
          ),
          (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
        );
        const workspace = NodePath.join(root, "workspace");
        yield* Effect.promise(async () => {
          await NodeFSP.mkdir(workspace, { recursive: true });
          await NodeFSP.writeFile(NodePath.join(workspace, "main.md"), "main");
        });

        const projectA = ProjectId.make("project-a");
        const projectMissing = ProjectId.make("project-missing");
        const searchInputs: unknown[] = [];

        const handlers = makeAppProjectFileHandlers({
          projectStore: {
            get: (id: ProjectId) =>
              Effect.succeed(
                id === projectA
                  ? Option.some({ projectId: projectA, workspaceRoot: workspace } as never)
                  : Option.none(),
              ),
          } as never,
          workspaceEntries: {
            search: (input: unknown) => {
              searchInputs.push(input);
              return Effect.succeed({
                entries: [
                  { path: ".agents/skills/demo/SKILL.md", kind: "file" as const },
                  { path: "../escape.md", kind: "file" as const },
                ],
                truncated: false,
              });
            },
          } as never,
        });

        expect(
          yield* handlers[WS_METHODS.appsResolveProjectFile]({
            projectId: projectA,
            path: "main.md",
          }),
        ).toEqual({ status: "ok", relativePath: "main.md" });

        expect(
          yield* handlers[WS_METHODS.appsResolveProjectFile]({
            projectId: projectMissing,
            path: "main.md",
          }),
        ).toEqual({ status: "unavailable" });

        expect(
          yield* handlers[WS_METHODS.appsSearchProjectFiles]({
            projectId: projectA,
            query: "skill",
            limit: 10,
          }),
        ).toEqual({
          entries: [{ path: ".agents/skills/demo/SKILL.md", parentPath: ".agents/skills/demo" }],
          truncated: false,
        });
        expect(searchInputs).toEqual([{ cwd: workspace, query: "skill", limit: 10, kind: "file" }]);
      }),
  );
});
