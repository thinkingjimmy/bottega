/**
 * [INPUT]: Official project sources, verified release archives, the host store and the authenticated App caller.
 * [OUTPUT]: One installation per source, durable project approvals and atomic activation changes.
 * [POS]: Project branch of InstalledAppService. No workspace write occurs during install or consent.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Snapshot storage and workspace identity use native file metadata.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import { readAppIcon } from "../../apps/AppIcon.ts";
import { cleanupAppAi } from "../../apps/ai/AppAiCleanup.ts";
import * as NodePath from "node:path";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  AppManifest,
  ProjectDbError,
  ProjectWriteLimit,
  type ProjectFileRef,
  type WorkspaceFailure,
  type ProjectRecordsInput,
  type ProjectRecordsSubscribe,
  InstalledAppError,
  type InstalledProjectOpen,
  type InstalledProjectSummary,
  type InstalledProjectChange,
  type InstalledProjectChangeResult,
  type InstalledAppChanged,
  type InstalledAppId,
} from "@t3tools/contracts/bottega";
import {
  changedGrant,
  denied,
  stale,
  type WorkspaceAuthority,
} from "../../apps/WorkspacePermissions.ts";
import { WorkspaceFiles } from "../../apps/WorkspaceFiles.ts";
import { resolveRoot, disk } from "../../apps/WorkspaceDisk.ts";
import { projectAccess, recordDecision, type ProjectDecisions } from "./ProjectAccess.ts";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Clock from "effect/Clock";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { CurrentAppClient, currentAppSurface } from "../../apps/AppClients.ts";
import * as Stream from "effect/Stream";
import { ProjectDb, ProjectReadMode } from "../../projectDb/ProjectDb.ts";
import { ProjectStoreV2 } from "../../orchestration-v2/ProjectStore.ts";
import { ProjectMoveFence } from "../projectMove/ProjectMoveFence.ts";
import { compareSemverVersions as compareSemver } from "@t3tools/shared/semver";
import { verifyInstalledAppArchive } from "./BundleVerifier.ts";
import type { OfficialReleaseFetcher } from "./GitHubReleaseFetcher.ts";
import {
  findOfficialAppAllowlistEntry,
  type OfficialAppAllowlistEntry,
} from "./OfficialAppAllowlist.ts";

type Row = {
  installation_id: string;
  package_id: string;
  owner_source: string;
  snapshot_id: string;
  activation_id: string;
  version: string;
  schema_version: number;
  sha256: string;
  manifest_json: string;
};
type Binding = {
  binding_id: string;
  project_id: ProjectId;
  root_identity: string;
  activation_id: string;
  grant_revision: number;
  policy_json: string;
  read_json: string;
  write_json: string;
  denied_reads: string;
  denied_writes: string;
  view_only: number;
};
type Ticket = {
  installation: string;
  activation: string;
  connection: string;
  projectId: ProjectId;
  root: string;
  expires: number;
  prior: string | undefined;
  revision: number | undefined;
};
const id = () => NodeCrypto.randomBytes(18).toString("base64url");
const error = (code: InstalledAppError["code"], message: string) =>
  new InstalledAppError({ code, message });
const changed = () => error("installation_changed", "The App or project changed. Review it again.");
const unavailable = () =>
  error("unsupported_client", "Open this App on the desktop with project access.");
const isInstallError = Schema.is(InstalledAppError);
const mapError = (cause: unknown) =>
  isInstallError(cause)
    ? cause
    : error("install_failed", "Could not complete the project App operation.");
const storage = <A>(operation: () => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: mapError });
const encodeManifest = Schema.encodeSync(Schema.fromJsonString(AppManifest));
const encodePaths = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
const decodeManifest = Schema.decodeUnknownSync(Schema.fromJsonString(AppManifest));
const paths = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Schema.String)));
const limitsSchema = Schema.Array(ProjectWriteLimit);
const policySchema = Schema.fromJsonString(
  Schema.Union([
    limitsSchema,
    Schema.Struct({
      approved: limitsSchema,
      reviewed: limitsSchema,
    }),
  ]),
);
const encodePolicy = Schema.encodeSync(policySchema);
const decodePolicy = Schema.decodeUnknownSync(policySchema);
function decisions(binding: Binding | undefined): ProjectDecisions | undefined {
  if (!binding) return;
  const policy = decodePolicy(binding.policy_json);
  return {
    policy: "approved" in policy ? policy : { approved: policy, reviewed: policy },
    reads: paths(binding.read_json),
    writes: paths(binding.write_json),
    deniedReads: paths(binding.denied_reads),
    deniedWrites: paths(binding.denied_writes),
    viewOnly: binding.view_only === 1,
  };
}
function access(
  manifest: AppManifest,
  binding?: Binding,
  limits: readonly ProjectWriteLimit[] = [],
) {
  if (!manifest.projectFiles) throw changed();
  return projectAccess(
    manifest.projectFiles,
    decisions(binding),
    limits.map((l) => l.directory),
    limits,
  );
}
export const makeProjectInstalls = Effect.fn("ProjectInstalls.make")(function* (options: {
  readonly allowlist: readonly OfficialAppAllowlistEntry[];
  readonly releaseFetcher: OfficialReleaseFetcher;
  readonly rootDir: string;
  readonly clientVersion: string;
  readonly events: Stream.Stream<InstalledAppChanged>;
  readonly emit: (event: Omit<InstalledAppChanged, "at">) => void;
}) {
  const sql = yield* SqlClient.SqlClient;
  const workspace = Option.getOrUndefined(yield* Effect.serviceOption(WorkspaceFiles));
  const database = Option.getOrUndefined(yield* Effect.serviceOption(ProjectDb));
  const projects = Option.getOrUndefined(yield* Effect.serviceOption(ProjectStoreV2));
  const fence = Option.getOrUndefined(yield* Effect.serviceOption(ProjectMoveFence));
  const lock = yield* KeyedLock.make<string>();
  const purge = yield* cleanupAppAi;
  yield* purge;
  const tickets = new Map<string, Ticket>();
  const directory = NodePath.join(options.rootDir, "project");
  const expireTickets = (installation: string, projectId?: ProjectId) => {
    for (const [key, request] of tickets) {
      if (
        request.installation === installation &&
        (projectId === undefined || request.projectId === projectId)
      )
        tickets.delete(key);
    }
  };
  // A process exit can leave a staged snapshot. Only clean our own marked folders
  // after consulting the durable registry. Never touch a registered snapshot or project.
  const recover = yield* Effect.cached(
    Effect.gen(function* () {
      const rows = yield* sql<{
        installation_id: string;
        snapshot_id: string;
      }>`SELECT installation_id,snapshot_id FROM bottega_project_snapshots`;
      const retained = new Set(rows.map((row) => row.installation_id + "/" + row.snapshot_id));
      yield* storage(async () => {
        for (const install of await NodeFSP.readdir(directory, { withFileTypes: true })) {
          if (!install.isDirectory() || !/^inst_[A-Za-z0-9_-]{24}$/u.test(install.name)) continue;
          const parent = NodePath.join(directory, install.name);
          for (const snapshot of await NodeFSP.readdir(parent, { withFileTypes: true })) {
            if (!snapshot.isDirectory() || !/^[A-Za-z0-9_-]{24}$/u.test(snapshot.name)) continue;
            const root = NodePath.join(parent, snapshot.name);
            const marker = NodePath.join(root, ".installing");
            if (!(await NodeFSP.lstat(marker).catch(() => undefined))?.isFile()) continue;
            if (retained.has(install.name + "/" + snapshot.name))
              await NodeFSP.rm(marker, { force: true });
            else await NodeFSP.rm(root, { force: true, recursive: true });
          }
        }
      }).pipe(Effect.ignore);
    }),
  );
  const all = Effect.fn("ProjectInstalls.all")(function* () {
    return yield* sql<Row>`SELECT i.*,s.manifest_json,s.sha256,s.version,s.schema_version FROM bottega_project_installs i
     JOIN bottega_project_snapshots s ON i.installation_id=s.installation_id AND i.snapshot_id=s.snapshot_id`;
  });
  const bindings = (installation: string) =>
    sql<Binding>`SELECT * FROM bottega_project_bindings WHERE installation_id=${installation}`;
  const source = (row: Row) => {
    const entry = findOfficialAppAllowlistEntry(row.package_id, options.allowlist);
    return entry?.project?.ownerSource === row.owner_source ? entry : undefined;
  };
  const project = Effect.fn("ProjectInstalls.project")(function* (projectId: ProjectId) {
    if (!projects || fence?.isFenced(projectId)) return;
    const item = Option.getOrUndefined(yield* projects.get(projectId));
    if (!item || item.archivedAt || item.deletedAt) return;
    const root = yield* storage(async () => {
      const real = await NodeFSP.realpath(item.workspaceRoot);
      const stat = await NodeFSP.stat(real, { bigint: true });
      if (!stat.isDirectory()) return;
      return encodePaths([real, String(stat.dev), String(stat.ino)]);
    }).pipe(Effect.orElseSucceed(() => undefined));
    if (root) return { root, title: item.title, workspaceRoot: item.workspaceRoot };
  });
  const summary = Effect.fn("ProjectInstalls.summary")(function* (row: Row) {
    const client = yield* CurrentAppClient;
    const manifest = decodeManifest(row.manifest_json);
    const visible: Array<InstalledProjectSummary["bindings"][number]> = [];
    if (client?.canRead)
      for (const b of yield* bindings(row.installation_id)) {
        const target = yield* project(b.project_id);
        if (!target || target.root !== b.root_identity) continue;
        const { read, write } = access(manifest, b, source(row)?.project?.writeLimits);
        visible.push({
          bindingId: b.binding_id,
          projectId: b.project_id,
          projectName: target.title,
          activationId: b.activation_id,
          canRead: read.effective.length > 0,
          canWrite: client.canManage && write.effective.length > 0,
          pendingRead: read.pending,
          pendingWrite: write.pending,
        });
      }
    const snapshots = yield* sql<{
      snapshotId: string;
      version: string;
    }>`SELECT snapshot_id AS snapshotId,version FROM bottega_project_snapshots WHERE installation_id=${row.installation_id} ORDER BY installed_at DESC`;
    return {
      kind: "project" as const,
      repo: source(row)?.repo ?? row.package_id,
      canManage: client?.canManage === true,
      installationId: row.installation_id,
      packageId: row.package_id,
      name: manifest.name,
      icon: yield* Effect.promise(() =>
        readAppIcon(
          NodePath.join(directory, row.installation_id, row.snapshot_id, "files"),
          manifest.icon,
          source(row)?.icon,
        ),
      ),
      snapshotId: row.snapshot_id,
      version: row.version,
      sha256: row.sha256,
      supportedClients: ["desktop"] as const,
      bindings: visible,
      snapshots,
    } satisfies InstalledProjectSummary;
  });
  const list = Effect.fn("ProjectInstalls.list")(function* () {
    if ((yield* currentAppSurface) !== "desktop") return [];
    return yield* Effect.forEach((yield* all()).filter(source), summary);
  }, Effect.mapError(mapError));

  const activate = Effect.fn("ProjectInstalls.activate")(function* (row: Row, snapshot: string) {
    yield* sql`UPDATE bottega_project_installs SET snapshot_id=${snapshot},activation_id=${id()} WHERE installation_id=${row.installation_id}`;
    yield* sql`UPDATE bottega_project_bindings SET activation_id=lower(hex(randomblob(18))) WHERE installation_id=${row.installation_id}`;
  });
  const verify = Effect.fn("ProjectInstalls.verify")(function* (
    entry: OfficialAppAllowlistEntry,
    archiveBytes: Buffer,
    expectedSha256: string,
  ) {
    const bundle = yield* Effect.tryPromise({
      try: () => verifyInstalledAppArchive({ archiveBytes, allowlistEntry: entry, expectedSha256 }),
      catch: mapError,
    });
    if (compareSemver(options.clientVersion, bundle.minClientVersion) < 0)
      return yield* error("client_version_too_old", "Update Bottega before installing.");
    return bundle;
  });
  const install = Effect.fn("ProjectInstalls.install")(function* (
    input: Extract<InstalledProjectChange, { action: "install" }>,
    row: Row | undefined,
  ) {
    const entry = findOfficialAppAllowlistEntry(input.packageId, options.allowlist);
    if (!entry?.project) return yield* error("not_in_allowlist", "Unknown project App source.");
    if (row && source(row) !== entry) return yield* changed();
    if (
      row?.installation_id !== input.previous?.installationId ||
      row?.snapshot_id !== input.previous?.snapshotId
    )
      return yield* changed();
    if (row && compareSemver(input.version, row.version) <= 0) return yield* changed();
    const release = yield* Effect.tryPromise({
      try: () => options.releaseFetcher.fetchRelease(entry, input.version),
      catch: mapError,
    });
    if (release.sha256 !== input.expectedSha256 || release.version !== input.version)
      return yield* error("checksum_mismatch", "The preview changed. Review the release again.");
    if (compareSemver(options.clientVersion, release.minClientVersion) < 0)
      return yield* error("client_version_too_old", "Update Bottega before installing.");
    const bytes = yield* Effect.tryPromise({
      try: () => options.releaseFetcher.downloadAsset(release, entry.maxArchiveBytes),
      catch: mapError,
    });
    if (bytes.length !== release.assetSize)
      return yield* error("checksum_mismatch", "The release size changed.");
    const bundle = yield* verify(entry, bytes, input.expectedSha256);
    if (row && bundle.schemaVersion !== row.schema_version)
      return yield* error(
        "schema_incompatible",
        "The new release requires a different project schema.",
      );
    const installation = row?.installation_id ?? "inst_" + id();
    const snapshot = id();
    const root = NodePath.join(directory, installation, snapshot);
    const installedAt = DateTime.formatIso(yield* DateTime.now);
    yield* Effect.gen(function* () {
      yield* storage(async () => {
        await NodeFSP.mkdir(root, { recursive: true });
        await NodeFSP.writeFile(NodePath.join(root, ".installing"), "", { flag: "wx" });
        await NodeFSP.writeFile(NodePath.join(root, "archive.zip"), bytes, { flag: "wx" });
        for (const [name, content] of bundle.files) {
          const path = NodePath.join(root, "files", name);
          await NodeFSP.mkdir(NodePath.dirname(path), { recursive: true });
          await NodeFSP.writeFile(path, content, { flag: "wx" });
        }
      });
      if ((yield* currentAppSurface) !== "desktop") return yield* unavailable();
      yield* sql.withTransaction(
        Effect.gen(function* () {
          if (!row)
            yield* sql`INSERT INTO bottega_project_installs VALUES(${installation},${entry.packageId},${entry.project!.ownerSource},${snapshot},${id()},${installedAt})`;
          yield* sql`INSERT INTO bottega_project_snapshots VALUES(${installation},${snapshot},${release.version},${bundle.sha256},${bundle.schemaVersion},${encodeManifest(bundle.manifest)},${installedAt})`;
          if (row) yield* activate(row, snapshot);
        }),
      );
    }).pipe(
      Effect.onError(() =>
        storage(() => NodeFSP.rm(root, { force: true, recursive: true })).pipe(Effect.ignore),
      ),
      Effect.tap(() =>
        storage(() => NodeFSP.rm(NodePath.join(root, ".installing"), { force: true })).pipe(
          Effect.ignore,
        ),
      ),
      // Finish staging and the registry transaction as one unit even on socket teardown.
      Effect.uninterruptible,
    );
    return installation;
  });
  const change = Effect.fn("ProjectInstalls.change")(function* (input: InstalledProjectChange) {
    const client = yield* CurrentAppClient;
    if (!client?.canManage || (yield* currentAppSurface) !== "desktop") return yield* unavailable();
    yield* recover;
    const key =
      input.action === "install"
        ? input.packageId
        : (yield* all()).find((row) => row.installation_id === input.installationId)?.package_id;
    if (!key) return yield* changed();
    return yield* lock.withLock(
      key,
      Effect.gen(function* () {
        if ((yield* currentAppSurface) !== "desktop") return yield* unavailable();
        const row = (yield* all()).find((item) => item.package_id === key);
        const done = Effect.fn("ProjectInstalls.receipt")(function* (
          installationId: InstalledAppId,
          kind: InstalledAppChanged["kind"],
        ) {
          if (
            input.action === "install" ||
            input.action === "uninstall" ||
            input.action === "rollback"
          ) {
            expireTickets(installationId);
            if (workspace) yield* workspace.invalidateInstall(installationId);
          }
          yield* purge;
          options.emit({ kind, installationId, packageId: key });
          const active = (yield* all()).find((item) => item.installation_id === installationId);
          return {
            installationId,
            ...(active ? { installation: yield* summary(active) } : {}),
          } satisfies InstalledProjectChangeResult;
        });
        if (input.action === "install") {
          if (row?.sha256 === input.expectedSha256 && row.version === input.version && source(row))
            return { installationId: row.installation_id, installation: yield* summary(row) };
          const installation = yield* install(input, row);
          return yield* done(installation, row ? "updated" : "installed");
        }
        if (
          !row ||
          row.installation_id !== input.installationId ||
          row.snapshot_id !== input.snapshotId
        )
          return yield* changed();
        const installationId = row.installation_id;
        if (input.action === "uninstall") {
          yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM bottega_project_bindings WHERE installation_id=${installationId}`;
              yield* sql`DELETE FROM bottega_project_snapshots WHERE installation_id=${installationId}`;
              yield* sql`DELETE FROM bottega_project_installs WHERE installation_id=${installationId}`;
            }),
          );
          yield* storage(() =>
            NodeFSP.rm(NodePath.join(directory, installationId), { force: true, recursive: true }),
          ).pipe(Effect.ignore);
          return yield* done(installationId, "uninstalled");
        }
        if (input.action === "unbind") {
          const removed = yield* sql<{
            project_id: ProjectId;
          }>`DELETE FROM bottega_project_bindings WHERE installation_id=${installationId} AND binding_id=${input.bindingId} RETURNING project_id`;
          if (!removed[0]) return yield* changed();
          expireTickets(installationId, removed[0].project_id);
          if (workspace) yield* workspace.invalidateInstall(installationId, input.bindingId);
          return yield* done(installationId, "updated");
        }
        const entry = source(row);
        if (!entry) return yield* changed();
        if (input.action === "rollback") {
          const [target] = yield* sql<{
            sha256: string;
            schema_version: number;
          }>`SELECT sha256,schema_version FROM bottega_project_snapshots
          WHERE installation_id=${installationId} AND snapshot_id=${input.targetSnapshotId}`;
          if (
            !target ||
            target.schema_version !== 1 ||
            target.schema_version !== row.schema_version
          )
            return yield* changed();
          const bytes = yield* storage(() =>
            NodeFSP.readFile(
              NodePath.join(directory, installationId, input.targetSnapshotId, "archive.zip"),
            ),
          );
          const checked = yield* verify(entry, bytes, target.sha256);
          const intact = yield* storage(async () => {
            for (const [name, content] of checked.files) {
              const stored = await NodeFSP.readFile(
                NodePath.join(directory, installationId, input.targetSnapshotId, "files", name),
              );
              if (!content.equals(stored)) return false;
            }
            return true;
          });
          if (!intact) return yield* changed();
          yield* sql.withTransaction(activate(row, input.targetSnapshotId));
          return yield* done(installationId, "rolled_back");
        }
        const now = yield* Clock.currentTimeMillis;
        for (const [key, request] of tickets) if (request.expires <= now) tickets.delete(key);
        const manifest = decodeManifest(row.manifest_json);
        if (input.action === "prepare") {
          const target = yield* project(input.projectId);
          if (!target) return yield* changed();
          const prior = (yield* bindings(installationId)).find(
            (b) => b.project_id === input.projectId,
          );
          const { read, write } = access(
            manifest,
            prior?.root_identity === target.root ? prior : undefined,
            entry.project?.writeLimits,
          );
          if (tickets.size >= 256)
            return yield* error("install_failed", "Too many pending requests.");
          const ticket = id();
          tickets.set(ticket, {
            installation: installationId,
            activation: row.activation_id,
            connection: client.connection,
            projectId: input.projectId,
            root: target.root,
            expires: now + 300000,
            prior: prior?.activation_id,
            revision: prior?.grant_revision,
          });
          return {
            installationId,
            pending: {
              ticket,
              projectId: input.projectId,
              projectName: target.title,
              writeLimits: entry.project?.writeLimits ?? [],
              currentRead: read.effective,
              currentWrite: write.effective,
              read: read.pending,
              write: write.pending,
            },
          } satisfies InstalledProjectChangeResult;
        }
        const request = tickets.get(input.ticket);
        if (
          !request ||
          request.activation !== row.activation_id ||
          request.installation !== installationId ||
          request.connection !== client.connection
        )
          return yield* changed();
        if (input.action === "cancel") {
          tickets.delete(input.ticket);
          return { installationId };
        }
        expireTickets(installationId, request.projectId);
        const target = yield* project(request.projectId);
        if (!target || target.root !== request.root) return yield* changed();
        const previous = (yield* bindings(installationId)).find(
          (b) => b.project_id === request.projectId,
        );
        if (
          previous?.activation_id !== request.prior ||
          previous?.grant_revision !== request.revision
        )
          return yield* changed();
        const prior = previous?.root_identity === target.root ? previous : undefined;
        const shown = access(manifest, prior, entry.project?.writeLimits);
        if (!prior && input.decision === "decline") return { installationId };
        if (prior && input.decision === "view") return yield* changed();
        const { reads, writes, deniedReads, deniedWrites, viewOnly, policy } = recordDecision(
          decisions(prior),
          shown,
          input.decision,
        );
        yield* sql`INSERT INTO bottega_project_bindings
        (installation_id,binding_id,project_id,root_identity,activation_id,grant_revision,read_json,write_json,denied_reads,denied_writes,view_only,policy_json,decided_at) VALUES(${installationId},${prior?.binding_id ?? id()},${request.projectId},${target.root},
        ${prior?.activation_id ?? id()},${(prior?.grant_revision ?? 0) + 1},${encodePaths(reads)},${encodePaths(writes)},
        ${encodePaths(deniedReads)},
        ${encodePaths(deniedWrites)},${viewOnly ? 1 : 0},${encodePolicy(policy ?? [])},CURRENT_TIMESTAMP)
        ON CONFLICT(installation_id,project_id) DO UPDATE SET binding_id=excluded.binding_id,root_identity=excluded.root_identity,
        activation_id=excluded.activation_id,grant_revision=excluded.grant_revision,read_json=excluded.read_json,write_json=excluded.write_json,
        denied_reads=excluded.denied_reads,denied_writes=excluded.denied_writes,view_only=excluded.view_only,policy_json=excluded.policy_json,decided_at=CURRENT_TIMESTAMP`;
        if (workspace && previous)
          yield* workspace.invalidateInstall(installationId, previous.binding_id);
        return yield* done(installationId, "updated");
      }),
    );
  }, Effect.mapError(mapError));
  const authorize = Effect.fn("ProjectInstalls.authorize")(function* (ref: InstalledProjectOpen) {
    const row = (yield* all()).find(
      (item) => item.installation_id === ref.installationId && item.snapshot_id === ref.snapshotId,
    );
    if (!row || !source(row) || row.schema_version !== 1) return yield* changed();
    const b = (yield* bindings(row.installation_id)).find(
      (item) =>
        item.binding_id === ref.bindingId &&
        item.project_id === ref.projectId &&
        item.activation_id === ref.activationId,
    );
    if (!b || b.root_identity !== (yield* project(ref.projectId))?.root) return yield* changed();
    const manifest = decodeManifest(row.manifest_json);
    const policy = source(row)?.project;
    if (
      !policy ||
      manifest.agent ||
      manifest.ai?.functions.some(
        (fn) => fn.access !== "none" || !policy.functions.includes(fn.name),
      )
    )
      return yield* unavailable();
    const { read, write } = access(manifest, b, policy.writeLimits);
    const caller = yield* CurrentAppClient;
    if (caller?.canManage && (read.pending.length || write.pending.length)) return yield* changed();
    if (!manifest.supportedClients?.includes("desktop") || !read.effective.length)
      return yield* unavailable();
    return {
      manifest,
      root: NodePath.join(directory, ref.installationId, ref.snapshotId, "files"),
      read: read.effective,
      write: write.effective,
      ownerSource: row.owner_source,
    };
  }, Effect.mapError(mapError));
  const inspectStorage = Effect.fn("ProjectInstalls.inspectStorage")(function* (
    ref: InstalledProjectOpen,
  ) {
    const current = yield* authorize(ref);
    if (workspace) {
      const target = yield* project(ref.projectId).pipe(Effect.mapError(mapError));
      if (target) yield* workspace.sweep(target.workspaceRoot);
    }
    const policy = options.allowlist.find(
      (entry) => entry.project?.ownerSource === current.ownerSource,
    );
    if (!policy?.project || !database)
      return yield* error("data_unavailable", "Project storage is unavailable.");
    const storage = yield* database
      .inspectAppStorage(ref.projectId, {
        ownerSource: current.ownerSource,
        packageId: policy.packageId,
        tables: policy.project.tables,
      })
      .pipe(
        Effect.mapError(() => error("data_unavailable", "Could not read the project database.")),
      );
    if (storage === "conflict")
      return yield* error("schema_incompatible", "Existing project tables do not match this App.");
    // Inspection may have waited for the project lock. Recheck the activation and root.
    const { manifest } = yield* authorize(ref);
    return {
      manifest,
      storage,
      canWrite: !!(yield* CurrentAppClient)?.canManage && current.write.length > 0,
    };
  });

  const recordScope = Effect.fn("ProjectInstalls.recordScope")(function* (
    ref: InstalledProjectOpen,
    writing = false,
  ) {
    const client = yield* CurrentAppClient;
    if (
      !client?.canRead ||
      (yield* currentAppSurface) !== "desktop" ||
      (writing && !client.canManage)
    )
      return yield* unavailable();
    const { ownerSource, read, write } = yield* authorize(ref);
    if (writing && !write.length) return yield* unavailable();
    const policy = options.allowlist.find((entry) => entry.project?.ownerSource === ownerSource);
    if (!policy?.project || !database)
      return yield* error("data_unavailable", "Project storage is unavailable.");
    const schema = {
      packageId: policy.packageId,
      ownerSource,
      tables: policy.project.tables,
      recordPaths: policy.project.recordPaths,
    };
    return { db: database, schema, read, write };
  });
  const recordError = (cause: ProjectDbError) =>
    cause.code === "conflict"
      ? error("conflict", "The record changed. Reload before saving.")
      : error("data_unavailable", "Could not access the requested App record.");
  const records = Effect.fn("ProjectInstalls.records")(function* ({
    ref,
    request,
  }: ProjectRecordsInput) {
    const writing = request.operation === "put" || request.operation === "delete";
    const { schema } = yield* recordScope(ref, writing);
    return yield* lock.withLock(
      schema.packageId,
      Effect.gen(function* () {
        const { db, ...scope } = yield* recordScope(ref, writing);
        const check = recordScope(ref, writing).pipe(
          Effect.asVoid,
          Effect.mapError(
            (cause) => new ProjectDbError({ code: "reserved_table", message: cause.message }),
          ),
        );
        const result = yield* db
          .appRecords(ref.projectId, { ...scope, request }, check)
          .pipe(Effect.mapError(recordError));
        yield* recordScope(ref, writing);
        return result;
      }),
    );
  });
  const recordsSubscribe = ({ ref, tables }: ProjectRecordsSubscribe) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const { db, schema } = yield* recordScope(ref);
        if (tables.some((name) => !schema.tables.some((t) => t.name === name)))
          return yield* unavailable();
        const names = new Map<string, string>();
        for (const t of schema.tables) {
          if (tables.length && !tables.includes(t.name)) continue;
          const suffix = t.name.startsWith(schema.packageId + "_")
            ? t.name.slice(schema.packageId.length + 1)
            : t.name;
          names.set("app_" + schema.packageId + "__" + suffix, t.name);
        }
        const revoked = options.events.pipe(
          Stream.filter((event) => event.installationId === ref.installationId),
          Stream.filterEffect(() => recordScope(ref).pipe(Effect.isFailure)),
          Stream.runHead,
        );
        return db.subscribe({ projectId: ref.projectId, tables: [...names.keys()] }).pipe(
          Stream.provideService(ProjectReadMode, "inspect"),
          Stream.mapError(recordError),
          Stream.mapEffect((event) =>
            recordScope(ref).pipe(
              Effect.as({
                ...event,
                tables: event.tables.flatMap((name) => names.get(name) ?? []),
              }),
            ),
          ),
          Stream.filter((event) => event.tables.length > 0),
          Stream.interruptWhen(revoked),
        );
      }),
    );
  const workspaceAuthority = Effect.fn("ProjectInstalls.workspaceAuthority")(function* (
    ref: Extract<ProjectFileRef, { kind: "installedProject" }>,
  ) {
    const current = () =>
      all().pipe(
        Effect.map((rows) => rows.find((r) => r.installation_id === ref.installationId)),
        Effect.mapError(() => denied),
      );
    const key = (yield* current())?.package_id;
    if (!key) return yield* Effect.fail(stale);
    const load = Effect.gen(function* () {
      if ((yield* currentAppSurface) !== "desktop") return yield* Effect.fail(denied);
      const row = yield* current();
      const policy = row && source(row)?.project;
      if (!row || row.package_id !== key || !policy || row.schema_version !== 1)
        return yield* Effect.fail(stale);
      const b = (yield* bindings(row.installation_id).pipe(Effect.mapError(() => denied))).find(
        (item) => item.project_id === ref.projectId && item.binding_id === ref.bindingId,
      );
      const target = yield* project(ref.projectId).pipe(Effect.mapError(() => denied));
      if (!b || !target || target.root !== b.root_identity) return yield* Effect.fail(stale);
      const root = yield* disk(() => resolveRoot(target.workspaceRoot));
      const [real, dev, ino] = paths(target.root);
      if (root.path !== real || root.identity !== dev + ":" + ino) return yield* Effect.fail(stale);
      const manifest = decodeManifest(row.manifest_json);
      if (!manifest.projectFiles || !manifest.supportedClients?.includes("desktop"))
        return yield* Effect.fail(denied);
      const limits = policy.writeLimits ?? [];
      return {
        root,
        files: manifest.projectFiles,
        limits,
        prior: decisions(b)!,
        version: {
          snapshotId: row.snapshot_id,
          activationId: b.activation_id,
          grantRevision: b.grant_revision,
        },
        save: Effect.fn("ProjectInstalls.saveWorkspaceDecision")(function* (
          next: ProjectDecisions,
        ) {
          const saved =
            yield* sql`UPDATE bottega_project_bindings SET grant_revision=grant_revision+1,
            read_json=${encodePaths(next.reads)},write_json=${encodePaths(next.writes)},denied_reads=${encodePaths(next.deniedReads)},
            denied_writes=${encodePaths(next.deniedWrites)},view_only=${next.viewOnly ? 1 : 0},policy_json=${encodePolicy(next.policy ?? limits)},decided_at=CURRENT_TIMESTAMP
            WHERE binding_id=${ref.bindingId} AND activation_id=${b.activation_id} AND grant_revision=${b.grant_revision} RETURNING binding_id`.pipe(
              Effect.mapError(() => denied),
            );
          if (saved.length !== 1) return yield* Effect.fail(changedGrant);
          expireTickets(ref.installationId, ref.projectId);
          options.emit({ kind: "updated", installationId: ref.installationId, packageId: key });
        }),
      };
    });
    return {
      load,
      locked: <A>(run: Effect.Effect<A, WorkspaceFailure>) => lock.withLock(key, run),
    } satisfies WorkspaceAuthority;
  });
  return { workspaceAuthority, change, list, authorize, inspectStorage, records, recordsSubscribe };
});
