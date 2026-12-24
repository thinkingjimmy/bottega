/**
 * [INPUT]: A project workspace root, local Git availability probe, and Bottega project move contracts.
 * [OUTPUT]: Git preflight (`preflightProjectGit`), non-destructive `.git/` staging and cleaning (`stageCleanGitDirectory`), and shared `.git/config` / `packed-refs` / checkpoint-path sanitization helpers.
 * [POS]: Handles local `.git/` validation (bare/worktree/submodule/alternates/local-remote/fsck), hook/config/reflog/index/checkpoint scrubbing, unreachable object pruning, and Git-less target Option A for Bottega project move.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Performs lstat inspection, staging file copies, and local git subprocess checks.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { ProjectMoveError, type ProjectMoveBlocker } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { probeGitAvailable } from "./gitAvailability.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const isProjectMoveError = Schema.is(ProjectMoveError);

const GIT_CHECKPOINT_REF_PREFIXES: readonly string[] = [
  "refs/t3/orchestration-v2/checkpoints/",
  "refs/t3/checkpoints/",
];

const FORBIDDEN_GIT_CHECKPOINT_PATHS: readonly string[] = [
  ".git/refs/t3/orchestration-v2/checkpoints",
  ".git/logs/refs/t3/orchestration-v2/checkpoints",
  ".git/refs/t3/checkpoints",
  ".git/logs/refs/t3/checkpoints",
  ".git/t3-checkpoint-indexes",
];

const STAGING_EXCLUDED_TOP_DIRS: ReadonlySet<string> = new Set([
  "hooks",
  "worktrees",
  "logs",
  "rr-cache",
  "t3-checkpoint-indexes",
  "fsmonitor--daemon",
]);

const STAGING_EXCLUDED_TOP_FILES: ReadonlySet<string> = new Set([
  "index",
  "config.worktree",
  "FETCH_HEAD",
  "ORIG_HEAD",
  "COMMIT_EDITMSG",
  "MERGE_MSG",
  "SQUASH_MSG",
  "TAG_EDITMSG",
  "AUTO_MERGE",
]);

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
  "fsmonitorhookversion",
  "sshcommand",
  "askpass",
  "pager",
  "editor",
  "worktree",
  "excludesfile",
  "attributesfile",
  "gitproxy",
  "alternaterefscommand",
  "sharedrepository",
  "splitindex",
  "untrackedcache",
  "fscache",
]);

const DANGEROUS_FILTER_KEYS: ReadonlySet<string> = new Set(["clean", "smudge", "process"]);
const DANGEROUS_DIFF_KEYS: ReadonlySet<string> = new Set(["textconv", "command", "external"]);
const DANGEROUS_TOOL_KEYS: ReadonlySet<string> = new Set(["cmd", "path"]);
const DANGEROUS_HTTP_KEYS: ReadonlySet<string> = new Set([
  "sslcainfo",
  "sslcapath",
  "sslcert",
  "sslkey",
  "cookiefile",
  "proxy",
  "extraheader",
]);
const DANGEROUS_REMOTE_KEYS: ReadonlySet<string> = new Set(["uploadpack", "receivepack", "proxy"]);
const DANGEROUS_URL_KEYS: ReadonlySet<string> = new Set(["insteadof", "pushinsteadof"]);
const DANGEROUS_WHOLE_SECTIONS: ReadonlySet<string> = new Set([
  "includeif",
  "credential",
  "alias",
  "gpg",
  "ssh",
  "sendemail",
]);

/**
 * Returns true when `refName` belongs to Bottega's current or legacy Git checkpoint ref namespace.
 */
function isCheckpointRefName(refName: string): boolean {
  return GIT_CHECKPOINT_REF_PREFIXES.some((prefix) => refName.startsWith(prefix));
}

/**
 * Returns true when a workspace-relative path points into Bottega's current or legacy Git
 * checkpoint refs, checkpoint reflogs, or `.git/t3-checkpoint-indexes/` capture store.
 */
