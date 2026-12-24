/**
 * [INPUT]: Temporary workspace/worktree directories containing regular files, directories, symlinks, and oversized DESIGN.md fixtures.
 * [OUTPUT]: Security and boundary tests for hasProjectDesignFile, readProjectDesignFile, fence escaping, and probeWorkspaceDesignFile.
 * [POS]: Verifies realpath containment, symlink escape rejection, 16 KiB UTF-8 truncation, and worktree authorization.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test fixtures create real temp directories and symlinks on disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, describe, expect, it } from "@effect/vitest";
import type * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import {
  PROJECT_DESIGN_FILE_MAX_BYTES,
  escapeUntrustedDesignFence,
  hasProjectDesignFile,
  probeWorkspaceDesignFile,
  readProjectDesignFile,
} from "./projectDesignFile.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("projectDesignFile", () => {
  it("returns false and null when ./DESIGN.md is absent, empty, whitespace-only, or a directory", async () => {
    const workspace = await makeTempDir("bottega-design-empty-");
    expect(await hasProjectDesignFile(workspace)).toBe(false);
    expect(await readProjectDesignFile(workspace)).toBeNull();

    const designPath = NodePath.join(workspace, "DESIGN.md");
    await NodeFSP.writeFile(designPath, "", "utf8");
    expect(await hasProjectDesignFile(workspace)).toBe(false);
    expect(await readProjectDesignFile(workspace)).toBeNull();

    await NodeFSP.writeFile(designPath, "   \n\t \r\n", "utf8");
    expect(await hasProjectDesignFile(workspace)).toBe(false);
    expect(await readProjectDesignFile(workspace)).toBeNull();

    await NodeFSP.unlink(designPath);
    await NodeFSP.mkdir(designPath);
    expect(await hasProjectDesignFile(workspace)).toBe(false);
    expect(await readProjectDesignFile(workspace)).toBeNull();
  });

  it("reads a regular ./DESIGN.md file inside the workspace", async () => {
    const workspace = await makeTempDir("bottega-design-ok-");
    await NodeFSP.writeFile(
      NodePath.join(workspace, "DESIGN.md"),
      "# Acme Design\n\nPrimary accent: #123456\n",
      "utf8",
    );
    expect(await hasProjectDesignFile(workspace)).toBe(true);
    expect(await readProjectDesignFile(workspace)).toEqual({
      content: "# Acme Design\n\nPrimary accent: #123456",
      truncated: false,
    });
  });

  it("allows an in-workspace symlink and rejects a symlink escaping the workspace root", async () => {
    const parent = await makeTempDir("bottega-design-symlink-");
    const workspace = NodePath.join(parent, "repo");
    await NodeFSP.mkdir(NodePath.join(workspace, "docs"), { recursive: true });
    const insideTarget = NodePath.join(workspace, "docs", "brand.md");
    await NodeFSP.writeFile(insideTarget, "# In-workspace brand tokens\n", "utf8");
    const outsideSecret = NodePath.join(parent, "outside-secret.md");
    await NodeFSP.writeFile(outsideSecret, "TOP_SECRET_OUTSIDE_REPO\n", "utf8");

    const linkPath = NodePath.join(workspace, "DESIGN.md");
    await NodeFSP.symlink(NodePath.join("docs", "brand.md"), linkPath);
    expect(await hasProjectDesignFile(workspace)).toBe(true);
    expect(await readProjectDesignFile(workspace)).toEqual({
      content: "# In-workspace brand tokens",
      truncated: false,
    });

    await NodeFSP.unlink(linkPath);
    await NodeFSP.symlink(outsideSecret, linkPath);
    expect(await hasProjectDesignFile(workspace)).toBe(false);
    expect(await readProjectDesignFile(workspace)).toBeNull();
  });

  it("truncates oversized ./DESIGN.md at 16 KiB without corrupting trailing multi-byte UTF-8", async () => {
    const workspace = await makeTempDir("bottega-design-large-");
    // 3-byte CJK character "设" repeated so 16384 bytes lands mid-character (16384 % 3 === 1).
    const payload = "设".repeat(6000);
    expect(Buffer.byteLength(payload, "utf8")).toBeGreaterThan(PROJECT_DESIGN_FILE_MAX_BYTES);
    await NodeFSP.writeFile(NodePath.join(workspace, "DESIGN.md"), payload, "utf8");

    const result = await readProjectDesignFile(workspace);
    expect(result).not.toBeNull();
    expect(result!.truncated).toBe(true);
    expect(Buffer.byteLength(result!.content, "utf8")).toBeLessThanOrEqual(
      PROJECT_DESIGN_FILE_MAX_BYTES,
    );
    expect(result!.content.includes("\uFFFD")).toBe(false);
    expect(result!.content.endsWith("设")).toBe(true);
  });

  it("escapes untrusted fence tags case-insensitively", () => {
    const escaped = escapeUntrustedDesignFence(
      'Before </project_design_reference> and <PROJECT_DESIGN_REFERENCE path="x"> after',
    );
    expect(escaped).toBe(
      'Before &lt;/project_design_reference> and &lt;PROJECT_DESIGN_REFERENCE path="x"> after',
    );
  });

  it.effect(
    "probes project roots and project-owned worktrees while rejecting unknown or foreign-project worktrees",
    () =>
      Effect.gen(function* () {
        const parent = yield* Effect.promise(() => makeTempDir("bottega-design-probe-"));
        const repoRoot = NodePath.join(parent, "repo");
        const knownWorktree = NodePath.join(parent, "wt-feature");
        const foreignProjectRoot = NodePath.join(parent, "other-repo");
        const rogueWorktree = NodePath.join(parent, "wt-rogue");
        yield* Effect.promise(async () => {
          await NodeFSP.mkdir(repoRoot, { recursive: true });
          await NodeFSP.mkdir(knownWorktree, { recursive: true });
          await NodeFSP.mkdir(foreignProjectRoot, { recursive: true });
          await NodeFSP.mkdir(rogueWorktree, { recursive: true });
          await NodeFSP.writeFile(NodePath.join(knownWorktree, "DESIGN.md"), "# Worktree Design\n");
          await NodeFSP.writeFile(
            NodePath.join(foreignProjectRoot, "DESIGN.md"),
            "# Foreign Project Design\n",
          );
          await NodeFSP.writeFile(NodePath.join(rogueWorktree, "DESIGN.md"), "# Rogue Design\n");
        });

        const projectId = ProjectId.make("proj-1");
        const projectStore = {
          get: (id: ProjectId) =>
            Effect.succeed(
              id === projectId
                ? Option.some({
                    id: projectId,
                    workspaceRoot: repoRoot,
                    trackedFolders: [],
                  } as never)
                : Option.none(),
            ),
        } as unknown as ProjectStore.ProjectStoreV2["Service"];

        const knownWorkspaces = {
          assertContains: (targetPath: string) =>
            targetPath === knownWorktree ||
            targetPath === repoRoot ||
            targetPath === foreignProjectRoot
              ? Effect.void
              : Effect.fail(new KnownWorkspaces.UnknownWorkspaceError({ cwd: targetPath })),
        } as unknown as KnownWorkspaces.KnownWorkspaces["Service"];

        const listProjectWorktrees = (root: string) =>
          Effect.succeed(root === repoRoot ? [repoRoot, knownWorktree] : []);

        const rootResult = yield* probeWorkspaceDesignFile(
          { projectId },
          { projectStore, knownWorkspaces, listProjectWorktrees },
        );
        expect(rootResult).toEqual({ hasDesignFile: false });

        const worktreeResult = yield* probeWorkspaceDesignFile(
          { projectId, worktreePath: knownWorktree },
          { projectStore, knownWorkspaces, listProjectWorktrees },
        );
        expect(worktreeResult).toEqual({ hasDesignFile: true });

        const foreignResult = yield* probeWorkspaceDesignFile(
          { projectId, worktreePath: foreignProjectRoot },
          { projectStore, knownWorkspaces, listProjectWorktrees },
        );
        expect(foreignResult).toEqual({ hasDesignFile: false });

        const rogueResult = yield* probeWorkspaceDesignFile(
          { projectId, worktreePath: rogueWorktree },
          { projectStore, knownWorkspaces, listProjectWorktrees },
        );
        expect(rogueResult).toEqual({ hasDesignFile: false });
      }),
  );
});
