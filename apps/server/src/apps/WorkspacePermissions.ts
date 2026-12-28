/**
 * [INPUT]: Live host identity, manifest, last explicit answers and operation ceilings.
 * [OUTPUT]: Effective rules, conditional grant changes, and precommit authorization.
 * [POS]: One policy for installed and published Apps. Only a host-selected source supplies an authority.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  appDirectoryContains,
  validAppPath,
  WORKSPACE_TEXT_BYTES,
  WORKSPACE_BLOB_BYTES,
  type AppProjectFiles,
  type ProjectFileAccess,
  type ProjectFileDecision,
  type ProjectDirectoryRule,
  type ProjectWriteLimit,
  type ProjectFileVersion,
  type WorkspaceFailure,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import {
  additionalLimits,
  approvedLimits,
  projectAccess,
  recordDecision,
  type ProjectDecisions,
} from "../bottega/installedApps/ProjectAccess.ts";
import type { Root } from "./WorkspaceDisk.ts";

export const publishedLimits: readonly ProjectWriteLimit[] = [
  {
    directory: ".",
    operation: "writeText",
    extensions: [],
    direct: false,
    maxBytes: WORKSPACE_TEXT_BYTES,
  },
  {
    directory: ".",
    operation: "createBlob",
    extensions: [".jpg", ".jpeg", ".png", ".gif", ".webp"],
    direct: false,
    maxBytes: WORKSPACE_BLOB_BYTES,
  },
];
export type WorkspaceState = {
  readonly root: Root;
  readonly version: ProjectFileVersion;
  readonly files: AppProjectFiles;
  readonly prior: ProjectDecisions;
  readonly limits: readonly ProjectWriteLimit[];
  readonly save: (decisions: ProjectDecisions) => Effect.Effect<void, WorkspaceFailure>;
};
export type WorkspaceAuthority = {
  readonly load: Effect.Effect<WorkspaceState, WorkspaceFailure>;
  readonly locked: <A>(
    run: Effect.Effect<A, WorkspaceFailure>,
  ) => Effect.Effect<A, WorkspaceFailure>;
};
export const denied: WorkspaceFailure = { status: "permission_denied" };
export const stale: WorkspaceFailure = { status: "stale_snapshot" };
export const changedGrant: WorkspaceFailure = { status: "stale_grant" };
export function sameVersion(left: ProjectFileVersion, right: ProjectFileVersion) {
  if (left.activationId !== right.activationId || left.snapshotId !== right.snapshotId)
    return stale;
  if (left.grantRevision !== right.grantRevision) return changedGrant;
}
function scope({ files, prior, limits }: WorkspaceState) {
  return projectAccess(
    files,
    prior,
    limits.map((limit) => limit.directory),
    prior.policy ? limits : undefined,
  );
}
export function describe(state: WorkspaceState, canManage: boolean): ProjectFileAccess {
  const { version, limits, prior } = state;
  const { read, write } = scope(state);
  const declined = scope({
    ...state,
    prior: {
      ...prior,
      policy: undefined,
      viewOnly: false,
      writes: prior.deniedWrites,
      deniedWrites: prior.writes,
    },
  }).write.effective;
  const declinedReads = scope({
    ...state,
    prior: { ...prior, reads: prior.deniedReads, deniedReads: prior.reads },
  }).read.effective;
  const pending = Boolean(read.pending.length || write.pending.length);
  const declinedWriteLimits = pending ? [] : additionalLimits(limits, prior.policy?.approved);
  const reason = !read.effective.length
    ? "needs_read"
    : !canManage
      ? "read_only"
      : pending
        ? "pending"
        : prior.viewOnly
          ? "view_only"
          : declined.length || declinedReads.length || declinedWriteLimits.length
            ? "partial"
            : undefined;
  return {
    version,
    canManage,
    read: read.effective,
    write: canManage ? write.effective : [],
    availableWrites: scope({
      ...state,
      prior: {
        ...prior,
        policy: undefined,
        viewOnly: false,
        writes: state.files.write ?? [],
        deniedWrites: [],
      },
    }).write.effective,
    declinedReads,
    declinedWrites: declined,
    ...(declinedWriteLimits.length ? { declinedWriteLimits } : {}),
    pendingReads: read.pending,
    pendingWrites: write.pending,
    writeLimits: pending ? limits : approvedLimits(limits, prior),
    prompt: canManage && pending ? (version.grantRevision === null ? "first" : "upgrade") : "none",
    ...(reason ? { reason } : {}),
  };
}
export function decide(
  state: WorkspaceState,
  answer: ProjectFileDecision,
): ProjectDecisions | undefined {
  const { version, prior, files, limits } = state;
  const shown = scope(state);
  const first = version.grantRevision === null;
  const pending = shown.read.pending.length || shown.write.pending.length;
  switch (answer) {
    case "allow_current":
      return first && pending ? recordDecision(prior, shown, "allow") : undefined;
    case "allow_new":
    case "keep_current":
      return !first && pending
        ? recordDecision(prior, shown, answer === "allow_new" ? "allow" : "decline")
        : undefined;
    case "view_only":
      return prior.viewOnly || (!pending && !shown.write.effective.length && !files.write?.length)
        ? undefined
        : { ...prior, viewOnly: true };
    case "allow_reads":
    case "allow_writes":
    case "allow_all_writes": {
      if (first) return;
      // A switch restores the old grant. Only explicitly accepting the listed
      // changes can expand the approved operation, extensions or byte ceiling.
      if (
        answer === "allow_writes" &&
        prior.viewOnly &&
        (prior.writes.length || prior.deniedWrites.length)
      )
        return { ...prior, viewOnly: false };
      const reading = answer === "allow_reads";
      const roots = reading
        ? files.read
        : limits.flatMap(({ directory }) =>
            (files.write ?? []).flatMap((write) =>
              appDirectoryContains(directory, write)
                ? [write]
                : appDirectoryContains(write, directory)
                  ? [directory]
                  : [],
            ),
          );
      if (!roots.length) return;
      const writable = projectAccess(
        files,
        { ...prior, viewOnly: false, writes: roots, deniedWrites: [] },
        roots,
      ).write.effective;
      if (!reading && !writable.length) return;
      const relevant = reading
        ? roots
        : writable.filter((r) => r.effect === "include").map((r) => r.directory);
      const preserve = (paths: readonly string[]) =>
        paths.filter((p) => !relevant.some((d) => appDirectoryContains(d, p)));
      if (reading)
        return {
          ...prior,
          reads: [...preserve(prior.reads), ...roots],
          deniedReads: preserve(prior.deniedReads),
        };
      return {
        ...prior,
        viewOnly: false,
        ...(prior.policy && answer === "allow_all_writes"
          ? { policy: { approved: limits, reviewed: limits } }
          : {}),
        writes: [...preserve(prior.writes), ...relevant],
        deniedWrites: [
          ...preserve(prior.deniedWrites),
          ...writable.filter((r) => r.effect === "exclude").map((r) => r.directory),
        ],
      };
    }
  }
}
export const includesPath = (rules: readonly ProjectDirectoryRule[], relative: string) =>
  rules.findLast((r) => appDirectoryContains(r.directory, relative))?.effect === "include";
export function authorizeFile(
  access: ProjectFileAccess,
  relative: string,
  operation: "list" | "readText" | "readBlob" | "writeText" | "createBlob",
  size = 0,
): WorkspaceFailure | undefined {
  const listing = operation === "list";
  const directory = listing
    ? relative
    : relative.slice(0, Math.max(0, relative.lastIndexOf("/"))) || ".";
  if (
    access.prompt !== "none" ||
    !validAppPath(relative, listing) ||
    !includesPath(access.read, directory)
  )
    return denied;
  if (operation !== "writeText" && operation !== "createBlob") return;
  if (!includesPath(access.write, directory)) return denied;
  const limits = access.writeLimits.filter(
    (l) =>
      l.operation === operation &&
      (l.direct ? l.directory === directory : appDirectoryContains(l.directory, directory)) &&
      (!l.extensions.length || l.extensions.some((ext) => relative.toLowerCase().endsWith(ext))),
  );
  if (!limits.length) return denied;
  if (!limits.some((l) => size <= l.maxBytes)) return { status: "too_large" };
}
