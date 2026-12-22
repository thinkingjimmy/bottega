/**
 * [INPUT]: Valid and adversarial project-relative path inputs.
 * [OUTPUT]: Verifies lexical normalization, workspace boundary rejection, and path splitting.
 * [POS]: Unit tests for packages/contracts/src/projectFilePath.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import {
  PROJECT_FILE_PATH_MAX_LENGTH,
  parseProjectFilePath,
  splitProjectFilePath,
} from "./projectFilePath.ts";

describe("parseProjectFilePath", () => {
  it("accepts and normalizes valid project-relative paths", () => {
    expect(parseProjectFilePath(".agents/skills/find-clean-domain/SKILL.md")).toEqual({
      ok: true,
      path: ".agents/skills/find-clean-domain/SKILL.md",
    });
    expect(parseProjectFilePath("  ./src/index.ts  ")).toEqual({
      ok: true,
      path: "src/index.ts",
    });
    expect(parseProjectFilePath("././docs/分镜/镜头 01.md")).toEqual({
      ok: true,
      path: "docs/分镜/镜头 01.md",
    });
    expect(parseProjectFilePath("README.md")).toEqual({
      ok: true,
      path: "README.md",
    });
  });

  it("rejects paths that escape the workspace root", () => {
    for (const candidate of [
      "/etc/passwd",
      "//server/share/file.md",
      "\\\\server\\share\\file.md",
      "~",
      "~/secret.md",
      "~\\secret.md",
      "C:\\Windows\\win.ini",
      "C:/Users/alice/file.md",
      "./~/docs/x.md",
      "././~/docs/x.md",
      "./C:/folder/x.md",
      "..",
      "../secret.md",
      "a/../../secret.md",
      "a/b/..",
      "..\\secret.md",
      ".//etc/passwd",
      "./../secret.md",
    ]) {
      expect(parseProjectFilePath(candidate), candidate).toEqual({
        ok: false,
        reason: "outside_workspace",
      });
    }
  });

  it("rejects empty, malformed, control-char, backslash, directory, and URL paths", () => {
    for (const candidate of [
      "",
      "   ",
      ".",
      "./",
      "src/",
      "src//index.ts",
      "src/./index.ts",
      "src\\index.ts",
      "file:///etc/passwd",
      "https://example.com/SKILL.md",
      "./file:report.md",
      "./https://example.com/SKILL.md",
      "notes.md\0.txt",
      "notes\n.md",
      "notes\r.md",
      "notes\t.md",
      "a".repeat(PROJECT_FILE_PATH_MAX_LENGTH + 1),
      null,
      123,
    ]) {
      expect(parseProjectFilePath(candidate), String(candidate)).toEqual({
        ok: false,
        reason: "invalid_path",
      });
    }
  });
});

describe("splitProjectFilePath", () => {
  it("splits basename and parent directory cleanly", () => {
    expect(splitProjectFilePath(".agents/skills/find-clean-domain/SKILL.md")).toEqual({
      name: "SKILL.md",
      directory: ".agents/skills/find-clean-domain",
    });
    expect(splitProjectFilePath("README.md")).toEqual({
      name: "README.md",
      directory: "",
    });
  });
});
