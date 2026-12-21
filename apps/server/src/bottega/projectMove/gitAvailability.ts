/**
 * [INPUT]: Local PATH environment and Node child_process execFile.
 * [OUTPUT]: `isUnavailableAppleGit`, `stderrFromExecError`, `ProbeGitOptions`, and `probeGitAvailable` for checking whether a usable Git binary exists on the host.
 * [POS]: Shared by Bottega project move capabilities/preflight, ProjectFolder Git protection, and ManagedProjectFolders scaffolding.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Probes the local Git executable directly with LC_ALL=C.
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

const APPLE_UNAVAILABLE_GIT_PATTERN =
  /^xcode-select: (?:note|error): (?:no developer tools were found|unable to get active developer directory)\b|^xcrun: error: (?:invalid active developer path|missing DEVELOPER_DIR path)\b/im;

/**
 * Matches stderr emitted by macOS `/usr/bin/git` (`xcrun`/`xcode-select`) stubs when
 * Xcode Command Line Tools are not installed.
 */
export function isUnavailableAppleGit(stderr: string): boolean {
  return APPLE_UNAVAILABLE_GIT_PATTERN.test(stderr);
}

/** Extracts UTF-8 stderr text from an `execFile` error, if present. */
export function stderrFromExecError(cause: unknown): string {
  if (typeof cause !== "object" || cause === null || !("stderr" in cause)) return "";
  const stderr = (cause as { readonly stderr?: unknown }).stderr;
  if (typeof stderr === "string") return stderr;
  if (Buffer.isBuffer(stderr)) return stderr.toString("utf8");
  return "";
}

export interface ProbeGitOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

/**
 * Runs `git --version` with `LC_ALL=C` and returns true iff a usable Git binary is available
 * (rejecting `ENOENT` and macOS Apple developer-tools stubs).
 */
export async function probeGitAvailable(options?: ProbeGitOptions): Promise<boolean> {
  const env: NodeJS.ProcessEnv = {
    ...(options?.env ?? process.env),
    LC_ALL: "C",
  };
  try {
    const result = await execFile("git", ["--version"], {
      env,
      timeout: options?.timeoutMs ?? 5_000,
      windowsHide: true,
    });
    if (isUnavailableAppleGit(result.stderr)) {
      return false;
    }
    return /^git version\b/i.test(result.stdout.trim());
  } catch {
    return false;
  }
}
