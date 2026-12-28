/**
 * [INPUT]: Current publication pointer, real project root and host SQLite.
 * [OUTPUT]: Restart-safe activation IDs and independently revisioned published App write decisions.
 * [POS]: Used inside AppRegistry's per-App lock, including before and after pointer switches.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Publication pointer identity survives restarts and changes on atomic rename.
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import type { AppRef } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type { ProjectDecisions } from "../bottega/installedApps/ProjectAccess.ts";
import { disk, resolveRoot, stamp, stat } from "./WorkspaceDisk.ts";
import {
  changedGrant,
  denied,
  publishedLimits,
  stale,
  type WorkspaceState,
} from "./WorkspacePermissions.ts";
import type { readCurrent } from "./AppVersions.ts";

type Published = NonNullable<Awaited<ReturnType<typeof readCurrent>>>;
type Row = {
  activation_id: string;
  snapshot_id: string;
  root_identity: string;
  pointer: string;
  state: string;
  grant_revision: number | null;
  write_json: string | null;
  denied_writes: string | null;
  view_only: number | null;
};
const rootIdentity = (root: { path: string; identity: string }) =>
  JSON.stringify([root.path, root.identity]);
const codec = Schema.fromJsonString(Schema.Array(Schema.String));
const decode = Schema.decodeUnknownSync(codec);
const encode = Schema.encodeSync(codec);
export function publishedWorkspace(sql: SqlClient.SqlClient, notify: (ref: AppRef) => void) {
  const forget = (ref: AppRef) =>
    sql`DELETE FROM bottega_app_file_activations WHERE project_id=${ref.projectId} AND app_id=${ref.appId}`;
  const switching = Effect.fn("PublishedWorkspace.switching")(function* (
    ref: AppRef,
    workspace: string,
  ) {
    const root = yield* disk(() => resolveRoot(workspace));
    const identity = rootIdentity(root);
    yield* sql`INSERT INTO bottega_app_file_activations VALUES(${ref.projectId},${ref.appId},${identity},'',${NodeCrypto.randomUUID()},'','switching')
      ON CONFLICT(project_id,app_id) DO UPDATE SET activation_id=excluded.activation_id,state='switching'`;
  });
  const current = Effect.fn("PublishedWorkspace.current")(
    function* (ref: AppRef, workspace: string, app: Published) {
      const { projectId, appId } = ref;
      const { root, pointer } = yield* disk(async () => {
        const root = await resolveRoot(workspace);
        const name = NodePath.join(app.directory, "..", "current");
        const s = await stat(name);
        if (!s.isFile() || s.nlink !== 1n || stamp(s) !== app.pointer) throw stale;
        return { root, pointer: app.pointer };
      });
      const rootKey = rootIdentity(root);
      const [row] =
        yield* sql<Row>`SELECT a.*,g.grant_revision,g.write_json,g.denied_writes,g.view_only
     FROM bottega_app_file_activations a LEFT JOIN bottega_app_file_grants g USING(project_id,app_id)
     WHERE a.project_id=${projectId} AND a.app_id=${appId}`;
      const valid = row?.root_identity === rootKey;
      const stable =
        valid &&
        row.state === "ready" &&
        row.pointer === pointer &&
        row.snapshot_id === app.snapshotId;
      const activationId = stable ? row.activation_id : NodeCrypto.randomUUID();
      if (!stable) {
        yield* sql.withTransaction(
          Effect.gen(function* () {
            if (!valid) yield* forget(ref);
            yield* sql`INSERT INTO bottega_app_file_activations VALUES(${projectId},${appId},${rootKey},${app.snapshotId},${activationId},${pointer},'ready')
        ON CONFLICT(project_id,app_id) DO UPDATE SET snapshot_id=excluded.snapshot_id,activation_id=excluded.activation_id,pointer=excluded.pointer,state='ready'`;
          }),
        );
      }
      const grantRevision = valid ? row.grant_revision : null;
      const version = { snapshotId: app.snapshotId, activationId, grantRevision };
      const files = app.manifest.projectFiles;
      if (!files) return { version };
      const prior: ProjectDecisions = {
        reads: files.read,
        deniedReads: [],
        writes: valid && row.write_json ? decode(row.write_json) : [],
        deniedWrites: valid && row.denied_writes ? decode(row.denied_writes) : [],
        viewOnly: valid && row.view_only === 1,
      };
      const save = Effect.fn("PublishedWorkspace.save")(function* (next: ProjectDecisions) {
        const write = encode(next.writes),
          declined = encode(next.deniedWrites),
          mode = next.viewOnly ? 1 : 0;
        const result = yield* (
          grantRevision === null
            ? sql`INSERT OR IGNORE INTO bottega_app_file_grants(project_id,app_id,grant_revision,write_json,denied_writes,view_only)
          SELECT project_id,app_id,1,${write},${declined},${mode} FROM bottega_app_file_activations
          WHERE project_id=${projectId} AND app_id=${appId} AND activation_id=${activationId} AND state='ready' RETURNING grant_revision`
            : sql`UPDATE bottega_app_file_grants SET grant_revision=grant_revision+1,write_json=${write},denied_writes=${declined},view_only=${mode},decided_at=CURRENT_TIMESTAMP
          WHERE project_id=${projectId} AND app_id=${appId} AND grant_revision=${grantRevision}
          AND EXISTS(SELECT 1 FROM bottega_app_file_activations WHERE project_id=${projectId} AND app_id=${appId} AND activation_id=${activationId} AND state='ready') RETURNING grant_revision`
        ).pipe(Effect.mapError(() => denied));
        if (!result.length) return yield* Effect.fail(changedGrant);
        notify({ projectId, appId });
      });
      return {
        version,
        state: {
          root,
          files,
          prior,
          limits: publishedLimits,
          save,
          version,
        } satisfies WorkspaceState,
      };
    },
    Effect.mapError(() => stale),
  );
  return { forget, switching, current };
}