export function isForbiddenGitCheckpointPath(rel: string): boolean {
  const lower = rel.toLowerCase();
  return FORBIDDEN_GIT_CHECKPOINT_PATHS.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}/`),
  );
}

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

function exitStatusOf(cause: unknown): number | undefined {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    const code = (cause as { readonly code?: unknown }).code;
    if (typeof code === "number") return code;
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
    const rawSectionPart = inside.slice(0, quoteStart).trim();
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
    const dotIndex = rawSectionPart.indexOf(".");
    if (dotIndex !== -1) {
      section = rawSectionPart.slice(0, dotIndex).trim().toLowerCase();
      const dottedPrefix = rawSectionPart.slice(dotIndex + 1).trim();
      subsection = dottedPrefix.length > 0 ? `${dottedPrefix}.${unescaped}` : unescaped;
    } else {
      section = rawSectionPart.toLowerCase();
      subsection = unescaped;
    }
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

function formatSectionTarget(section: string, subsection: string | undefined): string {
  const displaySection = section === "includeif" ? "includeIf" : section;
  return subsection ? `${displaySection}.${subsection}` : displaySection;
}

function isDangerousGitConfigEntry(
  section: string,
  subsection: string | undefined,
  key: string | null,
): string | null {
  if (DANGEROUS_WHOLE_SECTIONS.has(section)) {
    const target = formatSectionTarget(section, subsection);
    return key ? `${target}.${key}` : target;
  }
  if (!key) return null;
  if (section === "include" && key === "path") {
    return "include.path";
  }
  if (section === "core" && DANGEROUS_CORE_KEYS.has(key)) {
    return `core.${key}`;
  }
  if (section === "extensions" && key === "worktreeconfig") {
    return "extensions.worktreeConfig";
  }
  if (section === "filter" && DANGEROUS_FILTER_KEYS.has(key)) {
    return `${formatSectionTarget(section, subsection)}.${key}`;
  }
  if (section === "diff" && DANGEROUS_DIFF_KEYS.has(key)) {
    return `${formatSectionTarget(section, subsection)}.${key}`;
  }
  if (section === "merge" && key === "driver") {
    return `${formatSectionTarget(section, subsection)}.driver`;
  }
  if (
    (section === "difftool" || section === "mergetool" || section === "browser") &&
    DANGEROUS_TOOL_KEYS.has(key)
  ) {
    return `${formatSectionTarget(section, subsection)}.${key}`;
  }
  if ((section === "sequence" || section === "gui") && key === "editor") {
    return `${section}.editor`;
  }
  if (section === "commit" && key === "template") {
    return "commit.template";
  }
  if (section === "user" && key === "signingkey") {
    return "user.signingkey";
  }
  if ((section === "http" || section === "https") && DANGEROUS_HTTP_KEYS.has(key)) {
    return `${formatSectionTarget(section, subsection)}.${key}`;
  }
  if (section === "remote" && DANGEROUS_REMOTE_KEYS.has(key)) {
    return `${formatSectionTarget(section, subsection)}.${key}`;
  }
  if (section === "url" && DANGEROUS_URL_KEYS.has(key)) {
    return `${formatSectionTarget(section, subsection)}.${key}`;
  }
  return null;
}

/**
 * Strips dangerous local execution, credential, worktree, host-specific, and include directives
 * from `.git/config`. Handles subsections, inline `[section] key = value`, and `\` continuations.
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

  let pendingHeader: string | null = null;
  let sectionLines: string[] = [];
  let sectionRemovedAny = false;
  let sectionKeptKey = false;

  const flushSection = () => {
    if (pendingHeader !== null) {
      if (!sectionRemovedAny || sectionKeptKey) {
        output.push(pendingHeader, ...sectionLines);
      }
      pendingHeader = null;
      sectionLines = [];
      sectionRemovedAny = false;
      sectionKeptKey = false;
    } else if (sectionLines.length > 0) {
      output.push(...sectionLines);
      sectionLines = [];
    }
  };

  for (const line of lines) {
    if (skippingContinuation) {
      skippingContinuation = continuesOnNextLine(line);
      continue;
    }

    const header = parseSectionHeader(line);
    if (header !== null) {
      flushSection();
      currentSection = header.section;
      currentSubsection = header.subsection;

      const inlineKey = extractConfigKey(header.remainder);
      if (DANGEROUS_WHOLE_SECTIONS.has(currentSection)) {
        const label = isDangerousGitConfigEntry(currentSection, currentSubsection, inlineKey);
        if (label) removedKeys.push(label);
        skippingContinuation = continuesOnNextLine(header.remainder);
        continue;
      }

      if (inlineKey !== null) {
        const dangerous = isDangerousGitConfigEntry(currentSection, currentSubsection, inlineKey);
        if (dangerous !== null) {
          removedKeys.push(dangerous);
          pendingHeader = header.headerText;
          sectionRemovedAny = true;
          skippingContinuation = continuesOnNextLine(header.remainder);
          continue;
        }
        pendingHeader = line;
        sectionKeptKey = true;
        continue;
      }

      pendingHeader = line;
      continue;
    }

    if (DANGEROUS_WHOLE_SECTIONS.has(currentSection)) {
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
        sectionRemovedAny = true;
        skippingContinuation = continuesOnNextLine(line);
        continue;
      }
      sectionKeptKey = true;
    }

    sectionLines.push(line);
  }

  flushSection();

  return {
    sanitized: output.join(newline),
    removedKeys,
  };
}

/**
 * Returns any dangerous or host-specific `.git/config` directives found in `raw` (empty when clean).
 * Shared by `archive.ts` unpacker validation to reject tampered `.git/config` payloads.
 */
export function findDangerousGitConfigEntries(raw: string): readonly string[] {
  return sanitizeGitConfig(raw).removedKeys;
}

interface ParsedGitConfigEntry {
  readonly section: string;
  readonly subsection: string | undefined;
  readonly key: string;
  readonly value: string | null;
}

function unquoteGitConfigValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  let result = "";
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (escaped) {
      if (ch === "n") result += "\n";
      else if (ch === "t") result += "\t";
      else if (ch === "b") result += "\b";
      else result += ch;
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === "#" || ch === ";")) {
      break;
    } else {
      result += ch;
    }
  }
  return result.trim();
}

function parseGitConfigEntries(raw: string): {
  readonly sections: readonly {
    readonly section: string;
    readonly subsection: string | undefined;
  }[];
  readonly entries: readonly ParsedGitConfigEntry[];
} {
  const lines = raw.split(/\r?\n/);
  const sections: Array<{ readonly section: string; readonly subsection: string | undefined }> = [];
  const entries: ParsedGitConfigEntry[] = [];

  let currentSection = "";
  let currentSubsection: string | undefined;

  const parseFragment = (fragment: string) => {
    const cleaned = stripUnquotedComment(fragment).trim();
    if (cleaned.length === 0 || currentSection.length === 0) return;
    const match = /^([A-Za-z][A-Za-z0-9-]*)(?:\s*=\s*([\s\S]*))?$/.exec(cleaned);
    if (!match) return;
    const key = match[1]!.toLowerCase();
    const value = match[2] === undefined ? null : unquoteGitConfigValue(match[2]);
    entries.push({ section: currentSection, subsection: currentSubsection, key, value });
  };

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i]!;
    const header = parseSectionHeader(line);
    if (header !== null) {
      currentSection = header.section;
      currentSubsection = header.subsection;
      sections.push({ section: currentSection, subsection: currentSubsection });
      line = header.remainder;
    }

    let combined = stripUnquotedComment(line);
    while (continuesOnNextLine(combined) && i + 1 < lines.length) {
      const stripped = combined.replace(/[ \t]+$/g, "");
      combined = stripped.slice(0, -1) + stripUnquotedComment(lines[i + 1]!);
      i += 1;
    }
    parseFragment(combined);
  }

  return { sections, entries };
}

function isGitBooleanTrue(value: string | null): boolean {
  if (value === null) return true;
  if (/^(?:true|yes|on)$/i.test(value)) return true;
  const intMatch = /^\s*[+-]?(?:0x([\da-f]+)|([1-9]\d*|0[0-7]*))[kmg]?$/i.exec(value);
  return intMatch !== null && /[1-9a-f]/i.test(intMatch[1] ?? intMatch[2]!);
}

function isLocalGitRemoteUrl(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (url.length === 0) return true;
  if (/^file:/i.test(url)) return true;
  if (/^[A-Za-z]:[\\/]/.test(url)) return true;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(url)) return false;
  if (url.startsWith("/") || url.startsWith(".") || url.startsWith("~")) return true;
  if (/^(?:[^/:\\\s@]+@)?[^/:\\\s@]{2,}:.+$/.test(url)) return false;
  return true;
}

/**
 * Removes Bottega checkpoint refs (`refs/t3/orchestration-v2/checkpoints/*` and legacy
 * `refs/t3/checkpoints/*`, plus peeled `^` tag lines) from `.git/packed-refs` or `.git/info/refs`.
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
      if (refName !== undefined && isCheckpointRefName(refName)) {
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

async function detectBareWorkspaceRoot(workspaceRoot: string): Promise<boolean> {
  const [headOutcome, objectsOutcome, refsOutcome] = await Promise.all([
    lstatIfPresent(NodePath.join(workspaceRoot, "HEAD")),
    lstatIfPresent(NodePath.join(workspaceRoot, "objects")),
    lstatIfPresent(NodePath.join(workspaceRoot, "refs")),
  ]);
  if (
    headOutcome.kind !== "ok" ||
    !headOutcome.stat.isFile() ||
    objectsOutcome.kind !== "ok" ||
    !objectsOutcome.stat.isDirectory()
  ) {
    return false;
  }
  let headRaw: string;
  try {
    headRaw = await NodeFSP.readFile(NodePath.join(workspaceRoot, "HEAD"), "utf8");
  } catch {
    return false;
  }
  if (!isValidHeadContent(headRaw)) {
    return false;
  }
  if (refsOutcome.kind === "ok" && refsOutcome.stat.isDirectory()) {
    return true;
  }
  const configOutcome = await lstatIfPresent(NodePath.join(workspaceRoot, "config"));
  if (configOutcome.kind === "ok" && configOutcome.stat.isFile()) {
    try {
      const parsed = parseGitConfigEntries(
        await NodeFSP.readFile(NodePath.join(workspaceRoot, "config"), "utf8"),
      );
      let bare = false;
      for (const entry of parsed.entries) {
        if (entry.section === "core" && entry.key === "bare") {
          bare = isGitBooleanTrue(entry.value);
        }
      }
      return bare;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Inspects `<workspaceRoot>/.git` (or bare workspace layouts) read-only and returns blockers for
 * bare repositories, external worktrees, submodules, local-path remotes, external object
 * alternates, incomplete Git operations, or corrupt repositories.
 * @public
 */
