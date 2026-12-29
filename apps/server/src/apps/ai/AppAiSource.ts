/**
 * [INPUT]: A host App document and the current registry, installation and file consent state.
 * [OUTPUT]: A verified source for a single use, or a typed stop before sending user input.
 * [POS]: Resolves the source afresh for each stage of structured generation.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  appSourceKey,
  type AppAiTarget,
  type AppAiStop,
  type AppManifest,
  type AppSource,
  type ProjectFileVersion,
} from "@t3tools/contracts/bottega";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import type { InstalledAppService } from "../../bottega/installedApps/InstalledAppService.ts";
import type { AppRegistry } from "../AppRegistry.ts";
import { CurrentAppClient } from "../AppClients.ts";
import { describe, sameVersion } from "../WorkspacePermissions.ts";

export type VerifiedSource = AppSource & {
  readonly projectId: ProjectId;
  readonly manifest: AppManifest;
  readonly version: ProjectFileVersion;
  readonly root: string;
};
export const keyFor = appSourceKey;
const denied: AppAiStop = { status: "permission_denied" };
const stale: AppAiStop = { status: "stale_snapshot" };

export function appAiSource(
  apps: AppRegistry["Service"],
  installed: InstalledAppService["Service"],
) {
  return Effect.fn("AppAi.source")(function* (
    target: AppAiTarget,
  ): Effect.fn.Return<VerifiedSource, AppAiStop> {
    const ref = "ref" in target ? target.ref : { kind: "project" as const, ...target };
    const client = yield* CurrentAppClient;
    const projectId = ref.projectId;
    if (ref.kind === "project") {
      const { app, project } = yield* apps.requirePublished(ref).pipe(Effect.mapError(() => stale));
      const { version: activation, state } = yield* apps
        .publication(ref, project, app)
        .pipe(Effect.mapError(() => stale));
      const version = state?.version ?? {
        snapshotId: app.snapshotId,
        activationId: activation.activationId,
        grantRevision: null,
      };
      if ("version" in target) {
        const failure = sameVersion(target.version, version);
        if (failure) return yield* Effect.fail(failure as AppAiStop);
      }
      if (
        project.archivedAt ||
        project.deletedAt ||
        (app.manifest.projectFiles &&
          (!client?.canRead || !state || describe(state, client.canManage).prompt !== "none"))
      )
        return yield* Effect.fail(denied);
      return {
        projectId,
        appId: ref.appId,
        version,
        manifest: app.manifest,
        root: project.workspaceRoot,
      };
    }
    if (!client?.canRead || !("version" in target)) return yield* Effect.fail(denied);
    const authority = yield* installed.workspaceAuthority(ref).pipe(Effect.mapError(() => stale));
    const state = yield* authority.load.pipe(Effect.mapError(() => stale));
    const failure = sameVersion(target.version, state.version);
    if (failure) return yield* Effect.fail(failure as AppAiStop);
    const { manifest, ownerSource } = yield* installed
      .authorizeProject({ ...ref, ...state.version })
      .pipe(Effect.mapError(() => denied));
    if (manifest.agent || manifest.ai?.functions.some((fn) => fn.access !== "none"))
      return yield* Effect.fail(denied);
    return {
      projectId,
      appId: manifest.id,
      version: state.version,
      manifest,
      root: state.root.path,
      installed: { ownerSource, installationId: ref.installationId, bindingId: ref.bindingId },
    };
  });
}
