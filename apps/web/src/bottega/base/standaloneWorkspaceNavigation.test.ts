/**
 * [INPUT]: Standalone workspace path normalizer and single-workspace file resolver.
 * [OUTPUT]: Unit tests verifying host-path rejection, single-workspace scoping, and regular-file verification.
 * [POS]: Guards F12 standalone Markdown workspace containment without cross-project lookup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import {
  resolveStandaloneWorkspaceFile,
  standaloneWorkspaceRelativePath,
} from "./standaloneWorkspaceNavigation";

describe("standaloneWorkspaceRelativePath", () => {
  it("keeps normalized paths inside the owning workspace and rejects outside or host escapes", () => {
    expect(standaloneWorkspaceRelativePath("./docs/guide.md", "/workspace/project-1")).toBe(
      "docs/guide.md",
    );
    expect(
      standaloneWorkspaceRelativePath("/workspace/project-1/docs/guide.md", "/workspace/project-1"),
    ).toBe("docs/guide.md");

    for (const rejected of [
      "/etc/passwd",
      "/workspace/project-2/docs/guide.md",
      "/workspace/project-1",
      ".",
      "../project-2/secret.md",
      "~/secret.md",
      "C:/Windows/win.ini",
      "C:\\Windows\\win.ini",
      "",
    ]) {
      expect(standaloneWorkspaceRelativePath(rejected, "/workspace/project-1")).toBeNull();
    }
  });
});

describe("resolveStandaloneWorkspaceFile", () => {
  it("rejects absolute host paths without touching metadata or search", async () => {
    const getMetadata = vi.fn(async () => ({ kind: "file" }));
    const searchEntries = vi.fn(async () => []);

    const result = await resolveStandaloneWorkspaceFile({
      cwd: "/workspace/project-1",
      panelPath: "/etc/passwd",
      workspaceLookupPath: null,
      canReadFilesystem: true,
      getMetadata,
      searchEntries,
    });

    expect(result).toBeNull();
    expect(getMetadata).not.toHaveBeenCalled();
    expect(searchEntries).not.toHaveBeenCalled();
  });

  it("opens verified regular files inside the owning workspace and resolves single-workspace basename links", async () => {
    const files = new Set(["/workspace/project-1/docs/guide.md"]);
    const getMetadata = vi.fn(async (absolutePath: string) =>
      files.has(absolutePath) ? { kind: "file" } : null,
    );
    const searchEntries = vi.fn(async () => [{ path: "docs/guide.md", kind: "file" as const }]);

    expect(
      await resolveStandaloneWorkspaceFile({
        cwd: "/workspace/project-1",
        panelPath: "docs/guide.md",
        workspaceLookupPath: "docs/guide.md",
        canReadFilesystem: true,
        getMetadata,
        searchEntries,
      }),
    ).toBe("docs/guide.md");
    expect(searchEntries).not.toHaveBeenCalled();

    expect(
      await resolveStandaloneWorkspaceFile({
        cwd: "/workspace/project-1",
        panelPath: "guide.md",
        workspaceLookupPath: "guide.md",
        canReadFilesystem: true,
        getMetadata,
        searchEntries,
      }),
    ).toBe("docs/guide.md");
    expect(searchEntries).toHaveBeenCalledTimes(1);
  });

  it("rejects directories, missing files, and search results outside the workspace", async () => {
    const getMetadata = vi.fn(async (absolutePath: string) =>
      absolutePath === "/workspace/project-1/docs" ? { kind: "directory" } : null,
    );
    const searchEntries = vi.fn(async () => [
      { path: "/workspace/project-2/other.md", kind: "file" as const },
    ]);

    expect(
      await resolveStandaloneWorkspaceFile({
        cwd: "/workspace/project-1",
        panelPath: "docs",
        workspaceLookupPath: "docs",
        canReadFilesystem: true,
        getMetadata,
        searchEntries,
      }),
    ).toBeNull();

    expect(
      await resolveStandaloneWorkspaceFile({
        cwd: "/workspace/project-1",
        panelPath: "other.md",
        workspaceLookupPath: "other.md",
        canReadFilesystem: true,
        getMetadata,
        searchEntries,
      }),
    ).toBeNull();

    expect(
      await resolveStandaloneWorkspaceFile({
        cwd: "/workspace/project-1",
        panelPath: "docs/guide.md",
        workspaceLookupPath: "docs/guide.md",
        canReadFilesystem: false,
        getMetadata,
        searchEntries,
      }),
    ).toBeNull();
  });
});
