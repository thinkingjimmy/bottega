/**
 * [INPUT]: A project workspace root, local Git availability probe, and Bottega project move contracts.
 * [OUTPUT]: Git preflight (`preflightProjectGit`), non-destructive `.git/` staging and cleaning (`stageCleanGitDirectory`), and shared `.git/config` / `packed-refs` sanitization helpers.
 * [POS]: Handles local `.git/` validation, hook/config/checkpoint scrubbing, unreachable object pruning, and Git-less target Option A for Bottega project move.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Performs lstat inspection, staging file copies, and local git subprocess checks.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { ProjectMoveError, type ProjectMoveBlocker } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { probeGitAvailable } from "./gitAvailability.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const isProjectMoveError = Schema.is(ProjectMoveError);

const GIT_CHECKPOINT_REF_PREFIX = "refs/t3/orchestration-v2/checkpoints/";

const DEFAULT_GIT_TIMEOUT_MS = 30_000;

const SAFE_GIT_CONFIG_FLAGS: readonly string[] = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.sshCommand=false",
];

const INCOMPLETE_GIT_OPERATION_MARKERS: readonly {
  readonly name: string;
  readonly label: string;
}[] = [
  { name: "MERGE_HEAD", label: "merge" },
  { name: "rebase-merge", label: "rebase" },
  { name: "rebase-apply", label: "rebase" },
  { name: "CHERRY_PICK_HEAD", label: "cherry-pick" },
  { name: "REVERT_HEAD", label: "revert" },
  { name: "BISECT_START", label: "bisect" },
  { name: "BISECT_LOG", label: "bisect" },
  { name: "sequencer", label: "sequencer" },
];

const DANGEROUS_CORE_KEYS: ReadonlySet<string> = new Set([
  "hookspath",
  "fsmonitor",
  "sshcommand",
  "askpass",
  "pager",
  "editor",
]);

const DANGEROUS_FILTER_KEYS: ReadonlySet<string> = new Set(["clean", "smudge", "process"]);
const DANGEROUS_DIFF_KEYS: ReadonlySet<string> = new Set(["textconv", "command", "external"]);

export interface PreflightProjectGitOptions {
  /** Skip Git preflight blockers when stripping `.git/` for a Git-less target (Option A). */
  readonly stripGit?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

export interface ProjectMoveGitPreflightResult {
  readonly hasGit: boolean;
  readonly blockers: readonly ProjectMoveBlocker[];
}

export interface StageCleanGitOptions {
  readonly workspaceRoot: string;
  readonly stagingGitDir: string;
  readonly stripGit: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

export interface StageCleanGitResult {
  readonly included: boolean;
  readonly strippedForGitlessTarget: boolean;
  readonly strippedCheckpointRefs: number;
  readonly stagedGitDir: string | null;
  readonly removedConfigKeys: readonly string[];
  readonly gcRan: boolean;
}

function errorCodeOf(cause: unknown): string | undefined {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    const code = (cause as { readonly code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

async function lstatIfPresent(
  target: string,
): Promise<
  | { readonly kind: "ok"; readonly stat: NodeFS.Stats }
  | { readonly kind: "missing" }
  | { readonly kind: "error"; readonly detail: string }
> {
  try {
    return { kind: "ok", stat: await NodeFSP.lstat(target) };
  } catch (cause) {
    const code = errorCodeOf(cause);
    if (code === "ENOENT") return { kind: "missing" };
    return {
      kind: "error",
      detail: code ?? (cause instanceof Error ? cause.message : String(cause)),
    };
  }
}

interface ParsedSectionHeader {
  readonly section: string;
  readonly subsection: string | undefined;
  readonly headerText: string;
  readonly remainder: string;
}

function parseSectionHeader(line: string): ParsedSectionHeader | null {
  const openIndex = line.search(/\S/);
  if (openIndex === -1 || line[openIndex] !== "[") {
    return null;
  }

  let inQuotes = false;
  let escaped = false;
  let closeIndex = -1;
  for (let i = openIndex + 1; i < line.length; i += 1) {
    const ch = line[i]!;
    if (inQuotes) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === "]") {
      closeIndex = i;
      break;
    }
  }
  if (closeIndex === -1) return null;

  const inside = line.slice(openIndex + 1, closeIndex).trim();
  if (inside.length === 0) return null;

  let section = "";
  let subsection: string | undefined;
  const quoteStart = inside.indexOf('"');
  if (quoteStart !== -1) {
    section = inside.slice(0, quoteStart).trim().toLowerCase();
    const rawSub = inside.slice(quoteStart + 1);
    let unescaped = "";
    let subEscaped = false;
    for (let i = 0; i < rawSub.length; i += 1) {
      const ch = rawSub[i]!;
      if (subEscaped) {
        unescaped += ch;
        subEscaped = false;
      } else if (ch === "\\") {
        subEscaped = true;
      } else if (ch === '"') {
        break;
      } else {
        unescaped += ch;
      }
    }
    subsection = unescaped;
  } else {
    const dotIndex = inside.indexOf(".");
    if (dotIndex !== -1) {
      section = inside.slice(0, dotIndex).trim().toLowerCase();
      subsection = inside.slice(dotIndex + 1).trim();
    } else {
      section = inside.toLowerCase();
    }
  }

  if (!/^[a-z0-9-]+$/.test(section)) {
    return null;
  }

  return {
    section,
    subsection,
    headerText: line.slice(0, closeIndex + 1),
    remainder: line.slice(closeIndex + 1),
  };
}

function stripUnquotedComment(fragment: string): string {
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i]!;
    if (inQuotes) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === "#" || ch === ";") {
      return fragment.slice(0, i);
    }
  }
  return fragment;
}

