/**
 * [INPUT]: SpacePage rendered with mocked Space catalog items, project options, and RPC handlers.
 * [OUTPUT]: Checks the New menu, confirmation dialogs, project selection, filtering, and undo.
 * [POS]: Browser coverage for the Space (/apps/space) creation workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  AppDataId,
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  SpaceFolderId,
  formatBaseSpaceFolderItemKey,
  type SpaceFolderCatalogSnapshot,
} from "@t3tools/contracts/bottega";
import { createContext, use, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { ToastProvider } from "../../components/ui/toast";
import { consumePendingSpaceDesignOptions } from "./spaceDesignDefaults";
import { clearSpaceThumbnailCache } from "./spaceThumbnailCache.logic";
import { SpacePage } from "./SpacePage";
import type { SpaceItem } from "./spaceFeed.logic";
import type { SpaceFolderEnvironmentStatus } from "./spaceFolderRpc";
import { buildSpaceFolderIndex, type SpaceFolderIndex } from "./spaceFolders.logic";
import {
  parseSpaceRouteLocation,
  returnParamsToSpaceSearch,
  validateSpaceReturnParams,
  spaceLocationToSearch,
  type SpaceRouteSearch,
} from "./spaceReturnLocation";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  runAppCommand: vi.fn(),
  items: [] as SpaceItem[],
  sharedProjects: false,
  emptyProjects: 0,
  folderSnapshots: [] as Array<{
    environmentId: EnvironmentId;
    snapshot: SpaceFolderCatalogSnapshot;
  }>,
  httpBaseUrl: null as string | null,
}));

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mocks.navigate,
  };
});

vi.mock("../../state/primaryEnvironment", async () => {
  const actual = await vi.importActual<typeof import("../../state/primaryEnvironment")>(
    "../../state/primaryEnvironment",
  );
  const { Atom } = await import("effect/reactivity");
  return {
    ...actual,
    primaryEnvironmentIdAtom: Atom.make("env-1"),
  };
});

vi.mock("../../state/entities", async () => {
  const actual =
    await vi.importActual<typeof import("../../state/entities")>("../../state/entities");
  return {
    ...actual,
    useProjects: () => [
      {
        environmentId: "env-1",
        id: "proj-1",
        title: "Bottega",
        workspaceRoot: "/work/bottega",
        repositoryIdentity: { canonicalKey: "github.com/example/bottega", displayName: "Bottega" },
        faviconPath: null,
        projectIcon: { kind: "monogram", text: "BO", color: "indigo" },
        isScratch: false,
      },
      {
        environmentId: "env-2",
        id: "proj-2",
        title: "Studio",
        workspaceRoot: "/work/studio",
        faviconPath: null,
        projectIcon: { kind: "monogram", text: "ST", color: "emerald" },
        isScratch: false,
      },
      ...Array.from({ length: mocks.emptyProjects }, (_, index) => ({
        environmentId: "env-1",
        id: `unused-${index}`,
        title: `Archive ${index}`,
        workspaceRoot: `/work/archive-${index}`,
        projectIcon: { kind: "monogram", text: "AR", color: "indigo" },
      })),
      ...(mocks.sharedProjects
        ? [
            {
              environmentId: "env-1",
              id: "proj-4",
              title: "Bottega",
              workspaceRoot: "/dev/alternate",
              repositoryIdentity: {
                canonicalKey: "github.com/example/bottega",
                displayName: "Bottega",
              },
            },
            {
              environmentId: "env-2",
              id: "proj-3",
              title: "Bottega",
              workspaceRoot: "/dev/bottega",
              repositoryIdentity: {
                canonicalKey: "github.com/example/bottega",
                displayName: "Bottega",
              },
              projectIcon: { kind: "monogram", text: "BO", color: "indigo" },
            },
            {
              environmentId: "env-2",
              id: "scratch",
              title: "No project",
              workspaceRoot: "/dev/scratch",
              isScratch: true,
            },
          ]
        : []),
    ],
  };
});

vi.mock("../../state/environments", async () => {
  const actual = await vi.importActual<typeof import("../../state/environments")>(
    "../../state/environments",
  );
  return {
    ...actual,
    useEnvironmentHttpBaseUrl: () => mocks.httpBaseUrl,
    useEnvironments: () => ({
      environments: [
        { environmentId: "env-1", label: "Local", connection: { phase: "connected" } },
        {
          environmentId: "env-2",
          label: "Remote",
          connection: { phase: use(RemoteConnection) },
        },
      ],
    }),
  };
});

vi.mock("../../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/session")>()),
  useEnvironmentsWithScope: () => new Set(["env-1", "env-2"]),
}));

vi.mock("./useSpaceCatalog", () => ({
  useSpaceCatalog: () => ({
    items: use(CatalogItems) ?? mocks.items,
    multiEnvironment: false,
    pending: use(CatalogPending),
    failed: false,
    connected: true,
  }),
  recordBaseTableOpened: vi.fn(),
  recordAppDataOpened: vi.fn(),
}));

vi.mock("./spaceFolderRpc", async () => {
  const { Atom } = await import("effect/reactivity");
  const cmd = (id: string) => ({ id, permissionAtom: () => Atom.make(true) });
  return {
    createSpaceFolder: cmd("createSpaceFolder"),
    updateSpaceFolder: cmd("updateSpaceFolder"),
    deleteSpaceFolder: cmd("deleteSpaceFolder"),
    moveSpaceFolderItems: cmd("moveSpaceFolderItems"),
    useSpaceFolderCatalog: () => {
      const override = use(FolderIndexOverride);
      const statusOverride = use(FolderStatusOverride);
      const waitingOverride = use(FolderWaitingOverride);
      const writableOverride = use(WritableEnvironmentsOverride);
      const env1Status = statusOverride?.get(EnvironmentId.make("env-1")) ?? "ready";
      const env2Status = statusOverride?.get(EnvironmentId.make("env-2")) ?? "ready";
      const statusMap = new Map<EnvironmentId, SpaceFolderEnvironmentStatus>([
        [EnvironmentId.make("env-1"), env1Status],
        [EnvironmentId.make("env-2"), env2Status],
      ]);
      const waitingSet = new Set<EnvironmentId>(waitingOverride ?? []);
      if (env1Status === "pending") waitingSet.add(EnvironmentId.make("env-1"));
      if (env2Status === "pending") waitingSet.add(EnvironmentId.make("env-2"));
      return {
        index: override ?? buildSpaceFolderIndex(mocks.folderSnapshots),
        readableEnvironmentIds: [EnvironmentId.make("env-1"), EnvironmentId.make("env-2")],
        writableEnvironmentIds:
          writableOverride ?? new Set([EnvironmentId.make("env-1"), EnvironmentId.make("env-2")]),
        environmentStatusById: statusMap,
        waitingEnvironmentIds: waitingSet,
        pending: env1Status === "pending" || env2Status === "pending",
        failed: env1Status === "failed" && env2Status === "failed",
      };
    },
  };
});

vi.mock("../apps/appRpc", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const cmd = (id: string) => ({ id, permissionAtom: () => Atom.make(true) });
  return {
    runAppCommand: mocks.runAppCommand,
    createBlankTable: cmd("createBlankTable"),
    renameTable: cmd("renameTable"),
    trashTable: cmd("trashTable"),
    restoreTable: cmd("restoreTable"),
    appDataDelete: cmd("appDataDelete"),
    pinApp: cmd("pinApp"),
    createOpenArtifact: cmd("createOpenArtifact"),
    updateOpenArtifact: cmd("updateOpenArtifact"),
    deleteOpenArtifact: cmd("deleteOpenArtifact"),
    restoreOpenArtifact: cmd("restoreOpenArtifact"),
    openArtifactChanges: () => Atom.make(AsyncResult.initial()),
    openArtifactTemplatesCatalog: () =>
      Atom.make(
        AsyncResult.success({
          entries: [],
          cachedAt: null,
          fetchError: null,
          sourceLabel: "Official Open Artifacts templates",
          repo: "openartifactsai/open-artifacts-templates",
        }),
      ),
    openArtifactTemplatesInstalled: () => Atom.make(AsyncResult.success({ templates: [] })),
    fetchOpenArtifactTemplatesCatalog: cmd("fetchOpenArtifactTemplatesCatalog"),
    fetchOpenArtifactTemplateImage: cmd("fetchOpenArtifactTemplateImage"),
    previewOpenArtifactTemplateInstall: cmd("previewOpenArtifactTemplateInstall"),
    installOpenArtifactTemplate: cmd("installOpenArtifactTemplate"),
    previewOpenArtifactTemplateUpdate: cmd("previewOpenArtifactTemplateUpdate"),
    applyOpenArtifactTemplateUpdate: cmd("applyOpenArtifactTemplateUpdate"),
    uninstallOpenArtifactTemplate: cmd("uninstallOpenArtifactTemplate"),
    submitOpenArtifactTemplate: cmd("submitOpenArtifactTemplate"),
    getOpenArtifactTemplateSubmissionStatus: cmd("getOpenArtifactTemplateSubmissionStatus"),
    answerOpenArtifactTemplateInstallRequest: cmd("answerOpenArtifactTemplateInstallRequest"),
    projectDesign: ({ input }: { input: { projectId: string } }) =>
      Atom.make(AsyncResult.success({ hasDesignFile: input.projectId === "proj-1" })),
  };
});

const envId = EnvironmentId.make("env-1");
const projId = ProjectId.make("proj-1");

const sampleItems: SpaceItem[] = [
  {
    id: "base:env-1:proj-1:expenses",
    kind: "base",
    environmentId: envId,
    environmentLabel: "Local",
    projectId: projId,
    projectName: "Bottega",
    projectKey: "env-1:proj-1",
    app: {
      projectId: projId,
      appId: BOTTEGA_BASE_APP_ID,
      projectName: "Bottega",
      name: "Base",
      description: "",
      icon: "database",
      pinned: false,
      builtIn: true,
    },
    tableId: "tbl_expenses01",
    tableName: "expenses",
    route: "table/expenses",
    title: "expenses",
    description: "Monthly expenses",
    pinned: true,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    openedAt: "2026-12-11T09:00:00.000Z",
  },
  {
    id: "artifact:env-1:art-1",
    kind: "artifact",
    environmentId: envId,
    environmentLabel: "Local",
    artifactId: OpenArtifactId.make("art_0123456789ab"),
    type: "slides",
    title: "Q4 Launch Deck",
    projectId: projId,
    projectName: "Bottega",
    projectKey: "env-1:proj-1",
    pinned: false,
    threadId: null,
    thumbnailUrl: null,
    createdAt: "2026-12-05T10:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    openedAt: "2026-12-11T08:00:00.000Z",
  },
];

const RemoteConnection = createContext("connected");
const CatalogItems = createContext<SpaceItem[] | null>(null);
const CatalogPending = createContext(false);
const FolderIndexOverride = createContext<SpaceFolderIndex | null>(null);
const FolderStatusOverride = createContext<ReadonlyMap<
  EnvironmentId,
  SpaceFolderEnvironmentStatus
> | null>(null);
const FolderWaitingOverride = createContext<ReadonlySet<EnvironmentId> | null>(null);
const WritableEnvironmentsOverride = createContext<ReadonlySet<EnvironmentId> | null>(null);

function SpaceHarness({
  offline = false,
  items,
  catalogPending = false,
  folderIndex,
  folderStatusByEnv,
  folderWaitingEnvs,
  writableEnvironmentIds,
  initialSearch = {},
  onSearchChange,
}: {
  offline?: boolean;
  items?: SpaceItem[];
  catalogPending?: boolean;
  folderIndex?: SpaceFolderIndex;
  folderStatusByEnv?: ReadonlyMap<EnvironmentId, SpaceFolderEnvironmentStatus>;
  folderWaitingEnvs?: ReadonlySet<EnvironmentId>;
  writableEnvironmentIds?: ReadonlySet<EnvironmentId>;
  initialSearch?: SpaceRouteSearch;
  onSearchChange?: (next: SpaceRouteSearch, options?: { readonly replace?: boolean }) => void;
}) {
  const [search, setSearch] = useState<SpaceRouteSearch>(initialSearch);
  const location = parseSpaceRouteLocation(search, envId);
  return (
    <ToastProvider>
      <SidebarProvider defaultOpen>
        <RemoteConnection value={offline ? "disconnected" : "connected"}>
          <CatalogItems value={items ?? null}>
            <CatalogPending value={catalogPending}>
              <FolderIndexOverride value={folderIndex ?? null}>
                <FolderStatusOverride value={folderStatusByEnv ?? null}>
                  <FolderWaitingOverride value={folderWaitingEnvs ?? null}>
                    <WritableEnvironmentsOverride value={writableEnvironmentIds ?? null}>
                      <SpacePage
                        location={location}
                        onLocationChange={(next, options) => {
                          const nextSearch = spaceLocationToSearch(next, envId);
                          setSearch(nextSearch);
                          onSearchChange?.(nextSearch, options);
                        }}
                      />
                    </WritableEnvironmentsOverride>
                  </FolderWaitingOverride>
                </FolderStatusOverride>
              </FolderIndexOverride>
            </CatalogPending>
          </CatalogItems>
        </RemoteConnection>
      </SidebarProvider>
    </ToastProvider>
  );
}

function setup() {
  window.localStorage.removeItem("bottega.space.lastProjectKey");
  mocks.sharedProjects = false;
  mocks.emptyProjects = 0;
  mocks.items = sampleItems;
  mocks.folderSnapshots = [];
  mocks.httpBaseUrl = null;
  mocks.navigate.mockReset();
  mocks.runAppCommand.mockReset();
  mocks.runAppCommand.mockImplementation(async (_registry, command, args) => {
    if (command.id === "createBlankTable") {
      const name = args?.input?.name ?? "release_checklist";
      return { name, route: `table/${name}` };
    }
    if (command.id === "createOpenArtifact") {
      return { id: "art-new" };
    }
    if (command.id === "trashTable") {
      return { trashId: "trash-42", name: "expenses", wasPinned: true };
    }
    if (command.id === "createSpaceFolder") {
      return {
        id: SpaceFolderId.make("sfld_created001"),
        projectId: args?.input?.projectId ?? null,
        name: args?.input?.name ?? "New Folder",
        description: args?.input?.description ?? null,
        parentId: args?.input?.parentId ?? null,
        defaultDesignSystemId: args?.input?.defaultDesignSystemId ?? null,
        createdAt: "2026-12-21T10:00:00.000Z",
        updatedAt: "2026-12-21T10:00:00.000Z",
      };
    }
    if (command.id === "updateSpaceFolder") {
      return {
        id: args?.input?.id ?? SpaceFolderId.make("sfld_updated001"),
        projectId: projId,
        name: args?.input?.name ?? "Updated Folder",
        description: args?.input?.description ?? null,
        parentId: args?.input?.parentId ?? null,
        defaultDesignSystemId: args?.input?.defaultDesignSystemId ?? null,
        createdAt: "2026-12-21T10:00:00.000Z",
        updatedAt: "2026-12-21T10:00:00.000Z",
      };
    }
    if (command.id === "deleteSpaceFolder") {
      return {
        deletedId: args?.input?.id ?? SpaceFolderId.make("sfld_deleted001"),
        targetParentId: null,
        movedFolderCount: 1,
        movedItemCount: 2,
      };
    }
    if (command.id === "moveSpaceFolderItems") {
      return { folderId: args?.input?.folderId ?? null, movedCount: 1 };
    }
    return {};
  });
}

it("opens New by keyboard and cancels without saving, then creates a personal draft", async () => {
  setup();
  await page.viewport(390, 600);
  await using screen = await render(<SpaceHarness />);

  await expect.element(screen.getByRole("heading", { name: "Space", level: 1 })).toBeVisible();
  const newButton = screen.getByRole("button", { name: "New", exact: true });
  await expect.element(newButton).toBeVisible();
  await userEvent.click(newButton);
  await expect.element(page.getByRole("menuitem", { name: "New folder" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Motion" })).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Browse official templates…" }))
    .toBeVisible();
  expect(page.getByRole("menuitem").elements()).toHaveLength(11);
  await userEvent.keyboard("{Escape}");
  await expect.element(newButton).toHaveFocus();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitem", { name: "New folder" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitem", { name: "Docs" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  const name = page.getByRole("textbox", { name: "Name" });
  await expect.element(name).toHaveFocus();
  const project = page.getByRole("combobox", { name: "Project" });
  await expect.element(project).toHaveTextContent("Uncategorized · Local");
  await userEvent.keyboard("Discard me{Escape}");
  await expect.element(newButton).toHaveFocus();
  expect(mocks.runAppCommand).not.toHaveBeenCalled();

  await userEvent.click(newButton);
  await userEvent.click(page.getByRole("menuitem", { name: "Slides" }));
  await expect.element(name).toHaveValue("");
  await userEvent.click(page.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      { environmentId: envId, input: { type: "slides", title: "Untitled presentation" } },
    );
  });
});

it("creates a Base table, filters creations, and restores a deleted table via Undo", async () => {
  setup();
  await page.viewport(1280, 800);
  await using screen = await render(<SpaceHarness />);
  const newButton = screen.getByRole("button", { name: "New", exact: true });
  const project = page.getByRole("combobox", { name: "Project" });

  const creationsSection = screen.getByRole("region", { name: "Recent creations" });
  await expect.element(creationsSection.getByText("2 items")).toBeVisible();
  await expect.element(screen.getByText("expenses")).toBeVisible();
  await expect.element(screen.getByText("Q4 Launch Deck").first()).toBeVisible();

  await userEvent.click(newButton);
  await userEvent.click(page.getByRole("menuitem", { name: "Base" }));
  await expect.element(page.getByRole("heading", { name: "New Base table" })).toBeVisible();
  await expect.element(project).toHaveTextContent("Bottega · Local");
  await expect.element(page.getByRole("button", { name: "Create" })).toBeDisabled();
  await userEvent.type(page.getByLabelText("Table name"), "release_checklist");
  await userEvent.click(page.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createBlankTable" }),
      expect.objectContaining({
        input: { projectId: projId, name: "release_checklist", pinToSidebar: false },
      }),
    );
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/apps/$projectId/$appId",
        params: { projectId: projId, appId: BOTTEGA_BASE_APP_ID },
        search: expect.objectContaining({ route: "table/release_checklist", from: "space" }),
      }),
    );
  });

  // Cascading Sort & filter menu fits in the viewport, filters by Type submenu & Pinned only, and renders singular "1 item".
  await userEvent.click(screen.getByRole("button", { name: "Sort and filter" }));
  const pinnedOnlyItem = page.getByRole("menuitemcheckbox", { name: "Pinned only" });
  await expect.element(pinnedOnlyItem).toBeVisible();
  const pinnedRect = (await pinnedOnlyItem.element()).getBoundingClientRect();
  expect(pinnedRect.bottom).toBeLessThanOrEqual(800);

  await userEvent.click(pinnedOnlyItem);
  await expect.element(page.getByRole("menuitem", { name: /Clear filters/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");

  await expect.element(creationsSection.getByText("1 item")).toBeVisible();
  await expect.element(screen.getByText("expenses")).toBeVisible();
  await expect.element(screen.getByText("Q4 Launch Deck")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Clear" }));
  await expect.element(screen.getByText("Q4 Launch Deck").first()).toBeVisible();

  // Type cascading submenu filters creations and Clear filters inside the menu resets it.
  await userEvent.click(screen.getByRole("button", { name: "Sort and filter" }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Type/ }));
  const slidesTypeItem = page.getByRole("menuitemradio", { name: "Slides" });
  await expect.element(slidesTypeItem).toBeVisible();
  await userEvent.click(slidesTypeItem);
  await expect.element(creationsSection.getByText("1 item")).toBeVisible();
  await expect.element(screen.getByText("expenses")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Sort and filter" }));
  await userEvent.click(page.getByRole("menuitem", { name: /Clear filters/ }));
  await expect.element(creationsSection.getByText("2 items")).toBeVisible();

  // Deleting a Base table moves it to trash and shows an Undo toast that restores it.
  await userEvent.click(screen.getByRole("button", { name: "More options for expenses" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Delete" }));

  await expect.element(page.getByText('Moved "expenses" to trash')).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));

  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "restoreTable" }),
      expect.objectContaining({
        input: { projectId: projId, trashId: "trash-42" },
      }),
    );
  });
});

it("preselects the filtered project and keeps a changed destination and name on retry", async () => {
  setup();
  mocks.runAppCommand.mockRejectedValueOnce(new Error("Project unavailable"));
  await page.viewport(1280, 800);
  await using screen = await render(<SpaceHarness />);
  const newButton = screen.getByRole("button", { name: "New", exact: true });
  const name = page.getByRole("textbox", { name: "Name" });
  const project = page.getByRole("combobox", { name: "Project" });

  await userEvent.click(screen.getByRole("button", { name: "Sort and filter" }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Project/ }));
  await userEvent.click(page.getByRole("menuitemradio", { name: "Bottega" }));

  // A project with no creations yet is also a valid destination.
  await userEvent.click(newButton);
  await userEvent.click(page.getByRole("menuitem", { name: "Slides" }));
  await expect.element(project).toHaveTextContent("Bottega · Local");
  await userEvent.click(project);
  await userEvent.click(page.getByRole("option", { name: "Studio · Remote" }));
  await userEvent.type(name, "  Opening night  {Enter}");
  await expect.element(page.getByRole("alert")).toHaveTextContent("Project unavailable");
  await expect.element(project).toHaveTextContent("Studio · Remote");
  await expect.element(name).toHaveValue("  Opening night  ");
  expect(mocks.navigate).not.toHaveBeenCalled();
  const create = page.getByRole("button", { name: "Create" });
  await screen.rerender(<SpaceHarness offline />);
  await expect.element(create).toBeDisabled();
  await screen.rerender(<SpaceHarness />);
  await expect.element(project).toHaveTextContent("Studio · Remote");
  await userEvent.click(create);
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      {
        environmentId: "env-2",
        input: { type: "slides", projectId: "proj-2", title: "Opening night" },
      },
    );
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/apps/space/artifact/$artifactId",
        params: { artifactId: "art-new" },
        search: { from: "space", environmentId: "env-2" },
      }),
    );
  });
});

function makeProjectArtifact(index: number, projectName: string): SpaceItem {
  const projectId = ProjectId.make(`proj-${index}`);
  return {
    id: `artifact:env-1:art-${index}`,
    kind: "artifact",
    environmentId: envId,
    environmentLabel: "Local",
    artifactId: OpenArtifactId.make(`art_01234567890${index}`),
    type: "docs",
    title: `${projectName} Brief`,
    projectId,
    projectName,
    projectKey: `env-1:${projectId}`,
    pinned: false,
    threadId: null,
    thumbnailUrl: null,
    createdAt: `2026-12-0${index}T10:00:00.000Z`,
    updatedAt: `2026-12-10T1${index}:00:00.000Z`,
    openedAt: `2026-12-11T0${index}:00:00.000Z`,
  };
}

it("supports keyboard project search, keeps search clearable if projects drop below threshold, and marks removed project selections unavailable", async () => {
  setup();
  const sixProjectItems = [
    makeProjectArtifact(1, "Alpha"),
    makeProjectArtifact(2, "Beta"),
    makeProjectArtifact(3, "Gamma"),
    makeProjectArtifact(4, "Delta"),
    makeProjectArtifact(5, "Epsilon"),
    makeProjectArtifact(6, "Zeta"),
  ];
  await page.viewport(1280, 800);
  await using screen = await render(<SpaceHarness items={sixProjectItems} />);

  const sortFilterButton = screen.getByRole("button", { name: "Sort and filter" });
  (await sortFilterButton.element()).focus();
  await userEvent.keyboard("{Enter}");
  const projectSubTrigger = page.getByRole("menuitem", { name: /^Project/ });
  await expect.element(projectSubTrigger).toBeVisible();
  // Move from the first Sort item down to the Project submenu trigger, then open it by keyboard.
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
  await expect.element(projectSubTrigger).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");

  const projectSearch = page.getByRole("searchbox", { name: "Search projects" });
  await expect.element(projectSearch).toBeVisible();
  await expect.element(projectSearch).toHaveFocus();

  await userEvent.keyboard("Zeta");
  await expect.element(page.getByRole("menuitemradio", { name: "Zeta" })).toBeVisible();
  await expect.element(page.getByRole("menuitemradio", { name: "Alpha" })).not.toBeInTheDocument();

  // If a host disconnects and drops the project count from 6 to 5 while a query is active,
  // keep the search field visible so the user can clear it instead of stranding an empty submenu.
  await screen.rerender(<SpaceHarness items={sixProjectItems.slice(0, 5)} />);
  await expect.element(page.getByRole("menuitem", { name: "No projects found" })).toBeVisible();
  await expect.element(projectSearch).toBeVisible();
  await expect.element(projectSearch).toHaveValue("Zeta");

  await userEvent.clear(projectSearch);
  await userEvent.keyboard("Gamma");
  const gammaItem = page.getByRole("menuitemradio", { name: "Gamma" });
  await expect.element(gammaItem).toBeVisible();
  await userEvent.keyboard("{ArrowDown}{Enter}");

  const creationsRegion = screen.getByRole("region", { name: "Recent creations" });
  await expect.element(creationsRegion.getByText("1 item")).toBeVisible();
  await expect.element(screen.getByText("Gamma Brief").first()).toBeVisible();
  await expect.element(screen.getByText("Alpha Brief")).not.toBeInTheDocument();

  // Removing the selected project's last creation keeps the filter active and reports Unavailable instead of All.
  await screen.rerender(
    <SpaceHarness items={sixProjectItems.filter((item) => item.projectName !== "Gamma")} />,
  );
  await expect.element(screen.getByText("No creations match your current filters.")).toBeVisible();
  await expect.element(screen.getByText("Unavailable")).toBeVisible();

  await userEvent.click(sortFilterButton);
  const unavailableProjectTrigger = page.getByRole("menuitem", { name: "Project Unavailable" });
  await expect.element(unavailableProjectTrigger).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Project All" })).not.toBeInTheDocument();
  await userEvent.click(unavailableProjectTrigger);
  const unavailableOption = page.getByRole("menuitemradio", { name: "Unavailable" });
  await expect.element(unavailableOption).toBeVisible();
  await expect.element(unavailableOption).toHaveAttribute("aria-checked", "true");

  await userEvent.click(page.getByRole("menuitemradio", { name: "All projects" }));
  await expect.element(creationsRegion.getByText("5 items")).toBeVisible();
  await expect.element(screen.getByText("Alpha Brief").first()).toBeVisible();

  // Growing from 5 to 6 projects while the non-searchable submenu is open keeps the submenu open and focused.
  (await sortFilterButton.element()).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(projectSubTrigger).toBeVisible();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
  await expect.element(projectSubTrigger).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  const allProjectsOption = page.getByRole("menuitemradio", { name: "All projects" });
  await expect.element(allProjectsOption).toBeVisible();
  await expect.element(allProjectsOption).toHaveFocus();
  await expect.element(projectSearch).not.toBeInTheDocument();

  await screen.rerender(<SpaceHarness items={sixProjectItems} />);
  await expect.element(allProjectsOption).toBeVisible();
  await expect.element(allProjectsOption).toHaveFocus();
  await expect.element(page.getByRole("menuitemradio", { name: "Gamma" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
});

it("links New Design mode and style defaults with the selected project's ./DESIGN.md and saves custom choices for first chat", async () => {
  mocks.navigate.mockReset();
  mocks.runAppCommand.mockReset();
  const createdId = OpenArtifactId.make("art_designcustom01");
  mocks.runAppCommand.mockResolvedValueOnce({ id: createdId });

  await using screen = await render(<SpaceHarness items={sampleItems} />);

  await userEvent.click(screen.getByRole("button", { name: "New" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Design", exact: true }));

  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText("Mode")).toBeVisible();
  await expect.element(dialog.getByText("Style")).toBeVisible();

  // Personal drafts has no project directory, so Style defaults to None.
  const styleSelect = dialog.getByRole("combobox", { name: "Style" });
  await expect.element(styleSelect.getByText(/None/)).toBeVisible();

  // Switch destination to Bottega (proj-1, which has ./DESIGN.md) -> Style switches to Project preset.
  const projectSelect = dialog.getByRole("combobox", { name: "Project" });
  await userEvent.click(projectSelect);
  await userEvent.click(page.getByRole("option", { name: "Bottega · Local" }));
  await expect.element(styleSelect.getByText(/Project preset/)).toBeVisible();

  // Switch destination to Studio (proj-2, no ./DESIGN.md) -> Style falls back to None.
  await userEvent.click(projectSelect);
  await userEvent.click(page.getByRole("option", { name: "Studio · Remote" }));
  await expect.element(styleSelect.getByText(/None/)).toBeVisible();

  // Pick UI Journey + Apple and create the Design artifact.
  await userEvent.click(dialog.getByRole("radio", { name: "UI Journey" }));
  await userEvent.click(styleSelect);
  await userEvent.click(page.getByRole("option", { name: "Apple" }));
  await userEvent.click(dialog.getByRole("button", { name: "Create" }));

  await expect.element(dialog).not.toBeInTheDocument();
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ id: "createOpenArtifact" }),
    expect.objectContaining({
      environmentId: "env-2",
      input: expect.objectContaining({
        type: "design",
        projectId: "proj-2",
        designOptions: { mode: "ui-journey", style: "apple" },
      }),
    }),
  );

  // Pending custom Design options carry the created artifact ID for the first chat.
  expect(consumePendingSpaceDesignOptions(EnvironmentId.make("env-2"), createdId)).toEqual({
    mode: "ui-journey",
    style: "apple",
    artifactId: createdId,
  });

  // Creating a Design with default Auto + Project preset still seeds the first chat's Design chip with artifactId.
  const defaultCreatedId = OpenArtifactId.make("art_designdefault1");
  mocks.runAppCommand.mockResolvedValueOnce({ id: defaultCreatedId });
  await userEvent.click(screen.getByRole("button", { name: "New" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Design", exact: true }));
  const secondDialog = page.getByRole("dialog");
  await expect.element(secondDialog).toBeVisible();
  await userEvent.click(secondDialog.getByRole("combobox", { name: "Project" }));
  await userEvent.click(page.getByRole("option", { name: "Bottega · Local" }));
  await expect
    .element(secondDialog.getByRole("combobox", { name: "Style" }).getByText(/Project preset/))
    .toBeVisible();
  await userEvent.click(secondDialog.getByRole("button", { name: "Create" }));
  await expect.element(secondDialog).not.toBeInTheDocument();
  expect(consumePendingSpaceDesignOptions(EnvironmentId.make("env-1"), defaultCreatedId)).toEqual({
    artifactId: defaultCreatedId,
  });

  // Selecting Apple -> None on a project without a ready ./DESIGN.md probe still serializes explicit { style: "none" }.
  const explicitNoneId = OpenArtifactId.make("art_designnone0001");
  mocks.runAppCommand.mockResolvedValueOnce({ id: explicitNoneId });
  await userEvent.click(screen.getByRole("button", { name: "New" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Design", exact: true }));
  const thirdDialog = page.getByRole("dialog");
  await expect.element(thirdDialog).toBeVisible();
  await userEvent.click(thirdDialog.getByRole("combobox", { name: "Project" }));
  await userEvent.click(page.getByRole("option", { name: "Studio · Remote" }));
  const thirdStyleSelect = thirdDialog.getByRole("combobox", { name: "Style" });
  await userEvent.click(thirdStyleSelect);
  await userEvent.click(page.getByRole("option", { name: "Apple" }));
  await userEvent.click(thirdStyleSelect);
  await userEvent.click(page.getByRole("option", { name: /None/ }));
  await userEvent.click(thirdDialog.getByRole("button", { name: "Create" }));
  await expect.element(thirdDialog).not.toBeInTheDocument();
  expect(mocks.runAppCommand).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ id: "createOpenArtifact" }),
    expect.objectContaining({
      environmentId: "env-2",
      input: expect.objectContaining({
        type: "design",
        projectId: "proj-2",
        designOptions: { style: "none" },
      }),
    }),
  );
  expect(consumePendingSpaceDesignOptions(EnvironmentId.make("env-2"), explicitNoneId)).toEqual({
    style: "none",
    artifactId: explicitNoneId,
  });
});

it("renders loaded artifact thumbnails, reuses cached thumbnails on remount without flashing, and falls back cleanly on failure", async () => {
  clearSpaceThumbnailCache();
  using _cleanup = {
    [Symbol.dispose]() {
      clearSpaceThumbnailCache();
    },
  };
  setup();
  mocks.httpBaseUrl = "http://127.0.0.1:4321";
  const validPreview =
    "data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20width%3D'320'%20height%3D'200'%3E%3Crect%20width%3D'320'%20height%3D'200'%20fill%3D'%23075947'%2F%3E%3C%2Fsvg%3E";
  const baseArtifact = sampleItems[1] as Extract<SpaceItem, { kind: "artifact" }>;
  const designItem: SpaceItem = {
    ...baseArtifact,
    id: "artifact:env-1:art-design",
    artifactId: OpenArtifactId.make("art_design000001"),
    type: "design",
    title: "Design preview",
    thumbnailUrl: validPreview,
  };
  mocks.items = [
    designItem,
    {
      ...baseArtifact,
      id: "artifact:env-1:art-broken",
      artifactId: OpenArtifactId.make("art_broken000002"),
      type: "docs",
      title: "Missing preview",
      thumbnailUrl: "data:image/png;base64,not-a-valid-image",
    },
  ];
  await page.viewport(1280, 800);
  {
    await using screen = await render(<SpaceHarness />);
    await vi.waitFor(() => {
      const loadedImage = document.querySelector<HTMLImageElement>(`img[src="${validPreview}"]`);
      expect(loadedImage).not.toBeNull();
      expect(loadedImage?.classList.contains("invisible")).toBe(false);
      expect(document.querySelector('img[src^="data:image/png"]')).toBeNull();
    });
    await expect.element(screen.getByText("Design preview")).toBeVisible();
    await expect.element(screen.getByText("Missing preview")).toBeVisible();
  }

  // Navigating back to Space renders the previously loaded card thumbnail visibly on Frame 0 with no pulse skeleton.
  mocks.items = [designItem];
  await using returnVisit = await render(<SpaceHarness />);
  const returnedImg = document.querySelector<HTMLImageElement>(`img[src="${validPreview}"]`);
  expect(returnedImg).not.toBeNull();
  expect(returnedImg?.classList.contains("invisible")).toBe(false);
  expect(document.querySelector(".animate-pulse")).toBeNull();
  await expect.element(returnVisit.getByText("Design preview")).toBeVisible();
});

it("opens a single repository across devices, scopes new items and preserves the device when opening an artifact", async () => {
  setup();
  mocks.sharedProjects = true;
  const remote = EnvironmentId.make("env-2");
  const item = {
    ...makeProjectArtifact(3, "Bottega"),
    environmentId: remote,
    environmentLabel: "Remote",
    projectKey: "env-2:proj-3",
  };
  const change = vi.fn();
  await page.viewport(1100, 800);
  await using screen = await render(
    <SpaceHarness items={[...sampleItems, item]} onSearchChange={change} />,
  );
  const card = screen.getByRole("button", { name: /Bottega 3 items/ });
  await userEvent.click(card);
  const devices = screen.getByRole("group", { name: "View by device" });
  await expect
    .element(devices.getByRole("button", { name: "All 3" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByText("Q4 Launch Deck")).toBeVisible();
  await expect.element(screen.getByText("Bottega Brief")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Slides" }));
  await userEvent.click(page.getByRole("combobox", { name: "Project" }));
  await expect.element(page.getByRole("option", { name: "Bottega · Remote" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: /Local.*\/work\/bottega/ })).toBeVisible();
  await expect.element(page.getByRole("option", { name: /Local.*\/dev\/alternate/ })).toBeVisible();
  await expect.element(page.getByRole("option", { name: /Studio/ })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await userEvent.click(devices.getByRole("button", { name: "Remote 1" }));
  expect(change).toHaveBeenLastCalledWith(
    { environmentId: remote, projectId: item.projectId },
    { replace: true },
  );
  await expect.element(screen.getByText("Q4 Launch Deck")).not.toBeInTheDocument();
  await userEvent.click(screen.getByText("Bottega Brief"));
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      search: expect.objectContaining({
        environmentId: remote,
        spaceEnv: remote,
        spaceProjectId: item.projectId,
      }),
    }),
  );
  await userEvent.click(devices.getByRole("button", { name: "All 3" }));
  expect(change).toHaveBeenLastCalledWith(
    { projectId: projId, projectGroup: "group:github.com/example/bottega" },
    { replace: true },
  );
  await expect.element(screen.getByText("Q4 Launch Deck")).toBeVisible();
});

it("keeps a zero-item device inside its populated project and returns from a table to All", async () => {
  setup();
  mocks.sharedProjects = true;
  await page.viewport(1000, 800);
  await using screen = await render(<SpaceHarness />);
  await userEvent.click(screen.getByRole("button", { name: /Bottega 2 items/ }));
  const devices = screen.getByRole("group", { name: "View by device" });
  await userEvent.click(devices.getByRole("button", { name: "Remote 0" }));
  await expect.element(screen.getByText("No creations in this project yet")).toBeVisible();
  await userEvent.click(devices.getByRole("button", { name: "All 2" }));
  await userEvent.click(screen.getByText("expenses"));
  const search = mocks.navigate.mock.calls.at(-1)?.[0].search;
  expect(returnParamsToSpaceSearch(validateSpaceReturnParams(search))).toEqual({
    projectId: projId,
    projectGroup: "group:github.com/example/bottega",
  });
});

it("groups personal drafts and scratch items without conflating their storage", async () => {
  setup();
  mocks.sharedProjects = true;
  const remote = EnvironmentId.make("env-2");
  const artifact = sampleItems[1] as Extract<SpaceItem, { kind: "artifact" }>;
  const items: SpaceItem[] = [
    { ...artifact, projectId: null, projectKey: "personal", projectName: null },
    {
      ...artifact,
      id: "from-chat",
      artifactId: OpenArtifactId.make("art_chat00000001"),
      title: "From a thread",
      environmentId: remote,
      projectId: ProjectId.make("scratch"),
      projectKey: "env-2:scratch",
      projectName: "No project",
    },
  ];
  mocks.folderSnapshots = [
    {
      environmentId: remote,
      snapshot: {
        folders: [
          {
            id: SpaceFolderId.make("sfld_scratch01"),
            projectId: ProjectId.make("scratch"),
            parentId: null,
            name: "Chat files",
            description: null,
            defaultDesignSystemId: null,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
        memberships: [],
      },
    },
  ];
  await using screen = await render(<SpaceHarness items={items} />);
  await expect.element(screen.getByText("No project")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Uncategorized 2 items/ }));
  await expect.element(screen.getByText("Q4 Launch Deck")).toBeVisible();
  await expect.element(screen.getByText("From a thread")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Remote 1" }));
  await expect.element(screen.getByText("Q4 Launch Deck")).not.toBeInTheDocument();
  await expect.element(screen.getByText("From a thread")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /^Chat files/ }));
  await userEvent.click(screen.getByRole("button", { name: "Uncategorized", exact: true }));
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Base" }));
  await expect
    .element(page.getByRole("combobox", { name: "Project" }))
    .toHaveTextContent("Uncategorized · Remote");
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await userEvent.click(screen.getByRole("button", { name: "Local 1" }));
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await expect
    .element(page.getByRole("menuitem", { name: "Base" }))
    .toHaveAttribute("aria-disabled", "true");
});

it("opens empty projects in a compact menu without shifting the feed", async () => {
  setup();
  mocks.emptyProjects = 10;
  await page.viewport(390, 800);
  await using screen = await render(<SpaceHarness />);
  const trigger = screen.getByRole("button", { name: /Empty projects/ });
  const feed = screen.getByRole("heading", { name: "Recent creations" });
  const before = feed.element().getBoundingClientRect().top;
  expect(document.querySelector('[data-space-project-card="proj-2"]')).toBeNull();
  await userEvent.click(trigger);
  const menu = page.getByRole("menu");
  await expect.element(menu).toHaveFocus();
  expect(menu.element().getBoundingClientRect().width).toBeLessThanOrEqual(232);
  expect(feed.element().getBoundingClientRect().top).toBe(before);
  const scroller = page.getByRole("menuitem", { name: "Studio" }).element().parentElement!;
  expect(scroller.clientHeight).toBeLessThanOrEqual(212);
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
  await userEvent.keyboard("{End}");
  await expect.element(page.getByRole("menuitem", { name: "Studio" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole("menuitem", { name: "Studio" }));
  await expect.element(screen.getByRole("heading", { name: "Studio" })).toBeVisible();
  await expect.element(screen.getByText("No creations in this project yet")).toBeVisible();
});

it("shows active projects with sidebar icons, drills into folders, edits, and confirms non-destructive folder delete with Option A AlertDialog", async () => {
  setup();
  const fWeb = SpaceFolderId.make("sfld_web00001");
  const fQ3 = SpaceFolderId.make("sfld_q3000002");
  const fEmpty = SpaceFolderId.make("sfld_empty003");
  const dsBrand = OpenArtifactId.make("art_dsbrand00001");
  const artHero = OpenArtifactId.make("art_hero00000005");
  const artPricing = OpenArtifactId.make("art_pricing00007");

  const folderItems: SpaceItem[] = [
    {
      id: `artifact:env-1:${dsBrand}`,
      kind: "artifact",
      environmentId: envId,
      environmentLabel: "Local",
      artifactId: dsBrand,
      type: "design-system",
      title: "Marketing Brand DS",
      projectId: projId,
      projectName: "Bottega",
      projectKey: "env-1:proj-1",
      pinned: true,
      threadId: null,
      thumbnailUrl: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-20T12:00:00.000Z",
      openedAt: "2026-12-21T11:50:00.000Z",
    },
    {
      id: `artifact:env-1:${artHero}`,
      kind: "artifact",
      environmentId: envId,
      environmentLabel: "Local",
      artifactId: artHero,
      type: "design",
      title: "Homepage Hero",
      projectId: projId,
      projectName: "Bottega",
      projectKey: "env-1:proj-1",
      pinned: false,
      threadId: null,
      thumbnailUrl: null,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-20T11:00:00.000Z",
      openedAt: "2026-12-21T11:00:00.000Z",
    },
    {
      id: `artifact:env-1:${artPricing}`,
      kind: "artifact",
      environmentId: envId,
      environmentLabel: "Local",
      artifactId: artPricing,
      type: "design",
      title: "Pricing Page Concept",
      projectId: projId,
      projectName: "Bottega",
      projectKey: "env-1:proj-1",
      pinned: false,
      threadId: null,
      thumbnailUrl: null,
      createdAt: "2026-12-03T10:00:00.000Z",
      updatedAt: "2026-12-20T10:00:00.000Z",
      openedAt: "2026-12-21T10:30:00.000Z",
    },
  ];

  const folderIndex = buildSpaceFolderIndex([
    {
      environmentId: envId,
      snapshot: {
        folders: [
          {
            id: fWeb,
            projectId: projId,
            name: "Website Redesign",
            description: "Landing pages and brand visuals",
            parentId: null,
            defaultDesignSystemId: dsBrand,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
          {
            id: fQ3,
            projectId: projId,
            name: "Q3 Launch Event",
            description: "Keynote slides and schedule",
            parentId: fWeb,
            defaultDesignSystemId: null,
            createdAt: "2026-12-02T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
          {
            id: fEmpty,
            projectId: projId,
            name: "Archive Ideas",
            description: null,
            parentId: null,
            defaultDesignSystemId: null,
            createdAt: "2026-12-03T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
        memberships: [
          {
            kind: "artifact",
            itemKey: dsBrand,
            folderId: fWeb,
            movedAt: "2026-12-10T10:00:00.000Z",
          },
          {
            kind: "artifact",
            itemKey: artHero,
            folderId: fWeb,
            movedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
      },
    },
  ]);

  await page.viewport(1280, 900);
  await using screen = await render(<SpaceHarness items={folderItems} folderIndex={folderIndex} />);

  // Only populated projects and the two special folders appear on the shelf.
  await expect.element(screen.getByRole("heading", { name: "Projects", level: 2 })).toBeVisible();
  const bottegaCard = document.querySelector<HTMLButtonElement>(
    '[data-space-project-card="proj-1"]',
  );
  const studioCard = document.querySelector<HTMLButtonElement>(
    '[data-space-project-card="proj-2"]',
  );
  expect(bottegaCard).not.toBeNull();
  expect(studioCard).toBeNull();
  expect(bottegaCard?.textContent).toContain("3 items");
  expect(bottegaCard?.querySelector('[data-slot="project-monogram"]')).not.toBeNull();
  expect(document.querySelector('[data-space-project-card="personal"]')).not.toBeNull();
  // Filed items show "Bottega / Website Redesign" in metadata.
  await expect.element(screen.getByText(/Bottega \/ Website Redesign/).first()).toBeVisible();

  // Creating a new folder from Space Home includes the Project selector.
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "New folder" }));
  const newFolderDialog = page.getByRole("dialog");
  await expect.element(newFolderDialog.getByRole("heading", { name: "New folder" })).toBeVisible();
  await expect.element(newFolderDialog.getByRole("combobox", { name: "Project" })).toBeVisible();
  await userEvent.type(newFolderDialog.getByLabelText("Folder name"), "Mobile UI");
  await userEvent.click(newFolderDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createSpaceFolder" }),
      expect.objectContaining({
        environmentId: envId,
        input: expect.objectContaining({ projectId: projId, name: "Mobile UI" }),
      }),
    );
  });

  // Drill into Bottega project root: clean breadcrumb, no folder-delete menu on project root, unfiled items only.
  await userEvent.click(bottegaCard!);
  await expect.element(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Bottega", level: 1 })).toBeVisible();
  expect(document.querySelector("[data-space-project-hero] button")).toBeNull();
  await expect.element(screen.getByText("Pricing Page Concept")).toBeVisible();
  await expect.element(screen.getByText("Homepage Hero")).not.toBeInTheDocument();

  // Delete empty folder confirms via alertdialog and Cancel leaves it intact.
  await userEvent.click(screen.getByRole("button", { name: "Folder actions for Archive Ideas" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Delete folder…" }));
  const emptyAlert = page.getByRole("alertdialog");
  await expect.element(emptyAlert).toBeVisible();
  await expect.element(emptyAlert.getByText(/Archive Ideas/)).toBeVisible();
  await userEvent.click(emptyAlert.getByRole("button", { name: "Cancel" }));
  expect(mocks.runAppCommand).not.toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ id: "deleteSpaceFolder" }),
    expect.anything(),
  );

  // Drill into Website Redesign subfolder.
  await userEvent.click(screen.getByRole("button", { name: /^Website Redesign/ }));
  await expect
    .element(screen.getByRole("heading", { name: "Website Redesign", level: 1 }))
    .toBeVisible();
  await expect.element(screen.getByText("Landing pages and brand visuals")).toBeVisible();
  await expect
    .element(screen.getByText("Default for new designs: Marketing Brand DS"))
    .toBeVisible();
  await expect.element(screen.getByText("Folder default")).toBeVisible();

  // Edit folder name and description from subfolder header menu.
  await userEvent.click(
    screen.getByRole("button", { name: "Folder actions for Website Redesign" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Edit name and description" }));
  const editDialog = page.getByRole("dialog");
  await expect.element(editDialog.getByRole("heading", { name: "Edit folder" })).toBeVisible();
  await userEvent.clear(editDialog.getByLabelText("Folder name"));
  await userEvent.type(editDialog.getByLabelText("Folder name"), "Brand Site");
  await userEvent.click(editDialog.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "updateSpaceFolder" }),
      expect.objectContaining({
        environmentId: envId,
        input: expect.objectContaining({ id: fWeb, name: "Brand Site" }),
      }),
    );
  });

  // Non-empty folder deletion shows alertdialog with destination target, dispatches deleteSpaceFolder, and returns to project root.
  await userEvent.click(
    screen.getByRole("button", { name: "Folder actions for Website Redesign" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Delete folder…" }));
  const alertDialog = page.getByRole("alertdialog");
  await expect.element(alertDialog).toBeVisible();
  await expect.element(alertDialog.getByText(/Website Redesign/)).toBeVisible();
  await expect.element(alertDialog.getByText(/Bottega \(Top level\)/)).toBeVisible();
  await userEvent.click(alertDialog.getByRole("button", { name: "Delete folder only" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "deleteSpaceFolder" }),
      { environmentId: envId, input: { id: fWeb } },
    );
  });
  await expect.element(screen.getByRole("heading", { name: "Bottega", level: 1 })).toBeVisible();
});

it("supports Move to folder with cycle prevention and inline folder creation, folder DS defaults, subfolder item creation, and search scope toggle", async () => {
  setup();
  const fWeb = SpaceFolderId.make("sfld_web00001");
  const fQ3 = SpaceFolderId.make("sfld_q3000002");
  const dsBrand = OpenArtifactId.make("art_dsbrand00001");
  const dsMobile = OpenArtifactId.make("art_dsmobile0002");
  const artPricing = OpenArtifactId.make("art_pricing00007");
  const createdDesignId = OpenArtifactId.make("art_folderds0001");

  const folderItems: SpaceItem[] = [
    {
      id: `artifact:env-1:${dsBrand}`,
      kind: "artifact",
      environmentId: envId,
      environmentLabel: "Local",
      artifactId: dsBrand,
      type: "design-system",
      title: "Marketing Brand DS",
      projectId: projId,
      projectName: "Bottega",
      projectKey: "env-1:proj-1",
      pinned: false,
      threadId: null,
      thumbnailUrl: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-20T12:00:00.000Z",
      openedAt: "2026-12-21T11:50:00.000Z",
    },
    {
      id: `artifact:env-1:${dsMobile}`,
      kind: "artifact",
      environmentId: envId,
      environmentLabel: "Local",
      artifactId: dsMobile,
      type: "design-system",
      title: "Mobile Native DS",
      projectId: projId,
      projectName: "Bottega",
      projectKey: "env-1:proj-1",
      pinned: false,
      threadId: null,
      thumbnailUrl: null,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-20T11:00:00.000Z",
      openedAt: "2026-12-21T11:00:00.000Z",
    },
    {
      id: `artifact:env-1:${artPricing}`,
      kind: "artifact",
      environmentId: envId,
      environmentLabel: "Local",
      artifactId: artPricing,
      type: "design",
      title: "Pricing Page Concept",
      projectId: projId,
      projectName: "Bottega",
      projectKey: "env-1:proj-1",
      pinned: false,
      threadId: null,
      thumbnailUrl: null,
      createdAt: "2026-12-03T10:00:00.000Z",
      updatedAt: "2026-12-20T10:00:00.000Z",
      openedAt: "2026-12-21T10:30:00.000Z",
    },
  ];

  const folderIndex = buildSpaceFolderIndex([
    {
      environmentId: envId,
      snapshot: {
        folders: [
          {
            id: fWeb,
            projectId: projId,
            name: "Website Redesign",
            description: null,
            parentId: null,
            defaultDesignSystemId: dsBrand,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
          {
            id: fQ3,
            projectId: projId,
            name: "Q3 Launch Event",
            description: null,
            parentId: fWeb,
            defaultDesignSystemId: null,
            createdAt: "2026-12-02T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
        memberships: [
          {
            kind: "artifact",
            itemKey: dsMobile,
            folderId: fQ3,
            movedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
      },
    },
  ]);

  await page.viewport(1280, 900);
  await using screen = await render(<SpaceHarness items={folderItems} folderIndex={folderIndex} />);

  // Move item from Home Space card menu: unchanged destination stays disabled; inline folder creation enables Move here.
  await userEvent.click(
    screen.getByRole("button", { name: "More options for Pricing Page Concept" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const moveDialog = page.getByRole("dialog");
  await expect.element(moveDialog.getByRole("heading", { name: "Move to folder" })).toBeVisible();
  await expect
    .element(moveDialog.getByRole("option", { name: /Bottega \(Top level\)/ }))
    .toBeVisible();
  await expect.element(moveDialog.getByRole("button", { name: "Move here" })).toBeDisabled();
  await userEvent.click(moveDialog.getByRole("button", { name: "New folder" }));
  await userEvent.type(moveDialog.getByLabelText("New folder name"), "Campaigns");
  await userEvent.click(moveDialog.getByRole("button", { name: "Create" }));
  await expect.element(moveDialog.getByRole("option", { name: /Campaigns/ })).toBeVisible();
  await userEvent.click(moveDialog.getByRole("button", { name: "Move here" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "moveSpaceFolderItems" }),
      {
        environmentId: envId,
        input: {
          items: [{ kind: "artifact", artifactId: artPricing }],
          folderId: SpaceFolderId.make("sfld_created001"),
        },
      },
    );
  });

  // Drill into Bottega -> check cycle-prevention rows when moving Website Redesign.
  await userEvent.click(
    document.querySelector<HTMLButtonElement>('[data-space-project-card="proj-1"]')!,
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Folder actions for Website Redesign" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const folderMoveDialog = page.getByRole("dialog");
  await expect
    .element(folderMoveDialog.getByRole("option", { name: /Website Redesign/ }))
    .toBeDisabled();
  await expect
    .element(folderMoveDialog.getByRole("option", { name: /Q3 Launch Event/ }))
    .toBeDisabled();
  await userEvent.click(folderMoveDialog.getByRole("button", { name: "Cancel" }));

  // Drill into Website Redesign -> Q3 Launch Event (inherits Marketing Brand DS).
  await userEvent.click(screen.getByRole("button", { name: /^Website Redesign/ }));
  await userEvent.click(screen.getByRole("button", { name: /^Q3 Launch Event/ }));
  await expect
    .element(screen.getByText('From "Website Redesign": Marketing Brand DS'))
    .toBeVisible();

  // Set Mobile Native DS as folder default from the Design System card's ••• menu.
  await userEvent.click(screen.getByRole("button", { name: "More options for Mobile Native DS" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Set as folder default" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "updateSpaceFolder" }),
      {
        environmentId: envId,
        input: { id: fQ3, defaultDesignSystemId: dsMobile },
      },
    );
  });

  // Create Design inside Q3 Launch Event (untouched inherited default): omits designSystemId so server resolves accessible ancestors,
  // saves pendingDesignOptions for first Ask Agent, and records the originating folder for Back navigation.
  mocks.runAppCommand.mockResolvedValueOnce({ id: createdDesignId });
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Design", exact: true }));
  const designDialog = page.getByRole("dialog");
  await expect.element(designDialog.getByText("Bottega / Q3 Launch Event")).toBeVisible();
  await expect.element(designDialog.getByText('Inherited from "Website Redesign"')).toBeVisible();
  await expect
    .element(designDialog.getByRole("radio", { name: /Marketing Brand DS/ }))
    .toHaveAttribute("aria-checked", "true");
  // When a Design System is selected with no explicit style override, Style clearly follows the selected Design System.
  await expect
    .element(
      designDialog
        .getByRole("combobox", { name: "Style" })
        .getByText("Follow selected design system"),
    )
    .toBeVisible();
  await userEvent.click(designDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      {
        environmentId: envId,
        input: {
          type: "design",
          title: "Untitled design",
          projectId: projId,
          folderId: fQ3,
          designOptions: {},
        },
      },
    );
  });
  expect(consumePendingSpaceDesignOptions(envId, createdDesignId)).toEqual({
    designSystemId: dsBrand,
    artifactId: createdDesignId,
  });
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "/apps/space/artifact/$artifactId",
      params: { artifactId: createdDesignId },
      search: {
        from: "space",
        spaceProjectId: projId,
        spaceProjectGroup: "group:github.com/example/bottega",
        spaceFolderId: fQ3,
      },
    }),
  );

  // Switching Design System to None inside a folder with a default DS switches Style to Project preset (./DESIGN.md)
  // and opts out with designSystemId: null without forcing style: "none".
  const optOutDesignId = OpenArtifactId.make("art_folderoptout01");
  mocks.runAppCommand.mockResolvedValueOnce({ id: optOutDesignId });
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Design", exact: true }));
  const optOutDesignDialog = page.getByRole("dialog");
  const optOutStyleSelect = optOutDesignDialog.getByRole("combobox", { name: "Style" });
  await expect.element(optOutStyleSelect.getByText("Follow selected design system")).toBeVisible();
  await userEvent.click(optOutDesignDialog.getByRole("radio", { name: /^None/ }));
  await expect.element(optOutStyleSelect.getByText(/Project preset/)).toBeVisible();
  await userEvent.click(optOutDesignDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      {
        environmentId: envId,
        input: {
          type: "design",
          title: "Untitled design",
          projectId: projId,
          folderId: fQ3,
          designOptions: {},
          designSystemId: null,
        },
      },
    );
  });
  expect(consumePendingSpaceDesignOptions(envId, optOutDesignId)).toEqual({
    artifactId: optOutDesignId,
  });

  // Create Slides inside Q3 Launch Event with explicit DS selection -> sends explicit designSystemId AND seeds pending options.
  const createdSlidesId = OpenArtifactId.make("art_slidesds0001");
  mocks.runAppCommand.mockResolvedValueOnce({ id: createdSlidesId });
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Slides", exact: true }));
  const explicitSlidesDialog = page.getByRole("dialog");
  await userEvent.click(explicitSlidesDialog.getByRole("radio", { name: /Mobile Native DS/ }));
  await userEvent.click(explicitSlidesDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      expect.objectContaining({
        environmentId: envId,
        input: expect.objectContaining({
          type: "slides",
          projectId: projId,
          folderId: fQ3,
          designSystemId: dsMobile,
        }),
      }),
    );
  });
  expect(consumePendingSpaceDesignOptions(envId, createdSlidesId)).toEqual({
    designSystemId: dsMobile,
    artifactId: createdSlidesId,
  });

  // Create Slides inside Q3 Launch Event, explicitly opting out to None -> sends designSystemId: null.
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Slides", exact: true }));
  const slidesDialog = page.getByRole("dialog");
  await expect
    .element(slidesDialog.getByRole("radio", { name: /Marketing Brand DS/ }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.click(slidesDialog.getByRole("radio", { name: /^None/ }));
  await userEvent.click(slidesDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      expect.objectContaining({
        environmentId: envId,
        input: expect.objectContaining({
          type: "slides",
          projectId: projId,
          folderId: fQ3,
          designSystemId: null,
        }),
      }),
    );
  });

  // Create Base table inside Q3 Launch Event -> places table into folder via moveSpaceFolderItems.
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Base", exact: true }));
  const baseDialog = page.getByRole("dialog");
  await userEvent.type(baseDialog.getByLabelText("Table name"), "launch_tasks");
  await userEvent.click(baseDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "moveSpaceFolderItems" }),
      {
        environmentId: envId,
        input: {
          items: [{ kind: "base", projectId: projId, tableName: "launch_tasks" }],
          folderId: fQ3,
        },
      },
    );
  });

  // Subfolder search scope toggle switches between current folder and entire project.
  const searchInput = screen.getByRole("searchbox");
  await userEvent.type(searchInput, "Pricing");
  await expect.element(screen.getByText("No creations match your current filters.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Search all of Bottega" }));
  await expect.element(screen.getByText("Pricing Page Concept")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Only this folder" }));
  await expect.element(screen.getByText("No creations match your current filters.")).toBeVisible();
});

it("guards pending/failed folder URLs, canonicalizes mismatched project URLs, blocks offline folder host fallback, and derives live Move membership + Base tableId", async () => {
  setup();
  const fWeb = SpaceFolderId.make("sfld_web00001");
  const proj2 = ProjectId.make("proj-2");
  const folderIndex = buildSpaceFolderIndex([
    {
      environmentId: envId,
      snapshot: {
        folders: [
          {
            id: fWeb,
            projectId: projId,
            name: "Website Redesign",
            description: null,
            parentId: null,
            defaultDesignSystemId: null,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
        memberships: [
          {
            kind: "base",
            itemKey: formatBaseSpaceFolderItemKey(projId, "tbl_expenses01"),
            folderId: fWeb,
            movedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
      },
    },
  ]);

  await page.viewport(1280, 900);
  // Pending/failed folder URL must NOT fall back to project root or allow scoped creation.
  {
    await using unresolvedScreen = await render(
      <SpaceHarness
        items={sampleItems}
        folderIndex={buildSpaceFolderIndex([])}
        folderStatusByEnv={new Map([[envId, "failed"]])}
        initialSearch={{ projectId: projId, folderId: fWeb }}
      />,
    );
    await expect.element(unresolvedScreen.getByRole("alert")).toBeVisible();
    await expect
      .element(unresolvedScreen.getByRole("button", { name: "New", exact: true }))
      .toBeDisabled();
    await expect.element(unresolvedScreen.getByText("Q4 Launch Deck")).not.toBeInTheDocument();
  }

  // Mismatched projectId in URL canonicalizes to the resolved folder's true project (proj-1, NOT proj-2).
  let lastSearch: SpaceRouteSearch | null = null;
  {
    await using canonicalScreen = await render(
      <SpaceHarness
        items={sampleItems}
        folderIndex={folderIndex}
        folderStatusByEnv={new Map([[envId, "ready"]])}
        initialSearch={{ projectId: proj2, folderId: fWeb }}
        onSearchChange={(next) => {
          lastSearch = next;
        }}
      />,
    );
    await expect
      .element(canonicalScreen.getByRole("heading", { name: "Website Redesign", level: 1 }))
      .toBeVisible();
    await expect.element(canonicalScreen.getByText("expenses")).toBeVisible();
    await vi.waitFor(() => {
      expect(lastSearch).toEqual({ projectId: projId, folderId: fWeb });
    });
  }

  // A cached ready snapshot that is still refreshing (waiting: true) does not strip a newly navigated folderId before fresh data arrives.
  {
    const refreshSearchChanges: Array<SpaceRouteSearch> = [];
    await using refreshingFolderScreen = await render(
      <SpaceHarness
        items={sampleItems}
        folderIndex={buildSpaceFolderIndex([])}
        folderStatusByEnv={new Map([[envId, "ready"]])}
        folderWaitingEnvs={new Set([envId])}
        initialSearch={{ projectId: projId, folderId: fWeb }}
        onSearchChange={(next) => {
          refreshSearchChanges.push(next);
        }}
      />,
    );
    await expect
      .element(refreshingFolderScreen.getByRole("status").filter({ hasText: "Loading folder…" }))
      .toBeVisible();
    expect(refreshSearchChanges).toEqual([]);
    await refreshingFolderScreen.rerender(
      <SpaceHarness
        items={sampleItems}
        folderIndex={folderIndex}
        folderStatusByEnv={new Map([[envId, "ready"]])}
        folderWaitingEnvs={new Set()}
        initialSearch={{ projectId: projId, folderId: fWeb }}
        onSearchChange={(next) => {
          refreshSearchChanges.push(next);
        }}
      />,
    );
    await expect
      .element(refreshingFolderScreen.getByRole("heading", { name: "Website Redesign", level: 1 }))
      .toBeVisible();
    expect(refreshSearchChanges).toEqual([]);
  }

  // Confirmed-missing folder URL falls back to parent project and canonicalizes URL with replace: true.
  let missingCanonicalSearch: SpaceRouteSearch | null = null;
  let missingCanonicalReplace: boolean | undefined;
  {
    await using missingFolderScreen = await render(
      <SpaceHarness
        items={sampleItems}
        folderIndex={folderIndex}
        folderStatusByEnv={new Map([[envId, "ready"]])}
        initialSearch={{ projectId: projId, folderId: SpaceFolderId.make("sfld_deleted99") }}
        onSearchChange={(next, options) => {
          missingCanonicalSearch = next;
          missingCanonicalReplace = options?.replace;
        }}
      />,
    );
    await expect
      .element(missingFolderScreen.getByRole("heading", { name: "Bottega", level: 1 }))
      .toBeVisible();
    await vi.waitFor(() => {
      expect(missingCanonicalSearch).toEqual({ projectId: projId });
      expect(missingCanonicalReplace).toBe(true);
    });
  }

  // Read-only sessions still show the "Folder default" badge in both grid and list views, while hiding folder-default mutation actions.
  {
    const dsBrand = OpenArtifactId.make("art_dsbrand00001");
    const roFolderIndex = buildSpaceFolderIndex([
      {
        environmentId: envId,
        snapshot: {
          folders: [
            {
              id: fWeb,
              projectId: projId,
              name: "Website Redesign",
              description: null,
              parentId: null,
              defaultDesignSystemId: dsBrand,
              createdAt: "2026-12-01T10:00:00.000Z",
              updatedAt: "2026-12-10T10:00:00.000Z",
            },
          ],
          memberships: [
            {
              kind: "artifact",
              itemKey: dsBrand,
              folderId: fWeb,
              movedAt: "2026-12-10T10:00:00.000Z",
            },
          ],
        },
      },
    ]);
    const roItems: SpaceItem[] = [
      {
        id: `artifact:env-1:${dsBrand}`,
        kind: "artifact",
        environmentId: envId,
        environmentLabel: "Local",
        artifactId: dsBrand,
        type: "design-system",
        title: "Marketing Brand DS",
        projectId: projId,
        projectName: "Bottega",
        projectKey: "env-1:proj-1",
        pinned: false,
        threadId: null,
        thumbnailUrl: null,
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-20T12:00:00.000Z",
        openedAt: "2026-12-21T11:50:00.000Z",
      },
    ];
    window.localStorage.removeItem("bottega.space.layout");
    await using roScreen = await render(
      <SpaceHarness
        items={roItems}
        folderIndex={roFolderIndex}
        folderStatusByEnv={new Map([[envId, "ready"]])}
        writableEnvironmentIds={new Set()}
        initialSearch={{ projectId: projId, folderId: fWeb }}
      />,
    );
    await expect.element(roScreen.getByText("Folder default")).toBeVisible();
    await userEvent.click(
      roScreen.getByRole("button", { name: "More options for Marketing Brand DS" }),
    );
    await expect
      .element(page.getByRole("menuitem", { name: "Remove folder default" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("menuitem", { name: "Move to folder…" }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(roScreen.getByRole("button", { name: "Switch to list view" }));
    await expect.element(roScreen.getByText("Folder default")).toBeVisible();
    window.localStorage.removeItem("bottega.space.layout");
  }

  // Opening Move on a Base table while catalog is pending disables Move here until membership arrives, then sends stable tableId.
  await using homeScreen = await render(
    <SpaceHarness
      items={sampleItems}
      folderIndex={buildSpaceFolderIndex([])}
      folderStatusByEnv={new Map([[envId, "pending"]])}
      initialSearch={{}}
    />,
  );
  await userEvent.click(homeScreen.getByRole("button", { name: "More options for expenses" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const moveDialog = page.getByRole("dialog");
  await expect.element(moveDialog.getByRole("button", { name: "Move here" })).toBeDisabled();
  await homeScreen.rerender(
    <SpaceHarness
      items={sampleItems}
      folderIndex={folderIndex}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{}}
    />,
  );
  await expect
    .element(moveDialog.getByRole("option", { name: /Website Redesign/ }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(moveDialog.getByRole("button", { name: "Move here" })).toBeDisabled();
  await userEvent.click(moveDialog.getByRole("option", { name: /Bottega \(Top level\)/ }));
  await userEvent.click(moveDialog.getByRole("button", { name: "Move here" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "moveSpaceFolderItems" }),
      {
        environmentId: envId,
        input: {
          items: [{ kind: "base", projectId: projId, tableId: "tbl_expenses01" }],
          folderId: null,
        },
      },
    );
  });

  // Disconnecting the selected host in New folder dialog disables submission instead of redirecting to another host.
  await userEvent.click(homeScreen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "New folder" }));
  const formDialog = page.getByRole("dialog");
  const projectSelect = formDialog.getByRole("combobox", { name: "Project" });
  await userEvent.click(projectSelect);
  await userEvent.click(page.getByRole("option", { name: "Studio · Remote" }));
  await userEvent.type(formDialog.getByLabelText("Folder name"), "Remote Designs");
  await homeScreen.rerender(
    <SpaceHarness
      offline
      items={sampleItems}
      folderIndex={folderIndex}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{}}
    />,
  );
  await expect.element(formDialog.getByRole("button", { name: "Create" })).toBeDisabled();
  await homeScreen.rerender(
    <SpaceHarness
      items={sampleItems}
      folderIndex={folderIndex}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{}}
    />,
  );
  await expect.element(projectSelect).toHaveTextContent("Studio · Remote");
  await userEvent.click(formDialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createSpaceFolder" }),
      expect.objectContaining({
        environmentId: EnvironmentId.make("env-2"),
        input: expect.objectContaining({ projectId: proj2, name: "Remote Designs" }),
      }),
    );
  });
});

it("updates untouched Design System selection live when folder defaults arrive after opening the create dialog", async () => {
  setup();
  const fWeb = SpaceFolderId.make("sfld_web00001");
  const dsBrand = OpenArtifactId.make("art_dsbrand00001");
  const baseFolderSnapshot = buildSpaceFolderIndex([
    {
      environmentId: envId,
      snapshot: {
        folders: [
          {
            id: fWeb,
            projectId: projId,
            name: "Website Redesign",
            description: null,
            parentId: null,
            defaultDesignSystemId: dsBrand,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
        memberships: [],
      },
    },
  ]);
  const dsItem: SpaceItem = {
    id: `artifact:env-1:${dsBrand}`,
    kind: "artifact",
    environmentId: envId,
    environmentLabel: "Local",
    artifactId: dsBrand,
    type: "design-system",
    title: "Marketing Brand DS",
    projectId: projId,
    projectName: "Bottega",
    projectKey: "env-1:proj-1",
    pinned: false,
    threadId: null,
    thumbnailUrl: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-20T12:00:00.000Z",
    openedAt: "2026-12-21T11:50:00.000Z",
  };

  await page.viewport(1280, 900);
  // Open New Slides inside Website Redesign while catalogPending is true -> Create waits until the folder default DS loads,
  // then updates live and seeds pendingDesignOptions so the first Ask Agent message keeps it.
  const createdSlidesId = OpenArtifactId.make("art_slideswait01");
  mocks.runAppCommand.mockResolvedValueOnce({ id: createdSlidesId });
  await using screen = await render(
    <SpaceHarness
      items={[]}
      catalogPending
      folderIndex={baseFolderSnapshot}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{ projectId: projId, folderId: fWeb }}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "New", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Slides", exact: true }));
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByRole("button", { name: "Create" })).toBeDisabled();

  // If folder resolution fails while the dialog stays open, the dialog must remain locked and keep Create disabled
  // rather than falling back to the project root.
  await screen.rerender(
    <SpaceHarness
      items={[dsItem]}
      catalogPending={false}
      folderIndex={buildSpaceFolderIndex([])}
      folderStatusByEnv={new Map([[envId, "failed"]])}
      initialSearch={{ projectId: projId, folderId: fWeb }}
    />,
  );
  await expect.element(dialog.getByRole("button", { name: "Create" })).toBeDisabled();

  // Once both folder and DS catalog are ready, Marketing Brand DS is selected live and Slides seeds pendingDesignOptions.
  await screen.rerender(
    <SpaceHarness
      items={[dsItem]}
      catalogPending={false}
      folderIndex={baseFolderSnapshot}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{ projectId: projId, folderId: fWeb }}
    />,
  );
  await expect
    .element(dialog.getByRole("radio", { name: /Marketing Brand DS/ }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.click(dialog.getByRole("button", { name: "Create" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "createOpenArtifact" }),
      {
        environmentId: envId,
        input: {
          type: "slides",
          title: "Untitled presentation",
          projectId: projId,
          folderId: fWeb,
        },
      },
    );
  });
  expect(consumePendingSpaceDesignOptions(envId, createdSlidesId)).toEqual({
    designSystemId: dsBrand,
    artifactId: createdSlidesId,
  });

  // In Move dialog, deleting a picked destination folder remotely disables Move here.
  await screen.rerender(
    <SpaceHarness
      items={[dsItem]}
      folderIndex={baseFolderSnapshot}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{}}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Space" }));
  await userEvent.click(
    screen.getByRole("button", { name: "More options for Marketing Brand DS" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const moveDialog = page.getByRole("dialog");
  await userEvent.click(moveDialog.getByRole("option", { name: /Website Redesign/ }));
  await expect.element(moveDialog.getByRole("button", { name: "Move here" })).toBeEnabled();
  await screen.rerender(
    <SpaceHarness
      items={[dsItem]}
      folderIndex={buildSpaceFolderIndex([])}
      folderStatusByEnv={new Map([[envId, "ready"]])}
      initialSearch={{}}
    />,
  );
  await expect.element(moveDialog.getByRole("button", { name: "Move here" })).toBeDisabled();
});

it("opens isolated projectless appData datasets from Space and deletes the whole dataset via appDataDelete", async () => {
  mocks.navigate.mockReset();
  mocks.runAppCommand.mockReset();
  mocks.runAppCommand.mockResolvedValue({ deleted: true, dataId: "data-reader-1" });

  const appDataItem: SpaceItem = {
    kind: "appData",
    id: "appData:env-1:data-reader-1",
    environmentId: envId,
    dataId: AppDataId.make("data-reader-1"),
    appId: "reader-app",
    title: "Reading Archive",
    description: "Isolated browsing history",
    projectId: null,
    projectName: null,
    projectKey: "personal",
    pinned: false,
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-27T08:00:00.000Z",
    openedAt: null,
    timeZone: "UTC",
    sizeBytes: 16_384,
    quotaBytes: 268_435_456,
    dataVersion: 2,
    retentionPolicy: null,
    tables: [
      { name: "history", description: "Main", hidden: false, rowCount: 4 },
      { name: "state", description: "Hidden", hidden: true, rowCount: 1 },
    ],
    visibleTables: [{ name: "history", description: "Main", hidden: false, rowCount: 4 }],
    totalVisibleRows: 4,
    authorizedProjectCount: 1,
  };

  await using screen = await render(<SpaceHarness items={[appDataItem]} />);
  await expect.element(screen.getByText("Reading Archive")).toBeVisible();
  await expect.element(screen.getByText(/App data · 4 rows/)).toBeVisible();

  await userEvent.click(screen.getByText("Reading Archive"));
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "/apps/space/data/$dataId",
      params: { dataId: "data-reader-1" },
    }),
  );

  await userEvent.click(screen.getByRole("button", { name: "More options for Reading Archive" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Delete dataset…" }));
  const confirmDialog = page.getByRole("alertdialog");
  await expect.element(confirmDialog.getByText(/Delete "Reading Archive"\?/)).toBeVisible();
  await userEvent.click(confirmDialog.getByRole("button", { name: "Delete dataset" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "appDataDelete" }),
      { environmentId: envId, input: { dataId: "data-reader-1" } },
    );
  });
});

it("restores a Space search when returning from a Base table", async () => {
  setup();
  {
    await using screen = await render(<SpaceHarness />);
    await userEvent.type(screen.getByRole("searchbox"), "expenses");
    await userEvent.click(screen.getByText("expenses"));
  }
  await using screen = await render(<SpaceHarness />);
  await expect.element(screen.getByRole("searchbox")).toHaveValue("expenses");
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({ to: "/apps/$projectId/$appId" }),
  );
});
