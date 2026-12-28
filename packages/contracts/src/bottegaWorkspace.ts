/**
 * [INPUT]: Project identity, installed package identity and directory rules.
 * [OUTPUT]: Host-only consent, pinned document versions and bounded workspace RPCs.
 * [POS]: Shared by both kinds of project App. No host path, grant token or file handle crosses the wire.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";
import { NonNegativeInt, ProjectId } from "./baseSchemas.ts";
import { InstalledAppId, ProjectDirectoryRule, ProjectWriteLimit } from "./bottegaInstalledApps.ts";

export const WORKSPACE_TEXT_BYTES = 1024 * 1024;
export const WORKSPACE_BLOB_BYTES = 25 * 1024 * 1024;
export const WORKSPACE_CHUNK_BYTES = 192 * 1024;

export function validAppPath(path: string, directory = false) {
  if (path === ".") return directory;
  return (
    !path.startsWith("~") &&
    path.split("/").every((name) => {
      const key = name.normalize("NFKC").toLowerCase();
      return (
        key !== "" &&
        !/[. ]$/u.test(key) &&
        !/[\\/:*?"<>|\p{Cc}]/u.test(key) &&
        key !== ".git" &&
        key !== "git~1" &&
        key !== ".bottega" &&
        !key.startsWith(".env")
      );
    })
  );
}

const token = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256));
const path = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096));
export const ProjectFileRef = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("project"),
    projectId: ProjectId,
    appId: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{1,39}$/)),
  }),
  Schema.Struct({
    kind: Schema.Literal("installedProject"),
    projectId: ProjectId,
    installationId: InstalledAppId,
    bindingId: token,
  }),
]);
export type ProjectFileRef = typeof ProjectFileRef.Type;
export const ProjectFileVersion = Schema.Struct({
  snapshotId: token,
  activationId: token,
  grantRevision: Schema.NullOr(NonNegativeInt),
});
export type ProjectFileVersion = typeof ProjectFileVersion.Type;
export const ProjectFileDecision = Schema.Literals([
  "allow_current",
  "keep_current",
  "allow_new",
  "view_only",
  "allow_writes",
  "allow_all_writes",
  "allow_reads",
]);
export type ProjectFileDecision = typeof ProjectFileDecision.Type;
export const ProjectFileGrant = Schema.Struct({
  ref: ProjectFileRef,
  version: ProjectFileVersion,
  decision: ProjectFileDecision,
});
export type ProjectFileGrant = typeof ProjectFileGrant.Type;
const rules = Schema.Array(ProjectDirectoryRule);
export const ProjectFileAccess = Schema.Struct({
  version: ProjectFileVersion,
  read: rules,
  write: rules,
  pendingReads: rules,
  pendingWrites: rules,
  availableWrites: Schema.optionalKey(rules),
  declinedReads: rules,
  declinedWrites: rules,
  declinedWriteLimits: Schema.optionalKey(Schema.Array(ProjectWriteLimit)),
  writeLimits: Schema.Array(ProjectWriteLimit),
  prompt: Schema.Literals(["none", "first", "upgrade"]),
  canManage: Schema.Boolean,
  reason: Schema.optionalKey(
    Schema.Literals(["view_only", "read_only", "needs_read", "pending", "partial"]),
  ),
});
export type ProjectFileAccess = typeof ProjectFileAccess.Type;
export const WorkspaceFailure = Schema.Struct({
  status: Schema.Literals([
    "permission_denied",
    "stale_grant",
    "stale_snapshot",
    "conflict",
    "not_found",
    "already_exists",
    "too_large",
    "unsupported_format",
    "unsupported_filesystem",
    "stale_cursor",
    "busy",
    "transfer_expired",
    "cancelled",
  ]),
});
export type WorkspaceFailure = typeof WorkspaceFailure.Type;
export const ProjectFileAccessResult = Schema.Union([
  WorkspaceFailure,
  Schema.Struct({ status: Schema.Literal("ok"), access: ProjectFileAccess }),
]);
export type ProjectFileAccessResult = typeof ProjectFileAccessResult.Type;
const document = { ref: ProjectFileRef, version: ProjectFileVersion };
const transfer = { transferId: token, offset: NonNegativeInt };
const data = Schema.String.check(Schema.isMaxLength((WORKSPACE_CHUNK_BYTES / 3) * 4));
const cancel = Schema.Struct({ operation: Schema.Literal("cancel"), transferId: token });
export const WorkspaceReadRequest = Schema.Union([
  Schema.Struct({
    operation: Schema.Literal("list"),
    path,
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
    cursor: Schema.optionalKey(token),
  }),
  Schema.Struct({ operation: Schema.Literal("readText"), path }),
  Schema.Struct({ operation: Schema.Literal("readBlob"), path }),
  Schema.Struct({ operation: Schema.Literal("readChunk"), ...transfer }),
  cancel,
]);
export const WorkspaceWriteRequest = Schema.Union([
  Schema.Struct({
    operation: Schema.Literal("writeText"),
    path,
    // A valid but oversized save receives too_large from the service, not a schema fault.
    text: Schema.String,
    expectedRevision: token,
  }),
  Schema.Struct({
    operation: Schema.Literal("createBlob"),
    path,
    size: NonNegativeInt,
    mime: token,
  }),
  Schema.Struct({ operation: Schema.Literal("writeChunk"), ...transfer, data }),
  Schema.Struct({ operation: Schema.Literal("finishBlob"), ...transfer }),
]);
export const WorkspaceRead = Schema.Struct({ ...document, request: WorkspaceReadRequest });
export type WorkspaceRead = typeof WorkspaceRead.Type;
export const WorkspaceWrite = Schema.Struct({ ...document, request: WorkspaceWriteRequest });
export type WorkspaceWrite = typeof WorkspaceWrite.Type;

const ok = { status: Schema.Literal("ok") };
const metadata = { size: NonNegativeInt, mtimeMs: Schema.Number, revision: token };
export const WorkspaceEntry = Schema.Struct({
  path,
  type: Schema.Literals(["directory", "file"]),
  size: Schema.optionalKey(NonNegativeInt),
  mtimeMs: Schema.optionalKey(Schema.Number),
});
export type WorkspaceEntry = typeof WorkspaceEntry.Type;
export const WorkspaceReadResult = Schema.Union([
  WorkspaceFailure,
  Schema.Struct({ ...ok, entries: Schema.Array(WorkspaceEntry), nextCursor: Schema.NullOr(token) }),
  Schema.Struct({
    ...ok,
    ...metadata,
    text: Schema.String,
    eol: Schema.Literals(["lf", "crlf", "cr", "mixed", "none"]),
  }),
  Schema.Struct({
    ...ok,
    ...transfer,
    size: NonNegativeInt,
    mime: Schema.String,
    data,
    done: Schema.Boolean,
  }),
]);
export type WorkspaceReadResult = typeof WorkspaceReadResult.Type;
export const WorkspaceWriteResult = Schema.Union([
  WorkspaceFailure,
  Schema.Struct({ ...ok, ...metadata }),
  Schema.Struct({ ...ok, ...transfer }),
  Schema.Struct({ ...ok, path, size: NonNegativeInt }),
]);
export type WorkspaceWriteResult = typeof WorkspaceWriteResult.Type;
/** Only the host binds identity, version, and previous decisions to a port. */
export function workspaceContext(access: ProjectFileAccess) {
  const { read, write, writeLimits, reason } = access;
  return { read, write, writeLimits, ...(reason ? { reason } : {}) };
}
const decodeRead = Schema.decodeUnknownSync(WorkspaceReadRequest, { onExcessProperty: "error" });
const decodeWrite = Schema.decodeUnknownSync(WorkspaceWriteRequest, { onExcessProperty: "error" });
export function decodeWorkspaceCall(method: string, params: unknown) {
  if (
    !method.startsWith("workspace.") ||
    !params ||
    typeof params !== "object" ||
    "operation" in params
  )
    return;
  const operation = method.slice("workspace.".length);
  const value = { ...params, operation };
  return ["writeText", "createBlob", "writeChunk", "finishBlob"].includes(operation)
    ? { kind: "write" as const, request: decodeWrite(value) }
    : { kind: "read" as const, request: decodeRead(value) };
}
