/**
 * [INPUT]: Isolated PATH directories containing no git, a macOS Apple CLT stub script, and a fake working git binary.
 * [OUTPUT]: Verifies `isUnavailableAppleGit` and `probeGitAvailable` across ENOENT, Apple stub, and real git environments.
 * [POS]: Unit tests for apps/server/src/bottega/projectMove/gitAvailability.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates isolated fake executables on disk to test real execFile probing.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { describe, expect, it } from "vite-plus/test";
import { isUnavailableAppleGit, probeGitAvailable } from "./gitAvailability.ts";

describe("gitAvailability", () => {
  it("recognizes macOS xcode-select and xcrun developer-tools stub messages", () => {
    expect(
      isUnavailableAppleGit(
        "xcode-select: note: No developer tools were found, requesting install.\n",
      ),
    ).toBe(true);
    expect(
      isUnavailableAppleGit(
        "xcode-select: error: unable to get active developer directory, use `sudo xcode-select --switch path/to/Xcode.app`\n",
      ),
    ).toBe(true);
    expect(
      isUnavailableAppleGit(
        "xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun\n",
      ),
    ).toBe(true);
    expect(isUnavailableAppleGit("xcrun: error: missing DEVELOPER_DIR path: /nope\n")).toBe(true);
    expect(isUnavailableAppleGit("")).toBe(false);
    expect(isUnavailableAppleGit("fatal: not a git repository\n")).toBe(false);
  });

  it("returns false when PATH contains no git binary", async () => {
    await using stack = new AsyncDisposableStack();
    const emptyBin = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-no-git-"));
    stack.defer(() => NodeFSP.rm(emptyBin, { recursive: true, force: true }));

    expect(await probeGitAvailable({ env: { PATH: emptyBin } })).toBe(false);
  });

  describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "POSIX executable probes",
    () => {
      it("returns false when git exits 1 with xcode-select or xcrun stderr", async () => {
        await using stack = new AsyncDisposableStack();
        const stubBin = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-apple-git-"));
        stack.defer(() => NodeFSP.rm(stubBin, { recursive: true, force: true }));
        const gitPath = NodePath.join(stubBin, "git");
        await NodeFSP.writeFile(
          gitPath,
          `#!/bin/sh\necho "xcode-select: note: No developer tools were found, requesting install." >&2\nexit 1\n`,
          { mode: 0o755 },
        );

        expect(await probeGitAvailable({ env: { PATH: stubBin } })).toBe(false);
      });

      it("passes LC_ALL=C and returns true when git --version succeeds", async () => {
        await using stack = new AsyncDisposableStack();
        const fakeBin = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-fake-git-"));
        stack.defer(() => NodeFSP.rm(fakeBin, { recursive: true, force: true }));
        const gitPath = NodePath.join(fakeBin, "git");
        await NodeFSP.writeFile(
          gitPath,
          `#!/bin/sh\nif [ "$LC_ALL" != "C" ]; then echo "missing LC_ALL=C" >&2; exit 2; fi\necho "git version 2.49.0"\n`,
          { mode: 0o755 },
        );

        expect(await probeGitAvailable({ env: { PATH: fakeBin } })).toBe(true);
      });
    },
  );
});
