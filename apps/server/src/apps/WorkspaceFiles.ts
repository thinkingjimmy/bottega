/**
 * [INPUT]: A live authenticated App client, host-resolved authority, and a pinned workspace request.
 * [OUTPUT]: Typed grant and workspace RPC handlers with bounded, cancellable binary transfers.
 * [POS]: One instance per server, shared by installed and published project Apps.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Transfer identities, rolling digests and canonical path lock keys.
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import type {
  ProjectFileAccessResult,
  ProjectFileGrant,
  ProjectFileRef,
  WorkspaceFailure,
  WorkspaceRead,
  WorkspaceReadResult,
  WorkspaceWrite,
  WorkspaceWriteResult,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Layer from "effect/Layer";
import * as Context from "effect/Context";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import { ProjectMoveFence } from "../bottega/projectMove/ProjectMoveFence.ts";
import { CurrentAppClient, type AppClient } from "./AppClients.ts";
import { WorkspaceFileLock, workspaceFileLockLayer } from "./WorkspaceFileLock.ts";
import {
  authorizeFile,
  decide,
  denied,
  describe,
  includesPath,
  sameVersion,
  type WorkspaceAuthority,
} from "./WorkspacePermissions.ts";
import {
  disk,
  fail,
  makePager,
  readText,
  resolveRoot,
  writeText,
  type Root,
} from "./WorkspaceDisk.ts";
import {
  appendChunk,
  cleanupUpload,
  download,
  publish,
  stage,
  stagingName,
  sweepUploads,
  type Download,
  type Upload,
} from "./WorkspaceBlobs.ts";

type Transfer = {
  readonly id: string;
  readonly client: AppClient;
  readonly key: string;
  readonly source: string;
  readonly ref: ProjectFileRef;
  readonly relative: string;
  readonly root: Root;
  readonly createdName: string;
  upload?: Upload;
  download?: Download;
  offset: number;
  expires: number;
  running: boolean;
  cancelled: boolean;
};
type Source = (ref: ProjectFileRef) => Effect.Effect<WorkspaceAuthority, WorkspaceFailure>;
const encodeKey = (fields: readonly unknown[]) => JSON.stringify(fields);
const sourceKey = (ref: ProjectFileRef) =>
  JSON.stringify(
    ref.kind === "project"
      ? [ref.projectId, ref.appId]
      : [ref.projectId, ref.installationId, ref.bindingId],
  );
const failure = (error: WorkspaceFailure) => Effect.succeed(error);
const expired: WorkspaceFailure = { status: "transfer_expired" };
const busy: WorkspaceFailure = { status: "busy" };
const cancelled: WorkspaceFailure = { status: "cancelled" };

export const makeWorkspaceFiles = Effect.gen(function* () {
  const platform = yield* HostProcess.Platform;
  const locks = yield* WorkspaceFileLock;
  const fence = Option.getOrUndefined(yield* Effect.serviceOption(ProjectMoveFence));
  const page = makePager();
  const transfers = new Map<string, Transfer>();
  const activeNames = new Set<string>();
  const inLane = locks.readLanes.withPermits(1);
  const sweep = (workspace: string) =>
    disk(async () => sweepUploads(await resolveRoot(workspace), activeNames)).pipe(Effect.ignore);
  const dispose = Effect.fn("WorkspaceFiles.dispose")(function* (t: Transfer) {
    t.cancelled = true;
    if (t.running) return;
    if (!transfers.delete(t.id)) return;
    const upload = t.upload;
    if (upload)
      yield* disk(() => cleanupUpload(t.root, upload)).pipe(
        Effect.catch(() =>
          Effect.logWarning("Could not remove a workspace upload. Cleanup will retry on reopen."),
        ),
      );
    activeNames.delete(t.createdName);
  }, Effect.uninterruptible);
  const clear = (test: (t: Transfer) => boolean) =>
    Effect.forEach([...transfers.values()].filter(test), dispose, { discard: true });
  yield* Effect.addFinalizer(() => clear(() => true));
  yield* Clock.currentTimeMillis.pipe(
    Effect.flatMap((now) => clear((t) => t.expires <= now)),
    Effect.repeat(Schedule.spaced("5 seconds")),
    Effect.forkScoped,
  );

  const handlers = (client: AppClient, resolve: Source) => {
    const connected = Effect.gen(function* () {
      if (!client.canRead || !(yield* client.surface)) return yield* Effect.fail(denied);
    });
    const withClient = Effect.provideService(CurrentAppClient, client);
    const guarded = <A>(ref: ProjectFileRef, effect: Effect.Effect<A, WorkspaceFailure>) =>
      fence
        ? fence
            .trackWrite(ref.projectId, effect)
            .pipe(Effect.mapError((e) => ("status" in e ? e : denied)))
        : effect;

    const access = Effect.fn("WorkspaceFiles.access")(
      function* (ref: ProjectFileRef, change?: ProjectFileGrant) {
        yield* connected;
        if (change && !client.canManage) return yield* Effect.fail(denied);
        const source = yield* resolve(ref);
        const operation = source.locked(
          Effect.gen(function* () {
            const state = yield* source.load;
            if (change) {
              const mismatch = sameVersion(change.version, state.version);
              if (mismatch) return yield* Effect.fail(mismatch);
              const next = decide(state, change.decision);
              if (!next) return yield* Effect.fail(denied);
              yield* connected;
              yield* state.save(next);
              yield* clear((t) => t.source === sourceKey(ref));
            }
            const updated = change ? yield* source.load : state;
            return { status: "ok" as const, access: describe(updated, client.canManage) };
          }),
        );
        const result = yield* change ? guarded(ref, operation) : operation;
        return result;
      },
      withClient,
      Effect.catch(failure),
    );

    const perform = Effect.fn("WorkspaceFiles.perform")(
      function* (input: WorkspaceRead | WorkspaceWrite) {
        const { ref, version, request } = input;
        const sourceId = sourceKey(ref);
        const key = encodeKey([
          client.connection,
          sourceId,
          version.snapshotId,
          version.activationId,
          version.grantRevision,
        ]);
        const previous = "transferId" in request ? transfers.get(request.transferId) : undefined;
        if ("transferId" in request) {
          if (!previous || previous.key !== key) return yield* Effect.fail(expired);
          if (request.operation === "cancel") {
            yield* dispose(previous);
            return cancelled;
          }
          if (previous.running) return yield* Effect.fail(busy);
          if (previous.expires <= (yield* Clock.currentTimeMillis)) {
            yield* dispose(previous);
            return yield* Effect.fail(expired);
          }
          if (
            previous.offset !== request.offset ||
            (request.operation === "readChunk") !== Boolean(previous.download)
          )
            return yield* Effect.fail({ status: "conflict" } as const);
          previous.running = true;
        }
        let current = previous;
        let retain = false;
        const execute = Effect.gen(function* () {
          yield* connected;
          const source = yield* resolve(ref);
          const relative = "path" in request ? request.path : previous!.relative;
          const operation =
            "path" in request
              ? request.operation
              : previous?.download
                ? ("readBlob" as const)
                : ("createBlob" as const);
          const size =
            request.operation === "createBlob"
              ? request.size
              : request.operation === "writeText"
                ? Buffer.byteLength(request.text)
                : (previous?.upload?.size ?? 0);
          const validate = Effect.gen(function* () {
            yield* connected;
            if (current?.cancelled) return yield* Effect.fail(cancelled);
            const state = yield* source.load;
            const mismatch = sameVersion(version, state.version);
            if (mismatch) return yield* Effect.fail(mismatch);
            const access = describe(state, client.canManage);
            const refusal = authorizeFile(access, relative, operation, size);
            if (refusal) return yield* Effect.fail(refusal);
            return { root: state.root, access };
          });
          const { root, access } = yield* source.locked(validate);
          // No network wait holds a lane, an App lock or a move fence.
          const commit = <A>(save: (check: () => Promise<void>) => Promise<A>) =>
            guarded(
              ref,
              source.locked(
                locks.writeLocks.withLock(
                  NodePath.join(root.path, relative),
                  Effect.gen(function* () {
                    yield* validate;
                    const runCheck = Effect.runPromiseWith(yield* Effect.context<never>());
                    const check = async () => {
                      const result = await runCheck(
                        validate.pipe(
                          withClient,
                          Effect.match({ onFailure: (e) => e, onSuccess: () => undefined }),
                        ),
                      );
                      if (result) fail(result.status);
                    };
                    return yield* inLane(disk(() => save(check)));
                  }).pipe(Effect.uninterruptible),
                ),
              ),
            );
          if (request.operation === "list") {
            const result = yield* inLane(
              disk(() =>
                page(root, key, relative, request.limit ?? 100, request.cursor, (name) =>
                  includesPath(access.read, name),
                ),
              ),
            );
            yield* source.locked(validate);
            return result;
          }
          if (request.operation === "readText") {
            const result = yield* inLane(disk(() => readText(root, relative)));
            yield* source.locked(validate);
            return result;
          }
          if (request.operation === "writeText")
            return yield* commit((check) =>
              writeText(root, relative, request.text, request.expectedRevision, check, platform),
            );
          if (!current) {
            const now = yield* Clock.currentTimeMillis;
            yield* clear((t) => !t.running && t.expires <= now);
            if (
              transfers.size >= 8 ||
              [...transfers.values()].filter((t) => t.client.sessionId === client.sessionId)
                .length >= 2
            )
              return yield* Effect.fail(busy);
            current = {
              id: NodeCrypto.randomUUID(),
              client,
              source: sourceId,
              ref,
              key,
              relative,
              root,
              createdName: stagingName(),
              offset: 0,
              expires: now + 60000,
              running: true,
              cancelled: false,
            };
            transfers.set(current.id, current);
            activeNames.add(current.createdName);
          }
          const transfer = current;
          const transferId = transfer.id;
          if (request.operation === "finishBlob") {
            const upload = transfer.upload!;
            if (transfer.offset !== upload.size)
              return yield* Effect.fail({ status: "conflict" } as const);
            return yield* commit((check) => publish(root, relative, upload, check, platform));
          }
          if (request.operation === "readBlob" || request.operation === "readChunk") {
            const sourceFile = (transfer.download ??= { hash: NodeCrypto.createHash("sha256") });
            const chunk = yield* inLane(
              disk(() => download(root, relative, sourceFile, transfer.offset)),
            ).pipe(
              Effect.mapError((e) =>
                transfer.offset > 0 && e.status === "not_found"
                  ? { status: "conflict" as const }
                  : e,
              ),
            );
            yield* source.locked(validate);
            transfer.offset = chunk.offset;
            retain = !chunk.done;
            return { status: "ok" as const, transferId, ...chunk };
          }
          if (request.operation === "createBlob") {
            yield* guarded(
              ref,
              inLane(
                disk(async () => {
                  transfer.upload = await stage(
                    root,
                    relative,
                    request.size,
                    request.mime,
                    transfer.createdName,
                  );
                }),
              ),
            );
          } else if (request.operation === "writeChunk") {
            transfer.offset = yield* guarded(
              ref,
              inLane(
                disk(() => appendChunk(root, transfer.upload!, transfer.offset, request.data)),
              ),
            );
          } else return yield* Effect.fail(cancelled);
          yield* source.locked(validate);
          retain = true;
          return { status: "ok" as const, transferId, offset: transfer.offset };
        });
        return yield* execute.pipe(
          Effect.onExit((exit) =>
            Effect.gen(function* () {
              const t = current;
              if (!t) return;
              t.running = false;
              if (!retain || t.cancelled || exit._tag === "Failure") yield* dispose(t);
              else t.expires = (yield* Clock.currentTimeMillis) + 60000;
            }),
          ),
        );
      },
      withClient,
      Effect.catch(failure),
    );

    return {
      [WS_METHODS.appsGetProjectFileAccess]: (
        ref: ProjectFileRef,
      ): Effect.Effect<ProjectFileAccessResult> => access(ref),
      [WS_METHODS.appsSetProjectFileAccess]: (
        change: ProjectFileGrant,
      ): Effect.Effect<ProjectFileAccessResult> => access(change.ref, change),
      [WS_METHODS.appsWorkspaceRead]: (input: WorkspaceRead) =>
        perform(input) as Effect.Effect<WorkspaceReadResult>,
      [WS_METHODS.appsWorkspaceWrite]: (input: WorkspaceWrite) =>
        perform(input) as Effect.Effect<WorkspaceWriteResult>,
    };
  };
  return {
    handlers,
    sweep,
    disconnect: (client: AppClient) => clear((t) => t.client.connection === client.connection),
    invalidateInstall: (id: string, bindingId?: string) =>
      clear(
        (t) =>
          t.ref.kind === "installedProject" &&
          t.ref.installationId === id &&
          (!bindingId || t.ref.bindingId === bindingId),
      ),
    invalidate: (ref: ProjectFileRef) => clear((t) => t.source === sourceKey(ref)),
  };
});

export class WorkspaceFiles extends Context.Service<
  WorkspaceFiles,
  Effect.Success<typeof makeWorkspaceFiles>
>()("bottega/apps/WorkspaceFiles") {}
export const workspaceFilesLayer = Layer.effect(WorkspaceFiles, makeWorkspaceFiles).pipe(
  Layer.provide(workspaceFileLockLayer),
);
