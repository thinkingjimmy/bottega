/**
 * [INPUT]: Design options from composer skill records, thread workspace context, ProjectStore, ServerConfig, and optional SpaceFolderService.
 * [OUTPUT]: Workspace-checked Design System authorization and sanitized BottegaDesignOptions for prompt injection.
 * [POS]: Isolates Design System lookup and workspace authorization in a Bottega module called by ComposerSkills.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Reads a single on-disk Open Artifact metadata record when live lookup is unavailable.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  OpenArtifactId,
  type BottegaDesignOptions,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as ServerConfig from "../config.ts";
import type * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { isArtifactPathAuthorized, isPersonalSpaceDraftPath } from "../openArtifact/Library.ts";
import { SpaceFolderService } from "./spaceFolders/SpaceFolderService.ts";

const DiskDesignSystemRecord = Schema.Struct({
  id: OpenArtifactId,
  type: Schema.String,
  root: Schema.String,
  folderMissing: Schema.optionalKey(Schema.Boolean),
  owner: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        harness: Schema.String,
        session: Schema.NullOr(Schema.String),
        workspace: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
});

const decodeDiskDesignSystemRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(DiskDesignSystemRecord),
);

const isDesignSystemAuthorizedForThreadWorkspace = Effect.fn(
  "Bottega.isDesignSystemAuthorizedForThreadWorkspace",
)(function* (
  designSystemId: typeof OpenArtifactId.Type,
  thread: Pick<OrchestrationV2AppThread, "projectId" | "worktreePath"> | undefined,
  projectStore: ProjectStore.ProjectStoreV2["Service"] | undefined,
  config: Pick<ServerConfig.ServerConfig["Service"], "baseDir"> | undefined,
) {
  if (!thread || !projectStore) return false;
  const project = Option.getOrUndefined(
    yield* projectStore.get(thread.projectId).pipe(Effect.orElseSucceed(() => Option.none())),
  );
  const threadWorkspace = thread.worktreePath ?? project?.workspaceRoot;
  if (!threadWorkspace) return false;
  const allProjectRoots = (yield* projectStore.list().pipe(Effect.orElseSucceed(() => []))).map(
    (row) => row.workspaceRoot,
  );

  const spaceFolders = Option.getOrUndefined(yield* Effect.serviceOption(SpaceFolderService));
  if (spaceFolders !== undefined) {
    const inspected = yield* spaceFolders.inspectArtifact(designSystemId).pipe(
      Effect.map((info) => ({ status: "ok" as const, info })),
      Effect.catchIf(
        (error) => error.code === "unavailable",
        () => Effect.succeed({ status: "unavailable" as const }),
      ),
      Effect.orElseSucceed(() => ({ status: "unavailable" as const })),
    );
    if (inspected.status === "ok") {
      const { info } = inspected;
      if (info === null || info.type !== "design-system") return false;
      if (info.isPersonalSpaceDraft) return true;
      return yield* Effect.promise(() =>
        isArtifactPathAuthorized({
          artifactRoot: info.root,
          artifactOwnerWorkspace: info.ownerWorkspace,
          threadWorkspace,
          allProjectRoots,
        }),
      );
    }
  }

  // Fallback when SpaceFolderService has no live lookup: verify the on-disk Open Artifact record.
  if (!config) return false;
  const recordPath = NodePath.join(
    config.baseDir,
    "open-artifact",
    "artifacts",
    `${designSystemId}.json`,
  );
  const raw = yield* Effect.tryPromise({
    try: () => NodeFSP.readFile(recordPath, "utf8"),
    catch: () => null,
  }).pipe(Effect.orElseSucceed(() => null));
  if (raw === null) return false;
  const parsed = decodeDiskDesignSystemRecord(raw);
  if (Option.isNone(parsed)) return false;
  const record = parsed.value;
  if (
    record.id !== designSystemId ||
    record.type !== "design-system" ||
    record.folderMissing === true ||
    (record.owner && record.owner.harness !== "bottega")
  ) {
    return false;
  }
  const workspaceAllowed = yield* Effect.promise(() =>
    isArtifactPathAuthorized({
      artifactRoot: record.root,
      artifactOwnerWorkspace: record.owner?.workspace,
      threadWorkspace,
      allProjectRoots,
    }),
  );
  if (workspaceAllowed) return true;
  if (record.owner == null) {
    return yield* Effect.promise(() =>
      isPersonalSpaceDraftPath({
        artifactRoot: record.root,
        spaceArtifactsDir: NodePath.join(config.baseDir, "space-artifacts"),
      }),
    );
  }
  return false;
});

export const sanitizeDesignOptionsForThreadWorkspace = Effect.fn(
  "Bottega.sanitizeDesignOptionsForThreadWorkspace",
)(function* (
  designOptions: BottegaDesignOptions | undefined,
  thread: Pick<OrchestrationV2AppThread, "projectId" | "worktreePath"> | undefined,
  projectStore: ProjectStore.ProjectStoreV2["Service"] | undefined,
  config: Pick<ServerConfig.ServerConfig["Service"], "baseDir"> | undefined,
): Effect.fn.Return<BottegaDesignOptions | undefined> {
  if (designOptions?.designSystemId === undefined) return designOptions;
  const authorized = yield* isDesignSystemAuthorizedForThreadWorkspace(
    designOptions.designSystemId,
    thread,
    projectStore,
    config,
  );
  if (authorized) return designOptions;
  const { designSystemId: _stripped, ...restOptions } = designOptions;
  return restOptions;
});