export async function preflightProjectGit(
  workspaceRoot: string,
  options?: PreflightProjectGitOptions,
): Promise<ProjectMoveGitPreflightResult> {
  const gitPath = NodePath.join(workspaceRoot, ".git");
  const gitOutcome = await lstatIfPresent(gitPath);
  if (gitOutcome.kind === "missing") {
    if (await detectBareWorkspaceRoot(workspaceRoot)) {
      return {
        hasGit: true,
        blockers: [
          {
            code: "git_corrupt_repository",
            message: "Bare Git repositories are not supported for project move.",
            paths: ["HEAD", "objects", "refs"],
          },
        ],
      };
    }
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
  const submodulePaths = new Set<string>();
  const localRemoteNames = new Set<string>();
  let isBareConfig = false;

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

  // Inspect `.git/config` for bare mode, submodules, and local-path remotes (works without Git CLI).
  const configPath = NodePath.join(gitPath, "config");
  const configOutcome = await lstatIfPresent(configPath);
  if (configOutcome.kind === "error") {
    corruptPaths.push(".git/config");
  } else if (configOutcome.kind === "ok") {
    if (!configOutcome.stat.isFile()) {
      corruptPaths.push(".git/config");
    } else {
      try {
        const parsedConfig = parseGitConfigEntries(await NodeFSP.readFile(configPath, "utf8"));
        for (const section of parsedConfig.sections) {
          if (
            section.section === "submodule" &&
            section.subsection !== undefined &&
            section.subsection.length > 0
          ) {
            submodulePaths.add(`.git/config:${section.subsection}`);
          }
        }
        for (const entry of parsedConfig.entries) {
          if (entry.section === "core" && entry.key === "bare") {
            isBareConfig = isGitBooleanTrue(entry.value);
          } else if (
            entry.section === "remote" &&
            (entry.key === "url" || entry.key === "pushurl") &&
            entry.value !== null &&
            isLocalGitRemoteUrl(entry.value)
          ) {
            localRemoteNames.add(entry.subsection ?? "remote");
          }
        }
      } catch {
        corruptPaths.push(".git/config");
      }
    }
  }

  // Check for external object alternates (`git clone --shared` / `--reference`).
  for (const altName of ["alternates", "http-alternates"] as const) {
    const altRel = `.git/objects/info/${altName}`;
    const altPath = NodePath.join(gitPath, "objects", "info", altName);
    const altOutcome = await lstatIfPresent(altPath);
    if (altOutcome.kind === "error") {
      corruptPaths.push(altRel);
    } else if (altOutcome.kind === "ok") {
      if (!altOutcome.stat.isFile()) {
        corruptPaths.push(altRel);
      } else {
        try {
          const altLines = (await NodeFSP.readFile(altPath, "utf8"))
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !line.startsWith("#"));
          if (altLines.length > 0) {
            blockers.push({
              code: "git_corrupt_repository",
              message:
                "Git repository depends on external object alternates that cannot be moved across machines.",
              paths: [altRel],
              count: altLines.length,
            });
          }
        } catch {
          corruptPaths.push(altRel);
        }
      }
    }
  }

  // Submodule indicators on disk (works without Git CLI).
  const gitmodulesOutcome = await lstatIfPresent(NodePath.join(workspaceRoot, ".gitmodules"));
  if (gitmodulesOutcome.kind === "ok" || gitmodulesOutcome.kind === "error") {
    submodulePaths.add(".gitmodules");
  }
  const modulesDir = NodePath.join(gitPath, "modules");
  const modulesOutcome = await lstatIfPresent(modulesDir);
  if (modulesOutcome.kind === "ok") {
    if (!modulesOutcome.stat.isDirectory()) {
      submodulePaths.add(".git/modules");
    } else {
      try {
        const modEntries = (await NodeFSP.readdir(modulesDir)).toSorted();
        for (const modName of modEntries) {
          submodulePaths.add(`.git/modules/${modName}`);
        }
      } catch {
        corruptPaths.push(".git/modules");
      }
    }
  } else if (modulesOutcome.kind === "error") {
    corruptPaths.push(".git/modules");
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

  // When Git CLI is available and basic layout looks sane, run bare, worktree, submodule, remote, and fsck checks.
  const gitCliOptions = {
    ...(options?.env !== undefined ? { env: options.env } : {}),
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  };
  const gitAvailable = await probeGitAvailable(gitCliOptions);
  if (!gitAvailable) {
    blockers.push({
      code: "git_corrupt_repository",
      message:
        "Git CLI is unavailable on the source computer; .git/ cannot be verified or cleaned for transfer.",
      paths: [".git"],
    });
  }
  if (corruptPaths.length === 0 && gitAvailable) {
    try {
      const bareRes = await runGitCommand(
        ["--git-dir", gitPath, "rev-parse", "--is-bare-repository"],
        gitCliOptions,
      );
      if (bareRes.stdout.trim() === "true") {
        isBareConfig = true;
      }
    } catch {
      corruptPaths.push(".git");
    }

    if (corruptPaths.length === 0 && !isBareConfig) {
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
    }

    if (corruptPaths.length === 0 && !isBareConfig) {
      try {
        const stageRes = await runGitCommand(
          ["--git-dir", gitPath, "--work-tree", workspaceRoot, "ls-files", "--stage"],
          gitCliOptions,
        );
        for (const line of stageRes.stdout.split(/\r?\n/)) {
          const match = /^160000 [0-9a-f]{40,64} [0-3]\t(.+)$/.exec(line);
          if (match?.[1]) {
            submodulePaths.add(match[1]);
          }
        }
      } catch {
        // Non-fatal if index is absent on unborn repo; fsck validates below.
      }

      let hasHead = false;
      try {
        await runGitCommand(
          ["--git-dir", gitPath, "rev-parse", "--verify", "--quiet", "HEAD"],
          gitCliOptions,
        );
        hasHead = true;
      } catch (cause) {
        if (exitStatusOf(cause) !== 1) {
          corruptPaths.push(".git");
        }
      }
      if (hasHead && corruptPaths.length === 0) {
        try {
          const treeRes = await runGitCommand(
            ["--git-dir", gitPath, "ls-tree", "-r", "HEAD"],
            gitCliOptions,
          );
          for (const line of treeRes.stdout.split(/\r?\n/)) {
            const match = /^160000 commit [0-9a-f]{40,64}\t(.+)$/.exec(line);
            if (match?.[1]) {
              submodulePaths.add(match[1]);
            }
          }
        } catch {
          corruptPaths.push(".git");
        }
      }
    }

    if (corruptPaths.length === 0 && configOutcome.kind === "ok" && configOutcome.stat.isFile()) {
      try {
        const remoteRes = await runGitCommand(
          [
            "--git-dir",
            gitPath,
            "config",
            "--file",
            configPath,
            "--null",
            "--get-regexp",
            "^remote\\..*\\.(push)?url$",
          ],
          gitCliOptions,
        );
        for (const record of remoteRes.stdout.split("\0")) {
          if (record.length === 0) continue;
          const nl = record.indexOf("\n");
          if (nl === -1) continue;
          const fullKey = record.slice(0, nl);
          const urlValue = record.slice(nl + 1);
          if (isLocalGitRemoteUrl(urlValue)) {
            const nameMatch = /^remote\.(.+)\.(?:push)?url$/i.exec(fullKey);
            localRemoteNames.add(nameMatch?.[1] ?? fullKey);
          }
        }
      } catch (cause) {
        // Exit code 1 means no remote URLs are configured; any other failure indicates a config/pattern error.
        if (exitStatusOf(cause) !== 1) {
          corruptPaths.push(".git/config");
        }
      }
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

  if (isBareConfig) {
    blockers.push({
      code: "git_corrupt_repository",
      message: "Bare Git repositories are not supported for project move.",
      paths: [".git/config"],
    });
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

  if (submodulePaths.size > 0) {
    const paths = [...submodulePaths].toSorted();
    blockers.push({
      code: "git_worktrees_present",
      message: "Remove or decouple Git submodules before moving this project.",
      paths,
      count: paths.length,
    });
  }

  if (localRemoteNames.size > 0) {
    const names = [...localRemoteNames].toSorted();
    blockers.push({
      code: "git_corrupt_repository",
      message: `Git remote(s) point to local filesystem paths that will not exist on the target computer (${names.join(", ")}).`,
      paths: [".git/config"],
      count: names.length,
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

  const gitCliOptions = {
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  };
  if (!(await probeGitAvailable(gitCliOptions))) {
    throw new ProjectMoveError({
      code: "preflight_blocked",
      message:
        "Git CLI is unavailable on the source computer; cannot safely prune checkpoints or rebuild .git/index.",
    });
  }

  const resolvedStagingGitDir = NodePath.resolve(options.stagingGitDir);
  let createdStagingDir = false;
  await NodeFSP.mkdir(NodePath.dirname(resolvedStagingGitDir), { recursive: true, mode: 0o700 });
  try {
    await NodeFSP.mkdir(resolvedStagingGitDir, { mode: 0o700 });
    createdStagingDir = true;
  } catch (cause) {
    if (errorCodeOf(cause) === "EEXIST") {
      throw new ProjectMoveError({
        code: "invalid_request",
        message: "Git staging directory already exists; provide a fresh staging directory.",
      });
    }
    throw cause;
  }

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
    const dstDir = relDir ? NodePath.join(resolvedStagingGitDir, relDir) : resolvedStagingGitDir;
    const entries = await NodeFSP.readdir(srcDir);

    for (const name of entries) {
      const rel = relDir ? `${relDir}/${name}` : name;
      const srcPath = NodePath.join(srcDir, name);
      const dstPath = NodePath.join(dstDir, name);
      const st = await NodeFSP.lstat(srcPath);

      if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) {
        continue;
      }

      if (relDir === "" && st.isDirectory() && STAGING_EXCLUDED_TOP_DIRS.has(name)) {
        continue;
      }
      if (
        relDir === "" &&
        st.isFile() &&
        (STAGING_EXCLUDED_TOP_FILES.has(name) || name.startsWith("sharedindex."))
      ) {
        continue;
      }
      if (st.isFile() && name.endsWith(".lock")) {
        continue;
      }

      if (rel === "refs/t3/orchestration-v2/checkpoints" || rel === "refs/t3/checkpoints") {
        if (st.isDirectory()) {
          await countLooseCheckpointRefs(rel);
        }
        continue;
      }

      if (isForbiddenGitCheckpointPath(`.git/${rel}`)) {
        continue;
      }

      if (st.isDirectory()) {
        await NodeFSP.mkdir(dstPath, { recursive: true, mode: 0o700 });
        await copyClean(rel);
        continue;
      }

      await NodeFSP.mkdir(NodePath.dirname(dstPath), { recursive: true, mode: 0o700 });

      if (rel === "config") {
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

    // Clean up empty checkpoint parent directories left in refs/.
    await removeEmptyDirIfPresent(NodePath.join(resolvedStagingGitDir, "refs/t3/orchestration-v2"));
    await removeEmptyDirIfPresent(NodePath.join(resolvedStagingGitDir, "refs/t3"));

    await runGitCommand(
      [
        "--git-dir",
        resolvedStagingGitDir,
        "-c",
        "gc.autoDetach=false",
        "-c",
        "core.logAllRefUpdates=false",
        "gc",
        "--prune=now",
      ],
      gitCliOptions,
    );

    // Rebuild a clean HEAD-matching index for repositories with commits (never touches workspaceRoot).
    let hasHeadCommit = false;
    try {
      await runGitCommand(
        ["--git-dir", resolvedStagingGitDir, "rev-parse", "--verify", "--quiet", "HEAD"],
        gitCliOptions,
      );
      hasHeadCommit = true;
    } catch (cause) {
      if (exitStatusOf(cause) !== 1) {
        throw cause;
      }
      hasHeadCommit = false;
    }

    if (hasHeadCommit) {
      await runGitCommand(
        [
          "--git-dir",
          resolvedStagingGitDir,
          "--work-tree",
          options.workspaceRoot,
          "-c",
          "core.logAllRefUpdates=false",
          "reset",
          "--mixed",
          "--quiet",
          "HEAD",
        ],
        gitCliOptions,
      );
    }

    await Promise.all([
      NodeFSP.rm(NodePath.join(resolvedStagingGitDir, "hooks"), {
        recursive: true,
        force: true,
      }),
      NodeFSP.rm(NodePath.join(resolvedStagingGitDir, "logs"), {
        recursive: true,
        force: true,
      }),
      NodeFSP.rm(NodePath.join(resolvedStagingGitDir, "ORIG_HEAD"), { force: true }),
    ]);

    return {
      included: true,
      strippedForGitlessTarget: false,
      strippedCheckpointRefs: strippedRefNames.size,
      stagedGitDir: resolvedStagingGitDir,
      removedConfigKeys,
      gcRan: true,
    };
  } catch (cause) {
    if (createdStagingDir) {
      await ensureWritableBeforeRemove(resolvedStagingGitDir).catch(() => undefined);
      await NodeFSP.rm(resolvedStagingGitDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
    if (isProjectMoveError(cause)) {
      throw cause;
    }
    throw new ProjectMoveError({
      code: "internal_error",
      message: `Failed to stage and clean .git directory: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }
}
