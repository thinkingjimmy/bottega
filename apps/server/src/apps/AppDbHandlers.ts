/**
 * [INPUT]: An authenticated connection, published document and project database.
 * [OUTPUT]: Document-scoped App RPCs and a separate native Base adapter.
 * [POS]: WS dispatch. The caller identity never comes from a change source or SQL string.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  ProjectDbError,
  type AppDbDocument,
  type ProjectDbSubscribeInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { AuthFilesystemWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import {
  nonCreatingProjectReads,
  ProjectDbCaller,
  type ProjectDb,
} from "../projectDb/ProjectDb.ts";
import { nameKey } from "../projectDb/worker/SqlPolicy.ts";
import { CurrentAppClient, type AppClient } from "./AppClients.ts";
import type { AppRegistry } from "./AppRegistry.ts";

type Database = ProjectDb["Service"];
export const projectDbForSession = (db: ProjectDb["Service"], session: AuthenticatedSession) =>
  session.scopes.includes(AuthOrchestrationOperateScope) &&
  session.scopes.includes(AuthFilesystemWriteScope)
    ? db
    : nonCreatingProjectReads(db);

export function nativeBase(db: Database): Database {
  const asHost = Effect.provideService(ProjectDbCaller, "host");
  return {
    ...db,
    query: (input) => db.query(input).pipe(asHost),
    exec: (input) => db.exec(input).pipe(asHost),
    transaction: (input) => db.transaction(input).pipe(asHost),
    updateRow: (input) => db.updateRow(input).pipe(asHost),
    migrate: (input) => db.migrate(input).pipe(asHost),
    tables: (input) => db.tables(input).pipe(asHost),
    setTableVisibility: (input) => db.setTableVisibility(input).pipe(asHost),
    getMetadata: (input) => db.getMetadata(input).pipe(asHost),
    previewRetentionPolicy: (input) => db.previewRetentionPolicy(input).pipe(asHost),
    applyRetentionPolicy: (input) => db.applyRetentionPolicy(input).pipe(asHost),
    updateAttachments: (input) => db.updateAttachments(input).pipe(asHost),
    verifyAttachmentTarget: (input) => db.verifyAttachmentTarget(input).pipe(asHost),
    createTable: (input) => db.createTable(input).pipe(asHost),
    createBlankTable: (input) => db.createBlankTable(input).pipe(asHost),
    renameTable: (input) => db.renameTable(input).pipe(asHost),
    trashTable: (input) => db.trashTable(input).pipe(asHost),
    restoreTable: (input) => db.restoreTable(input).pipe(asHost),

    subscribe: (input) => db.subscribe(input).pipe(Stream.provideService(ProjectDbCaller, "host")),
  };
}
const visible = (table: string) => !/^app_[a-z][a-z0-9-]*__/iu.test(table);
const denied = () =>
  new ProjectDbError({
    code: "reserved_table",
    message: "This App document is no longer authorized. Reopen the App.",
  });
type Scoped<T> = { readonly document: AppDbDocument; readonly request: T };
export function makeAppDbHandlers(apps: AppRegistry["Service"], db: Database, client: AppClient) {
  const verify = Effect.fn("AppDb.verify")(
    function* (doc: AppDbDocument, projectId: string) {
      if (!client.canRead || doc.projectId !== projectId) return yield* denied();
      const grant = yield* apps.resolveAssetGrant(
        doc.mount,
        true,
        Effect.succeed(client.sessionId),
      );
      if (
        !grant ||
        grant.projectId !== projectId ||
        grant.appId !== doc.appId ||
        grant.snapshotId !== doc.snapshotId ||
        (grant.restriction && grant.restriction.connection !== client.connection)
      )
        return yield* denied();
      const { app } = yield* apps.requirePublished(doc);
      if (
        app.snapshotId !== doc.snapshotId ||
        !!(app.manifest.supportedClients || app.manifest.projectFiles) !== !!grant.restriction
      )
        return yield* denied();
    },
    Effect.provideService(CurrentAppClient, client),
    Effect.mapError(denied),
  );
  function scoped<T extends { readonly projectId: string }, A>(
    run: (input: T) => Effect.Effect<A, ProjectDbError>,
  ) {
    return ({ document, request }: Scoped<T>) =>
      verify(document, request.projectId).pipe(
        Effect.andThen(run(request).pipe(Effect.provideService(ProjectDbCaller, "app"))),
        Effect.tap(() => verify(document, request.projectId)),
      );
  }
  return {
    [WS_METHODS.appDbQuery]: scoped(db.query),
    [WS_METHODS.appDbExec]: scoped(db.exec),
    [WS_METHODS.appDbTransaction]: scoped(db.transaction),
    [WS_METHODS.appDbUpdateRow]: scoped(db.updateRow),
    [WS_METHODS.appDbMigrate]: scoped(db.migrate),
    [WS_METHODS.appDbTables]: scoped(db.tables),
    [WS_METHODS.appDbSetTableVisibility]: scoped(db.setTableVisibility),
    [WS_METHODS.appDbPreviewRetentionPolicy]: scoped(db.previewRetentionPolicy),
    [WS_METHODS.appDbApplyRetentionPolicy]: scoped(db.applyRetentionPolicy),

    [WS_METHODS.appDbGetMetadata]: scoped((input: Parameters<Database["getMetadata"]>[0]) =>
      db.getMetadata(input).pipe(
        Effect.map((meta) => {
          const p = meta.retentionPolicy;
          const allowed =
            p &&
            [p.table, p.eventsTable, p.cutoffSync?.stateTable, p.cutoffSync?.deletedTable].every(
              (t) => !t || visible(t),
            );
          return {
            ...meta,
            hiddenTables: meta.hiddenTables.filter(visible),
            retentionPolicy: allowed ? p : null,
          };
        }),
      ),
    ),
    [WS_METHODS.appDbSubscribe]: ({ document, request }: Scoped<ProjectDbSubscribeInput>) => {
      const check = verify(document, request.projectId);
      const watched = new Set(request.tables.map(nameKey));
      const revoked = apps.subscribe().pipe(
        Stream.filterEffect(() => Effect.isFailure(check)),
        Stream.runHead,
      );
      return Stream.unwrap(
        check.pipe(
          Effect.as(
            db.subscribe({ ...request, tables: request.tables.filter(visible) }).pipe(
              Stream.provideService(ProjectDbCaller, "app"),
              Stream.mapEffect((event) =>
                check.pipe(
                  Effect.as({
                    ...event,
                    tables: event.tables.filter(
                      (t) => visible(t) && (!watched.size || watched.has(nameKey(t))),
                    ),
                  }),
                ),
              ),
              Stream.filter((event) => event.tables.length > 0),
              Stream.interruptWhen(revoked),
            ),
          ),
        ),
      );
    },
  };
}
