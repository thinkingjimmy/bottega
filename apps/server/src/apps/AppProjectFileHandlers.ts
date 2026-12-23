/**
 * [INPUT]: ProjectStoreV2, WorkspaceEntries, and validated App project file RPC inputs.
 * [OUTPUT]: WS RPC handlers for `apps.resolveProjectFile` and `apps.searchProjectFiles`.
 * [POS]: Keeps project-scoped App/Base file resolution and search logic out of inherited ws.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  parseProjectFilePath,
  splitProjectFilePath,
  type AppResolveProjectFileInput,
  type AppResolveProjectFileResult,
  type AppSearchProjectFileEntry,
  type AppSearchProjectFilesInput,
  type AppSearchProjectFilesResult,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import type * as WorkspaceEntries from "../workspace/WorkspaceEntries.ts";
import { appError } from "./AppPaths.ts";
import { resolveProjectFile } from "./AppProjectFiles.ts";

const DEFAULT_SEARCH_LIMIT = 25;

export function makeAppProjectFileHandlers(deps: {
  readonly projectStore: ProjectStore.ProjectStoreV2["Service"];
  readonly workspaceEntries: WorkspaceEntries.WorkspaceEntries["Service"];
}) {
  const resolveProjectFileHandler = Effect.fn("AppProjectFileHandlers.resolveProjectFile")(
    function* (input: AppResolveProjectFileInput) {
      const project = yield* deps.projectStore
        .get(input.projectId)
        .pipe(
          Effect.mapError(() => appError("The project could not be loaded.", "host_unavailable")),
        );
      if (Option.isNone(project) || !project.value.workspaceRoot) {
        return { status: "unavailable" } satisfies AppResolveProjectFileResult;
      }

      return yield* Effect.tryPromise({
        try: () =>
          resolveProjectFile({
            workspaceRoot: project.value.workspaceRoot,
            path: input.path,
          }),
        catch: () => appError("The project file could not be verified.", "host_unavailable"),
      });
    },
  );

  const searchProjectFilesHandler = Effect.fn("AppProjectFileHandlers.searchProjectFiles")(
    function* (input: AppSearchProjectFilesInput) {
      const project = yield* deps.projectStore
        .get(input.projectId)
        .pipe(
          Effect.mapError(() => appError("The project could not be loaded.", "host_unavailable")),
        );
      if (Option.isNone(project) || !project.value.workspaceRoot) {
        return { entries: [], truncated: false } satisfies AppSearchProjectFilesResult;
      }

      const requestedLimit = input.limit ?? DEFAULT_SEARCH_LIMIT;
      const searchResult = yield* deps.workspaceEntries
        .search({
          cwd: project.value.workspaceRoot,
          query: input.query,
          limit: requestedLimit,
          kind: "file",
        })
        .pipe(
          Effect.orElseSucceed(() => ({
            entries: [] as ReadonlyArray<{
              readonly path: string;
              readonly kind: "file" | "directory";
            }>,
            truncated: false,
          })),
        );

      const entries: AppSearchProjectFileEntry[] = [];
      for (const entry of searchResult.entries) {
        if (entry.kind !== "file") continue;
        const parsed = parseProjectFilePath(entry.path);
        if (!parsed.ok) continue;
        const { directory } = splitProjectFilePath(parsed.path);
        entries.push({
          path: parsed.path,
          ...(directory ? { parentPath: directory } : {}),
        });
      }

      return { entries, truncated: searchResult.truncated } satisfies AppSearchProjectFilesResult;
    },
  );

  return {
    [WS_METHODS.appsResolveProjectFile]: resolveProjectFileHandler,
    [WS_METHODS.appsSearchProjectFiles]: searchProjectFilesHandler,
  };
}