function continuesOnNextLine(fragment: string): boolean {
  const withoutComment = stripUnquotedComment(fragment).replace(/[ \t]+$/g, "");
  let trailingBackslashes = 0;
  for (let i = withoutComment.length - 1; i >= 0 && withoutComment[i] === "\\"; i -= 1) {
    trailingBackslashes += 1;
  }
  return trailingBackslashes % 2 === 1;
}

function extractConfigKey(fragment: string): string | null {
  const trimmed = stripUnquotedComment(fragment).trim();
  if (trimmed.length === 0) return null;
  const match = /^([A-Za-z][A-Za-z0-9-]*)(?:\s*=|\s*$)/.exec(trimmed);
  return match?.[1]?.toLowerCase() ?? null;
}

function isDangerousGitConfigEntry(
  section: string,
  subsection: string | undefined,
  key: string | null,
): string | null {
  if (section === "includeif") {
    const target = subsection ? `includeIf.${subsection}` : "includeIf";
    return key ? `${target}.${key}` : target;
  }
  if (!key) return null;
  if (section === "include" && key === "path") {
    return "include.path";
  }
  if (section === "core" && DANGEROUS_CORE_KEYS.has(key)) {
    return `core.${key}`;
  }
  if (section === "credential" && key === "helper") {
    return subsection ? `credential.${subsection}.helper` : "credential.helper";
  }
  if (section === "filter" && DANGEROUS_FILTER_KEYS.has(key)) {
    return subsection ? `filter.${subsection}.${key}` : `filter.${key}`;
  }
  if (section === "diff" && DANGEROUS_DIFF_KEYS.has(key)) {
    return subsection ? `diff.${subsection}.${key}` : `diff.${key}`;
  }
  if (section === "merge" && key === "driver") {
    return subsection ? `merge.${subsection}.driver` : "merge.driver";
  }
  return null;
}

/**
 * Strips dangerous local execution, credential, and include directives from `.git/config`.
 * Handles subsections, inline `[section] key = value` lines, and `\` line continuations.
 * @public
 */
