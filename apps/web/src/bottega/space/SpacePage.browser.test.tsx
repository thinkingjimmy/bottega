/**
 * [INPUT]: SpacePage rendered with mocked Space catalog items, project options, and RPC handlers.
 * [OUTPUT]: Checks the New menu, confirmation dialogs, project selection, filtering, and undo.
 * [POS]: Browser coverage for the Space (/apps/space) creation workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { BOTTEGA_BASE_APP_ID, EnvironmentId, OpenArtifactId, ProjectId } from "@t3tools/contracts";
import { createContext, use } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { ToastProvider } from "../../components/ui/toast";
import { consumePendingSpaceDesignOptions } from "./spaceDesignDefaults";
import { clearSpaceThumbnailCache } from "./spaceThumbnailCache.logic";
import { SpacePage } from "./SpacePage";
import type { SpaceItem } from "./spaceFeed.logic";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  runAppCommand: vi.fn(),
  items: [] as SpaceItem[],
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
        isScratch: false,
      },
      {
        environmentId: "env-2",
        id: "proj-2",
        title: "Studio",
        isScratch: false,
      },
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
    pending: false,
    failed: false,
    connected: true,
  }),
  recordBaseTableOpened: vi.fn(),
}));

vi.mock("../apps/appRpc", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const cmd = (id: string) => ({ id, permissionAtom: () => Atom.make(true) });
  return {
    runAppCommand: mocks.runAppCommand,
    createBlankTable: cmd("createBlankTable"),
    renameTable: cmd("renameTable"),
    trashTable: cmd("trashTable"),
    restoreTable: cmd("restoreTable"),
    pinApp: cmd("pinApp"),
    createOpenArtifact: cmd("createOpenArtifact"),
    updateOpenArtifact: cmd("updateOpenArtifact"),
    deleteOpenArtifact: cmd("deleteOpenArtifact"),
    restoreOpenArtifact: cmd("restoreOpenArtifact"),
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

function SpaceHarness({ offline = false, items }: { offline?: boolean; items?: SpaceItem[] }) {
  return (
    <ToastProvider>
      <SidebarProvider defaultOpen>
        <RemoteConnection value={offline ? "disconnected" : "connected"}>
          <CatalogItems value={items ?? null}>
            <SpacePage />
          </CatalogItems>
        </RemoteConnection>
      </SidebarProvider>
    </ToastProvider>
  );
}

function setup() {
  mocks.items = sampleItems;
  mocks.httpBaseUrl = null;
  mocks.navigate.mockReset();
  mocks.runAppCommand.mockReset();
  mocks.runAppCommand.mockImplementation(async (_registry, command) => {
    if (command.id === "createBlankTable") {
      return { name: "release_checklist", route: "table/release_checklist" };
    }
    if (command.id === "createOpenArtifact") {
      return { id: "art-new" };
    }
    if (command.id === "trashTable") {
      return { trashId: "trash-42", name: "expenses", wasPinned: true };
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
  await expect.element(page.getByRole("menuitem", { name: "Motion" })).toBeVisible();
  expect(page.getByRole("menuitem").elements()).toHaveLength(9);
  await userEvent.keyboard("{Escape}");
  await expect.element(newButton).toHaveFocus();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitem", { name: "Docs" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  const name = page.getByRole("textbox", { name: "Name" });
  await expect.element(name).toHaveFocus();
  const project = page.getByRole("combobox", { name: "Project" });
  await expect.element(project).toHaveTextContent("Personal drafts · Local");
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

  await expect.element(screen.getByText("2 items")).toBeVisible();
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

  await expect.element(screen.getByText("1 item")).toBeVisible();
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
  await expect.element(screen.getByText("1 item")).toBeVisible();
  await expect.element(screen.getByText("expenses")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Sort and filter" }));
  await userEvent.click(page.getByRole("menuitem", { name: /Clear filters/ }));
  await expect.element(screen.getByText("2 items")).toBeVisible();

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

  await expect.element(screen.getByText("1 item")).toBeVisible();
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
  await expect.element(screen.getByText("5 items")).toBeVisible();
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
      const loadedImage = document.querySelector<HTMLImageElement>(
        'img[src^="data:image/svg+xml"]',
      );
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
  const returnedImg = document.querySelector<HTMLImageElement>('img[src^="data:image/svg+xml"]');
  expect(returnedImg).not.toBeNull();
  expect(returnedImg?.classList.contains("invisible")).toBe(false);
  expect(document.querySelector(".animate-pulse")).toBeNull();
  await expect.element(returnVisit.getByText("Design preview")).toBeVisible();
});
