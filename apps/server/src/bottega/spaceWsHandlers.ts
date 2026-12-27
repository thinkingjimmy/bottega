/**
 * [INPUT]: ProjectDb, AppRegistry, OpenArtifact adapter, SpaceFolderService, and the authenticated WebSocket session ID.
 * [OUTPUT]: WS RPC handler bindings for Base table CRUD, Open Artifact library, and Space folder operations.
 * [POS]: Keeps Space, Space Folders, and Open Artifact WebSocket dispatch logic out of inherited ws.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactLibraryError,
  OpenArtifactTemplateError,
  type OpenArtifactCreateInput,
  type OpenArtifactDeleteInput,
  type OpenArtifactListInput,
  type OpenArtifactOpenInput,
  type OpenArtifactProjectDesignInput,
  type OpenArtifactResolveChatInput,
  type OpenArtifactRestoreInput,
  type OpenArtifactActivateInput,
  type OpenArtifactSetToolbarInput,
  type OpenArtifactTemplateAnswerInstallRequestInput,
  type OpenArtifactTemplateSubmissionStatusInput,
  type OpenArtifactTemplateSubmitInput,
  type OpenArtifactTemplatesApplyUpdateInput,
  type OpenArtifactTemplatesCatalogInput,
  type OpenArtifactTemplatesImageInput,
  type OpenArtifactTemplatesInstallInput,
  type OpenArtifactTemplatesPreviewInstallInput,
  type OpenArtifactTemplatesPreviewUpdateInput,
  type OpenArtifactTemplatesUninstallInput,
  type OpenArtifactUpdateInput,
  type ProjectDbCreateBlankTableInput,
  type ProjectDbRenameTableInput,
  type ProjectDbRestoreTableInput,
  type ProjectDbTrashTableInput,
  type SpaceFolderCreateInput,
  type SpaceFolderDeleteInput,
  type SpaceFolderMoveItemsInput,
  type SpaceFolderResolveDefaultDesignSystemInput,
  type SpaceFolderUpdateInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type { AppRegistry } from "../apps/AppRegistry.ts";
import type { OpenArtifact } from "../openArtifact/Adapter.ts";
import type { TemplateInstallRequests } from "../openArtifact/TemplateInstallRequests.ts";
import type { OpenArtifactTemplates } from "../openArtifact/Templates.ts";
import type * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import type { ProjectDb } from "../projectDb/ProjectDb.ts";
import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import type * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import { probeWorkspaceDesignFile } from "./projectDesignFile.ts";
import type { SpaceFolderService } from "./spaceFolders/SpaceFolderService.ts";

const artifactsUnavailable = () =>
  Effect.fail(
    new OpenArtifactLibraryError({
      code: "unavailable",
      message: "Open Artifact is unavailable on this host.",
    }),
  );

const templatesUnavailable = () =>
  Effect.fail(
    new OpenArtifactTemplateError({
      code: "unavailable",
      message: "Open Artifact templates are unavailable on this host.",
    }),
  );

export function makeSpaceWsHandlers(deps: {
  readonly projectDb: ProjectDb["Service"];
  readonly apps: AppRegistry["Service"];
  readonly artifacts: OpenArtifact["Service"] | undefined;
  readonly templates?: OpenArtifactTemplates["Service"] | undefined;
  readonly templateInstallRequests?: TemplateInstallRequests["Service"] | undefined;
  readonly spaceFolders: SpaceFolderService["Service"];
  readonly projectStore?: ProjectStore.ProjectStoreV2["Service"] | undefined;
  readonly knownWorkspaces?: KnownWorkspaces.KnownWorkspaces["Service"] | undefined;
  readonly git?: GitVcsDriver.GitVcsDriver["Service"] | undefined;
  readonly currentSessionId: string;
  readonly allowPreviewHints?: boolean;
}) {
  const {
    projectDb,
    apps,
    artifacts,
    templates,
    templateInstallRequests,
    spaceFolders,
    projectStore,
    knownWorkspaces,
    git,
    currentSessionId,
  } = deps;
  return {
    [WS_METHODS.projectDbCreateBlankTable]: (input: ProjectDbCreateBlankTableInput) =>
      projectDb
        .createBlankTable(input)
        .pipe(Effect.tap(() => apps.notifyRegistryChanged(input.projectId, BOTTEGA_BASE_APP_ID))),
    [WS_METHODS.projectDbRenameTable]: (input: ProjectDbRenameTableInput) =>
      projectDb
        .renameTable(input)
        .pipe(Effect.tap(() => apps.notifyRegistryChanged(input.projectId, BOTTEGA_BASE_APP_ID))),
    [WS_METHODS.projectDbTrashTable]: (input: ProjectDbTrashTableInput) =>
      projectDb
        .trashTable(input)
        .pipe(Effect.tap(() => apps.notifyRegistryChanged(input.projectId, BOTTEGA_BASE_APP_ID))),
    [WS_METHODS.projectDbRestoreTable]: (input: ProjectDbRestoreTableInput) =>
      projectDb
        .restoreTable(input)
        .pipe(Effect.tap(() => apps.notifyRegistryChanged(input.projectId, BOTTEGA_BASE_APP_ID))),
    [WS_METHODS.openArtifactsList]: (input: OpenArtifactListInput) =>
      artifacts?.listArtifacts(input, deps.allowPreviewHints) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsProjectDesign]: (input: OpenArtifactProjectDesignInput) =>
      probeWorkspaceDesignFile(input, {
        projectStore,
        knownWorkspaces,
        listProjectWorktrees: git
          ? (cwd) =>
              git.listWorktreePaths(cwd).pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
          : undefined,
      }),
    [WS_METHODS.openArtifactsCreate]: (input: OpenArtifactCreateInput) =>
      artifacts?.createArtifact(input) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsUpdate]: (input: OpenArtifactUpdateInput) =>
      artifacts?.updateArtifact(input) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsDelete]: (input: OpenArtifactDeleteInput) =>
      artifacts?.deleteArtifact(input) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsRestore]: (input: OpenArtifactRestoreInput) =>
      artifacts?.restoreArtifact(input) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsOpen]: (input: OpenArtifactOpenInput) =>
      artifacts?.openArtifact(input, currentSessionId) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsActivate]: (input: OpenArtifactActivateInput) =>
      artifacts?.activateArtifact(input) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsSetToolbar]: (input: OpenArtifactSetToolbarInput) =>
      artifacts?.setToolbar(input, currentSessionId) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsResolveChat]: (input: OpenArtifactResolveChatInput) =>
      artifacts?.resolveChat(input, currentSessionId) ?? artifactsUnavailable(),
    [WS_METHODS.openArtifactsSubscribe]: () =>
      artifacts?.subscribeLibrary(currentSessionId) ?? Stream.empty,
    [WS_METHODS.openArtifactsTemplatesCatalog]: (input: OpenArtifactTemplatesCatalogInput) =>
      templates?.catalog(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesInstalled]: () =>
      templates?.installed() ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesImage]: (input: OpenArtifactTemplatesImageInput) =>
      templates?.image(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesPreviewInstall]: (
      input: OpenArtifactTemplatesPreviewInstallInput,
    ) => templates?.previewInstall(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesInstall]: (input: OpenArtifactTemplatesInstallInput) =>
      templates?.install(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesPreviewUpdate]: (
      input: OpenArtifactTemplatesPreviewUpdateInput,
    ) => templates?.previewUpdate(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesApplyUpdate]: (
      input: OpenArtifactTemplatesApplyUpdateInput,
    ) => templates?.applyUpdate(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesUninstall]: (input: OpenArtifactTemplatesUninstallInput) =>
      templates?.uninstall(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesSubmit]: (input: OpenArtifactTemplateSubmitInput) =>
      templates?.submit(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesSubmissionStatus]: (
      input: OpenArtifactTemplateSubmissionStatusInput,
    ) => templates?.submissionStatus(input) ?? templatesUnavailable(),
    [WS_METHODS.openArtifactsTemplatesAnswerInstallRequest]: (
      input: OpenArtifactTemplateAnswerInstallRequestInput,
    ) => templateInstallRequests?.answer(input) ?? templatesUnavailable(),
    [WS_METHODS.spaceFoldersList]: () => spaceFolders.list(),
    [WS_METHODS.spaceFoldersCreate]: (input: SpaceFolderCreateInput) =>
      spaceFolders.createFolder(input),
    [WS_METHODS.spaceFoldersUpdate]: (input: SpaceFolderUpdateInput) =>
      spaceFolders.updateFolder(input),
    [WS_METHODS.spaceFoldersDelete]: (input: SpaceFolderDeleteInput) =>
      spaceFolders.deleteFolder(input),
    [WS_METHODS.spaceFoldersMoveItems]: (input: SpaceFolderMoveItemsInput) =>
      spaceFolders.moveItems(input),
    [WS_METHODS.spaceFoldersResolveDefaultDesignSystem]: (
      input: SpaceFolderResolveDefaultDesignSystemInput,
    ) => spaceFolders.resolveDefaultDesignSystem(input),
    [WS_METHODS.spaceFoldersSubscribe]: () => spaceFolders.subscribe(),
  } as const;
}