export function sanitizeGitConfig(raw: string): {
  readonly sanitized: string;
  readonly removedKeys: readonly string[];
} {
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const output: string[] = [];
  const removedKeys: string[] = [];

  let currentSection = "";
  let currentSubsection: string | undefined;
  let skippingContinuation = false;

  for (const line of lines) {
    if (skippingContinuation) {
      skippingContinuation = continuesOnNextLine(line);
      continue;
    }

    const header = parseSectionHeader(line);
    if (header !== null) {
      currentSection = header.section;
      currentSubsection = header.subsection;

      const inlineKey = extractConfigKey(header.remainder);
      if (currentSection === "includeif") {
        const label = isDangerousGitConfigEntry(currentSection, currentSubsection, inlineKey);
        if (label) removedKeys.push(label);
        skippingContinuation = continuesOnNextLine(header.remainder);
        continue;
      }

      if (inlineKey !== null) {
        const dangerous = isDangerousGitConfigEntry(currentSection, currentSubsection, inlineKey);
        if (dangerous !== null) {
          removedKeys.push(dangerous);
          output.push(header.headerText);
          skippingContinuation = continuesOnNextLine(header.remainder);
          continue;
        }
      }

      output.push(line);
      continue;
    }

    if (currentSection === "includeif") {
      const key = extractConfigKey(line);
      if (key !== null) {
        const label = isDangerousGitConfigEntry(currentSection, currentSubsection, key);
        if (label) removedKeys.push(label);
      }
      skippingContinuation = continuesOnNextLine(line);
      continue;
    }

    const key = extractConfigKey(line);
    if (key !== null && currentSection.length > 0) {
      const dangerous = isDangerousGitConfigEntry(currentSection, currentSubsection, key);
      if (dangerous !== null) {
        removedKeys.push(dangerous);
        skippingContinuation = continuesOnNextLine(line);
        continue;
      }
    }

    output.push(line);
  }

  return {
    sanitized: output.join(newline),
    removedKeys,
  };
}

/**
 * Returns any dangerous `.git/config` directives found in `raw` (empty when clean).
 * Shared by `archive.ts` unpacker validation to reject tampered `.git/config` payloads.
 */
export function findDangerousGitConfigEntries(raw: string): readonly string[] {
  return sanitizeGitConfig(raw).removedKeys;
}

/**
 * Removes `refs/t3/orchestration-v2/checkpoints/*` lines (and peeled `^` tag lines) from `.git/packed-refs`.
 */
export function stripCheckpointPackedRefs(raw: string): {
  readonly sanitized: string;
  readonly strippedRefs: readonly string[];
} {
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const output: string[] = [];
  const strippedRefs: string[] = [];
  let skipNextPeeled = false;

  for (const line of lines) {
    if (skipNextPeeled && line.startsWith("^")) {
      skipNextPeeled = false;
      continue;
    }
    skipNextPeeled = false;

    const trimmed = line.trim();
    if (trimmed.length > 0 && !trimmed.startsWith("#")) {
      const parts = trimmed.split(/\s+/);
      const refName = parts[1];
      if (refName !== undefined && refName.startsWith(GIT_CHECKPOINT_REF_PREFIX)) {
        strippedRefs.push(refName);
        skipNextPeeled = true;
        continue;
      }
    }

    output.push(line);
  }

  return {
    sanitized: output.join(newline),
    strippedRefs,
  };
}

function isValidHeadContent(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.startsWith("ref:")) {
    return trimmed.slice("ref:".length).trim().length > 0;
  }
  return /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(trimmed);
}

