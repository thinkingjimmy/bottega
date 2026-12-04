/**
 * [INPUT]: scripts/ci-linux-deps.sh invoked against stubbed root/apt/Playwright commands in a temporary PATH.
 * [OUTPUT]: Unit tests covering apt mirror fallback, single retry, and Chromium launch probe gating of install-deps.
 * [POS]: Verifies the CI Linux dependency helper without touching host apt state or downloading browsers.
 * [PROTOCOL]: Update this header when making changes.
 */
// @effect-diagnostics nodeBuiltinImport:off - Executes the CI shell script against temporary stub commands.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

const scriptPath = NodePath.resolve(import.meta.dirname, "ci-linux-deps.sh");

interface FixtureOptions {
  readonly mirrorsContent?: string;
  readonly aptGetScript?: string;
  readonly pnpmScript?: string;
  readonly nodeScript?: string;
}

async function runScript(args: ReadonlyArray<string>, options: FixtureOptions = {}) {
  const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-ci-linux-deps-"));
  const binDir = NodePath.join(tmpDir, "bin");
  const logFile = NodePath.join(tmpDir, "calls.log");
  const mirrorsFile = NodePath.join(tmpDir, "apt-mirrors.txt");
  await NodeFSP.mkdir(binDir, { recursive: true });
  await NodeFSP.writeFile(logFile, "");
  if (options.mirrorsContent !== undefined) {
    await NodeFSP.writeFile(mirrorsFile, options.mirrorsContent);
  }

  const writeBin = async (name: string, body: string) => {
    await NodeFSP.writeFile(NodePath.join(binDir, name), `#!/usr/bin/env bash\n${body}\n`, {
      mode: 0o755,
    });
  };

  await writeBin("sudo", 'exec "$@"');
  await writeBin(
    "timeout",
    `
while [[ $# -gt 0 ]]; do
  case "$1" in
    -k) shift 2 ;;
    *) break ;;
  esac
done
shift
exec "$@"
`,
  );
  await writeBin("dpkg", `printf 'dpkg %s\\n' "$*" >> "$TEST_LOG"`);
  await writeBin("apt-get", options.aptGetScript ?? `printf 'apt-get %s\\n' "$*" >> "$TEST_LOG"`);
  await writeBin("pnpm", options.pnpmScript ?? `printf 'pnpm %s\\n' "$*" >> "$TEST_LOG"`);
  await writeBin("node", options.nodeScript ?? `printf 'node %s\\n' "$1" >> "$TEST_LOG"`);

  try {
    const result = NodeChildProcess.spawnSync("bash", [scriptPath, ...args], {
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        TEST_LOG: logFile,
        TEST_STATE_DIR: tmpDir,
        CI_APT_MIRRORS_FILE: mirrorsFile,
      },
      encoding: "utf8",
    });
    const calls = (await NodeFSP.readFile(logFile, "utf8"))
      .split("\n")
      .filter((line) => line.length > 0);
    const mirrorsAfter =
      options.mirrorsContent !== undefined
        ? await NodeFSP.readFile(mirrorsFile, "utf8")
        : undefined;
    return { result, calls, mirrorsAfter };
  } finally {
    await NodeFSP.rm(tmpDir, { recursive: true, force: true });
  }
}

