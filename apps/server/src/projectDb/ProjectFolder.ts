/**
 * [INPUT]: The project's root and metadata, and the containing worktree's Git ignore rules and index.
 * [OUTPUT]: Project folder initialization and Git protection independent of personal ignore rules.
 * [POS]: ProjectDb file layout, shared by project setup, database open, and Git initialization.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- This filesystem boundary creates local-only files after an asynchronous Git check.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { ProjectDbError } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  isUnavailableAppleGit,
  stderrFromExecError,
} from "../bottega/projectMove/gitAvailability.ts";

interface ProjectFolder {
  readonly workspaceRoot: string;
  readonly title: string;
  readonly createdAt: string;
}

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const isProjectDbError = Schema.is(ProjectDbError);

const statIfPresent = (path: string) => NodeFS.lstatSync(path, { throwIfNoEntry: false });

function ensureDirectory(path: string): void {
  try {
    NodeFS.mkdirSync(path, { mode: 0o700 });
  } catch (cause) {
    if (!statIfPresent(path)?.isDirectory()) throw cause;
  }
}

function readGitDirectory(root: string): string | undefined {
  const marker = NodePath.join(root, ".git");
  const stat = NodeFS.statSync(marker, { throwIfNoEntry: false });
  let gitDir = marker;
  if (stat?.isFile()) {
    const target = /^gitdir: (.+)$/.exec(NodeFS.readFileSync(marker, "utf8").trim())?.[1];
    if (target === undefined) return;
    gitDir = NodePath.resolve(root, target);
  } else if (!stat?.isDirectory()) {
    return;
  }

  if (!statIfPresent(NodePath.join(gitDir, "HEAD"))?.isFile()) return;
  const commonDir = NodePath.join(gitDir, "commondir");
  if (statIfPresent(commonDir)?.isFile()) {
    gitDir = NodePath.resolve(gitDir, NodeFS.readFileSync(commonDir, "utf8").trim());
  }
  return gitDir;
}

function findGitDirectory(root: string): string | undefined {
  for (let current = NodeFS.realpathSync(root); ; current = NodePath.dirname(current)) {
    const gitDir = readGitDirectory(current);
    if (gitDir !== undefined) return gitDir;
    if (NodePath.dirname(current) === current) return;
  }
}

function addGitExclude(gitDir: string): void {
  const info = NodePath.join(gitDir, "info");
  ensureDirectory(info);
  const exclude = NodePath.join(info, "exclude");
  const existing = statIfPresent(exclude);
  if (existing !== undefined && !existing.isFile()) return;
  const contents = existing === undefined ? "" : NodeFS.readFileSync(exclude, "utf8");
  if (contents.split(/\r?\n/).includes(".bottega/")) return;
  const prefix = contents !== "" && !contents.endsWith("\n") ? "\n" : "";
  NodeFS.appendFileSync(exclude, prefix + ".bottega/\n");
}

export async function protectProjectFolder(
  root: string,
  options?: { readonly env?: NodeJS.ProcessEnv },
): Promise<void> {
  const gitDir = findGitDirectory(root);
  if (gitDir === undefined) return;

  const env: NodeJS.ProcessEnv = {
    ...(options?.env ?? process.env),
    GIT_OPTIONAL_LOCKS: "0",
    LC_ALL: "C",
  };
  for (const name of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"] as const) {
    delete env[name];
  }
  const execOptions = { cwd: root, env, timeout: 5_000, windowsHide: true };
  const isIgnored = async () => {
    try {
      await execFile(
        "git",
        ["-c", `core.excludesFile=${NodeOS.devNull}`, "check-ignore", "--quiet", "--", ".bottega/"],
        execOptions,
      );
      return true;
    } catch (cause) {
      if (
        cause instanceof Error &&
        "code" in cause &&
        cause.code === 1 &&
        !isUnavailableAppleGit(stderrFromExecError(cause))
      ) {
        return false;
      }
      throw cause;
    }
  };

  try {
    let ignored = await isIgnored();
    if (!ignored) {
      addGitExclude(gitDir);
      ignored = await isIgnored();
    }
    if (ignored) {
      const tracked = await execFile(
        "git",
        ["ls-files", "--cached", "-z", "--", ".bottega/"],
        execOptions,
      );
      if (tracked.stdout === "") return;
    }
  } catch {
    throw new ProjectDbError({
      code: "db_error",
      message:
        "Could not verify that Git ignores .bottega/. Check Git and the repository permissions.",
    });
  }
  throw new ProjectDbError({
    code: "db_error",
    message:
      "Git may include .bottega/ in commits. Fix the ignore rules and remove any .bottega/ entries from the Git index to open the project database.",
  });
}

export function projectDataDirectory(workspaceRoot: string): string {
  return NodePath.join(workspaceRoot, ".bottega");
}

export async function ensureProjectFolder(project: ProjectFolder): Promise<string> {
  const directory = projectDataDirectory(project.workspaceRoot);
  await protectProjectFolder(project.workspaceRoot);
  ensureDirectory(directory);
  const file = NodePath.join(directory, "project.json");
  const stat = statIfPresent(file);
  if (stat === undefined) {
    try {
      NodeFS.writeFileSync(
        file,
        JSON.stringify({ version: 1, name: project.title, createdAt: project.createdAt }, null, 2) +
          "\n",
        { flag: "wx", mode: 0o600 },
      );
    } catch (cause) {
      if (!statIfPresent(file)?.isFile()) throw cause;
    }
  } else if (!stat.isFile()) {
    throw new Error("The project marker must be a regular file.");
  }
  return directory;
}

export const initializeProjectFolder = Effect.fn("ProjectFolder.initialize")(function* (
  project: ProjectFolder,
) {
  yield* Effect.tryPromise({
    try: () => ensureProjectFolder(project),
    catch: (cause) =>
      isProjectDbError(cause) ? cause.message : "Could not initialize Bottega's project folder.",
  }).pipe(Effect.catch((message) => Effect.logWarning(message)));
});