async function runGitCommand(
  args: readonly string[],
  options?: { readonly env?: NodeJS.ProcessEnv; readonly timeoutMs?: number },
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  const env: NodeJS.ProcessEnv = {
    ...(options?.env ?? process.env),
    LC_ALL: "C",
  };
  const result = await execFile("git", [...SAFE_GIT_CONFIG_FLAGS, ...args], {
    env,
    timeout: options?.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function parsePorcelainWorktreePaths(stdout: string): readonly string[] {
  const paths: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      const worktreePath = line.slice("worktree ".length);
      if (worktreePath.length > 0) {
        paths.push(worktreePath);
      }
    }
  }
  return paths;
}

/**
 * Inspects `<workspaceRoot>/.git` read-only and returns blockers for external worktrees,
 * incomplete Git operations (merge/rebase/cherry-pick/revert/bisect), or corrupt repositories.
 * @public
 */
export async function preflightProjectGit(
  workspaceRoot: string,
  options?: PreflightProjectGitOptions,
): Promise<ProjectMoveGitPreflightResult> {
  const gitPath = NodePath.join(workspaceRoot, ".git");
  const gitOutcome = await lstatIfPresent(gitPath);
  if (gitOutcome.kind === "missing") {
    return { hasGit: false, blockers: [] };
  }
  if (options?.stripGit === true) {
    return { hasGit: true, blockers: [] };
  }
  if (gitOutcome.kind === "error") {
    return {
      hasGit: true,
      blockers: [
        {
          code: "git_corrupt_repository",
          message: `Git metadata could not be inspected (${gitOutcome.detail}).`,
          paths: [".git"],
        },
      ],
    };
  }

  if (gitOutcome.stat.isFile()) {
    return {
      hasGit: true,
      blockers: [
        {
          code: "git_worktrees_present",
          message:
            "This folder is a Git worktree or submodule pointer rather than a standalone repository.",
          paths: [".git"],
          count: 1,
        },
      ],
    };
  }

  if (!gitOutcome.stat.isDirectory()) {
    return {
      hasGit: true,
      blockers: [
        {
          code: "git_corrupt_repository",
          message: ".git is not a regular directory.",
          paths: [".git"],
        },
      ],
    };
  }

  const blockers: ProjectMoveBlocker[] = [];
  const corruptPaths: string[] = [];

  // Structural integrity checks that work even when the Git CLI is absent on the source host.
  const headPath = NodePath.join(gitPath, "HEAD");
  const headOutcome = await lstatIfPresent(headPath);
  if (headOutcome.kind !== "ok" || !headOutcome.stat.isFile()) {
    corruptPaths.push(".git/HEAD");
  } else {
    try {
      const headRaw = await NodeFSP.readFile(headPath, "utf8");
      if (!isValidHeadContent(headRaw)) {
        corruptPaths.push(".git/HEAD");
      }
    } catch {
      corruptPaths.push(".git/HEAD");
    }
  }

  for (const requiredDir of ["objects", "refs"] as const) {
    const dirOutcome = await lstatIfPresent(NodePath.join(gitPath, requiredDir));
    if (dirOutcome.kind !== "ok" || !dirOutcome.stat.isDirectory()) {
      corruptPaths.push(`.git/${requiredDir}`);
    }
  }

  // Incomplete Git operations (merge / rebase / cherry-pick / revert / bisect).
  const incompletePaths: string[] = [];
  const incompleteLabels = new Set<string>();
  for (const marker of INCOMPLETE_GIT_OPERATION_MARKERS) {
    const outcome = await lstatIfPresent(NodePath.join(gitPath, marker.name));
    if (outcome.kind === "ok") {
      incompletePaths.push(`.git/${marker.name}`);
      incompleteLabels.add(marker.label);
    } else if (outcome.kind === "error") {
      corruptPaths.push(`.git/${marker.name}`);
    }
  }
  if (incompletePaths.length > 0) {
    blockers.push({
      code: "git_incomplete_operation",
      message: `Finish or abort the in-progress Git operation (${[...incompleteLabels].join(", ")}) before moving this project.`,
      paths: incompletePaths,
      count: incompletePaths.length,
    });
  }

  // Disk-level worktree inspection (works even without the Git CLI).
  const externalWorktrees = new Set<string>();
  const worktreesDir = NodePath.join(gitPath, "worktrees");
  const worktreesOutcome = await lstatIfPresent(worktreesDir);
  if (worktreesOutcome.kind === "ok" && worktreesOutcome.stat.isDirectory()) {
    try {
      const names = (await NodeFSP.readdir(worktreesDir)).toSorted();
      for (const name of names) {
        const entryDir = NodePath.join(worktreesDir, name);
        const entryOutcome = await lstatIfPresent(entryDir);
        if (entryOutcome.kind === "ok" && entryOutcome.stat.isDirectory()) {
          let resolvedTarget = `.git/worktrees/${name}`;
          try {
            const gitdirText = (
              await NodeFSP.readFile(NodePath.join(entryDir, "gitdir"), "utf8")
            ).trim();
            if (gitdirText.length > 0) {
              resolvedTarget = NodePath.dirname(NodePath.resolve(entryDir, gitdirText));
            }
          } catch {
            // Fall back to the relative metadata path when gitdir is unreadable.
          }
          externalWorktrees.add(resolvedTarget);
        }
      }
    } catch {
      corruptPaths.push(".git/worktrees");
    }
  }

  // When Git CLI is available and basic layout looks sane, run porcelain worktree & fsck checks.
  const gitCliOptions = {
    ...(options?.env !== undefined ? { env: options.env } : {}),
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  };
  if (corruptPaths.length === 0 && (await probeGitAvailable(gitCliOptions))) {
    try {
      const worktreeRes = await runGitCommand(
        ["--git-dir", gitPath, "--work-tree", workspaceRoot, "worktree", "list", "--porcelain"],
        gitCliOptions,
      );
      const porcelainPaths = parsePorcelainWorktreePaths(worktreeRes.stdout);
      if (porcelainPaths.length > 1) {
        externalWorktrees.clear();
        for (const extraPath of porcelainPaths.slice(1)) {
          externalWorktrees.add(extraPath);
        }
      }
    } catch {
      corruptPaths.push(".git");
    }

    if (corruptPaths.length === 0) {
      try {
        await runGitCommand(["--git-dir", gitPath, "rev-parse", "--git-dir"], gitCliOptions);
        await runGitCommand(
          ["--git-dir", gitPath, "fsck", "--no-dangling", "--no-progress"],
          gitCliOptions,
        );
      } catch {
        corruptPaths.push(".git");
      }
    }
  }

  if (externalWorktrees.size > 0) {
    const paths = [...externalWorktrees].toSorted();
    blockers.push({
      code: "git_worktrees_present",
      message: "Remove or merge external Git worktrees before moving this project.",
      paths,
      count: paths.length,
    });
  }

  if (corruptPaths.length > 0) {
    const uniqueCorrupt = [...new Set(corruptPaths)].toSorted();
    blockers.push({
      code: "git_corrupt_repository",
      message: "The local Git repository is corrupted or unreadable.",
      paths: uniqueCorrupt,
    });
  }

  return { hasGit: true, blockers };
}

async function removeEmptyDirIfPresent(dirPath: string): Promise<void> {
  try {
    const entries = await NodeFSP.readdir(dirPath);
    if (entries.length === 0) {
      await NodeFSP.rmdir(dirPath);
    }
  } catch {
    // Ignore missing or non-empty directories.
  }
}

async function ensureWritableBeforeRemove(dirPath: string): Promise<void> {
  async function walk(current: string): Promise<void> {
    let st: NodeFS.Stats;
    try {
      st = await NodeFSP.lstat(current);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      await NodeFSP.chmod(current, 0o700).catch(() => undefined);
      const entries = await NodeFSP.readdir(current).catch(() => []);
      for (const entry of entries) {
        await walk(NodePath.join(current, entry));
      }
    } else if (st.isFile()) {
      await NodeFSP.chmod(current, 0o600).catch(() => undefined);
    }
  }
  await walk(dirPath);
}

/**
 * Copies `.git/` into an isolated staging directory without touching the source repo,
 * scrubbing hooks, checkpoint refs, dangerous config directives, and unreachable objects.
 * @public
 */
export async function stageCleanGitDirectory(
  options: StageCleanGitOptions,
): Promise<StageCleanGitResult> {
  if (options.stripGit) {
    return {
      included: false,
      strippedForGitlessTarget: true,
      strippedCheckpointRefs: 0,
      stagedGitDir: null,
      removedConfigKeys: [],
      gcRan: false,
    };
  }

  const sourceGitDir = NodePath.join(options.workspaceRoot, ".git");
  const sourceOutcome = await lstatIfPresent(sourceGitDir);
  if (sourceOutcome.kind === "missing") {
    return {
      included: false,
      strippedForGitlessTarget: false,
      strippedCheckpointRefs: 0,
      stagedGitDir: null,
      removedConfigKeys: [],
      gcRan: false,
    };
  }
  if (sourceOutcome.kind !== "ok" || !sourceOutcome.stat.isDirectory()) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "Source .git is not a standalone directory.",
    });
  }

  await ensureWritableBeforeRemove(options.stagingGitDir);
  await NodeFSP.rm(options.stagingGitDir, { recursive: true, force: true });
  await NodeFSP.mkdir(options.stagingGitDir, { recursive: true, mode: 0o700 });

  const strippedRefNames = new Set<string>();
  const removedConfigKeys: string[] = [];

  async function countLooseCheckpointRefs(relDir: string): Promise<void> {
    const absDir = NodePath.join(sourceGitDir, relDir);
    const entries = await NodeFSP.readdir(absDir);
    for (const name of entries) {
      const rel = `${relDir}/${name}`;
      const st = await NodeFSP.lstat(NodePath.join(sourceGitDir, rel));
      if (st.isDirectory()) {
        await countLooseCheckpointRefs(rel);
      } else if (st.isFile()) {
        strippedRefNames.add(rel);
      }
    }
  }

  async function copyClean(relDir: string): Promise<void> {
    const srcDir = relDir ? NodePath.join(sourceGitDir, relDir) : sourceGitDir;
    const dstDir = relDir ? NodePath.join(options.stagingGitDir, relDir) : options.stagingGitDir;
    const entries = await NodeFSP.readdir(srcDir);

    for (const name of entries) {
      const rel = relDir ? `${relDir}/${name}` : name;
      const srcPath = NodePath.join(srcDir, name);
      const dstPath = NodePath.join(dstDir, name);
      const st = await NodeFSP.lstat(srcPath);

      if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) {
        continue;
      }

      if (rel === "hooks") {
        continue;
      }

      if (rel === "refs/t3/orchestration-v2/checkpoints") {
        if (st.isDirectory()) {
          await countLooseCheckpointRefs(rel);
        }
        continue;
      }

      if (rel === "logs/refs/t3/orchestration-v2/checkpoints") {
        continue;
      }

      if (st.isDirectory()) {
        await NodeFSP.mkdir(dstPath, { recursive: true, mode: 0o700 });
        await copyClean(rel);
        continue;
      }

      await NodeFSP.mkdir(NodePath.dirname(dstPath), { recursive: true, mode: 0o700 });

      if (rel === "config" || rel === "config.worktree") {
        const raw = await NodeFSP.readFile(srcPath, "utf8");
        const cleaned = sanitizeGitConfig(raw);
        removedConfigKeys.push(...cleaned.removedKeys);
        await NodeFSP.writeFile(dstPath, cleaned.sanitized, {
          encoding: "utf8",
          mode: (st.mode & 0o777) | 0o600,
        });
        continue;
      }

      if (rel === "packed-refs" || rel === "info/refs") {
        const raw = await NodeFSP.readFile(srcPath, "utf8");
        const stripped = stripCheckpointPackedRefs(raw);
        for (const refName of stripped.strippedRefs) {
          strippedRefNames.add(refName);
        }
        await NodeFSP.writeFile(dstPath, stripped.sanitized, {
          encoding: "utf8",
          mode: (st.mode & 0o777) | 0o600,
        });
        continue;
      }

      await NodeFSP.copyFile(srcPath, dstPath);
      const cleanMode = st.mode & 0o777;
      if ((st.mode & 0o7000) !== 0) {
        await NodeFSP.chmod(dstPath, cleanMode);
      }
    }
  }

  try {
    await copyClean("");

    // Clean up empty checkpoint parent directories left in refs/ and logs/refs/.
    await removeEmptyDirIfPresent(NodePath.join(options.stagingGitDir, "refs/t3/orchestration-v2"));
    await removeEmptyDirIfPresent(NodePath.join(options.stagingGitDir, "refs/t3"));
    await removeEmptyDirIfPresent(
      NodePath.join(options.stagingGitDir, "logs/refs/t3/orchestration-v2"),
    );
    await removeEmptyDirIfPresent(NodePath.join(options.stagingGitDir, "logs/refs/t3"));

    const gitCliOptions = {
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    };

    let gcRan = false;
    if (await probeGitAvailable(gitCliOptions)) {
      await runGitCommand(
        ["--git-dir", options.stagingGitDir, "-c", "gc.autoDetach=false", "gc", "--prune=now"],
        gitCliOptions,
      );
      gcRan = true;
      await NodeFSP.rm(NodePath.join(options.stagingGitDir, "hooks"), {
        recursive: true,
        force: true,
      });
    }

    return {
      included: true,
      strippedForGitlessTarget: false,
      strippedCheckpointRefs: strippedRefNames.size,
      stagedGitDir: options.stagingGitDir,
      removedConfigKeys,
      gcRan,
    };
  } catch (cause) {
    await ensureWritableBeforeRemove(options.stagingGitDir).catch(() => undefined);
    await NodeFSP.rm(options.stagingGitDir, { recursive: true, force: true }).catch(
      () => undefined,
    );
    if (isProjectMoveError(cause)) {
      throw cause;
    }
    throw new ProjectMoveError({
      code: "internal_error",
      message: `Failed to stage and clean .git directory: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }
}