describe("ci-linux-deps.sh", () => {
  it("downloads and installs apt packages without changing mirrors when the first attempt succeeds", async () => {
    const mirrors = [
      "http://azure.archive.ubuntu.com/ubuntu priority:1",
      "https://archive.ubuntu.com/ubuntu priority:2",
      "https://security.ubuntu.com/ubuntu priority:3",
    ].join("\n");

    const { result, calls, mirrorsAfter } = await runScript(
      ["apt", "libsecret-1-dev", "pkg-config"],
      { mirrorsContent: `${mirrors}\n` },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(mirrorsAfter).toBe(`${mirrors}\n`);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain("apt-get update");
    expect(calls[1]).toContain("apt-get install -y --no-install-recommends --download-only");
    expect(calls[1]).toContain("libsecret-1-dev pkg-config");
    expect(calls[2]).toBe(
      "apt-get install -y --no-install-recommends --no-download libsecret-1-dev pkg-config",
    );
  });

  it("drops azure.archive.ubuntu.com and retries once when the first apt download times out", async () => {
    const mirrors = [
      "http://azure.archive.ubuntu.com/ubuntu priority:1",
      "https://archive.ubuntu.com/ubuntu priority:2",
      "https://security.ubuntu.com/ubuntu priority:3",
    ].join("\n");

    const { result, calls, mirrorsAfter } = await runScript(
      ["apt", "libsecret-1-dev", "pkg-config"],
      {
        mirrorsContent: `${mirrors}\n`,
        aptGetScript: `
printf 'apt-get %s\\n' "$*" >> "$TEST_LOG"
if [[ "$*" == *"--download-only"* ]] && [[ ! -f "$TEST_STATE_DIR/failed-once" ]]; then
  touch "$TEST_STATE_DIR/failed-once"
  exit 124
fi
`,
      },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(mirrorsAfter).toBe(
      [
        "https://archive.ubuntu.com/ubuntu priority:2",
        "https://security.ubuntu.com/ubuntu priority:3",
      ].join("\n") + "\n",
    );
    expect(calls).toHaveLength(5);
    expect(calls[0]).toContain("apt-get update");
    expect(calls[1]).toContain("--download-only");
    expect(calls[2]).toContain("apt-get update");
    expect(calls[3]).toContain("--download-only");
    expect(calls[4]).toBe(
      "apt-get install -y --no-install-recommends --no-download libsecret-1-dev pkg-config",
    );
  });

  it("keeps the mirror list intact if azure.archive.ubuntu.com is the only configured mirror", async () => {
    const mirrors = "http://azure.archive.ubuntu.com/ubuntu priority:1\n";

    const { result, mirrorsAfter } = await runScript(["apt", "pkg-config"], {
      mirrorsContent: mirrors,
      aptGetScript: `
printf 'apt-get %s\\n' "$*" >> "$TEST_LOG"
if [[ "$*" == *"--download-only"* ]] && [[ ! -f "$TEST_STATE_DIR/failed-once" ]]; then
  touch "$TEST_STATE_DIR/failed-once"
  exit 124
fi
`,
    });

    expect(result.status, result.stderr).toBe(0);
    expect(mirrorsAfter).toBe(mirrors);
  });

  it("retries Chromium headless shell download once and skips install-deps when launch succeeds", async () => {
    const { result, calls } = await runScript(["chromium"], {
      pnpmScript: `
printf 'pnpm %s\\n' "$*" >> "$TEST_LOG"
if [[ "$*" == *"install --only-shell chromium"* ]] && [[ ! -f "$TEST_STATE_DIR/dl-failed-once" ]]; then
  touch "$TEST_STATE_DIR/dl-failed-once"
  exit 1
fi
`,
    });

    expect(result.status, result.stderr).toBe(0);
    expect(calls).toEqual([
      "pnpm exec playwright install --only-shell chromium",
      "pnpm exec playwright install --only-shell chromium",
      "node -e",
    ]);
  });

  it("falls back to mirror-safe playwright install-deps when the Chromium launch probe fails", async () => {
    const mirrors = [
      "http://azure.archive.ubuntu.com/ubuntu priority:1",
      "https://archive.ubuntu.com/ubuntu priority:2",
    ].join("\n");

    const { result, calls, mirrorsAfter } = await runScript(["chromium"], {
      mirrorsContent: `${mirrors}\n`,
      pnpmScript: `
printf 'pnpm %s\\n' "$*" >> "$TEST_LOG"
if [[ "$*" == *"install-deps chromium"* ]] && [[ ! -f "$TEST_STATE_DIR/deps-failed-once" ]]; then
  touch "$TEST_STATE_DIR/deps-failed-once"
  exit 124
fi
if [[ "$*" == *"install-deps chromium"* ]]; then
  touch "$TEST_STATE_DIR/deps-installed"
fi
`,
      nodeScript: `
printf 'node %s\\n' "$1" >> "$TEST_LOG"
if [[ ! -f "$TEST_STATE_DIR/deps-installed" ]]; then
  exit 1
fi
`,
    });

    expect(result.status, result.stderr).toBe(0);
    expect(mirrorsAfter).toBe("https://archive.ubuntu.com/ubuntu priority:2\n");
    expect(calls).toEqual([
      "pnpm exec playwright install --only-shell chromium",
      "node -e",
      "pnpm exec playwright install-deps chromium",
      "dpkg --configure -a",
      "pnpm exec playwright install-deps chromium",
      "node -e",
    ]);
  });
});
