/**
 * [INPUT]: SpacePage rendered with mocked Space catalog items, project options, and RPC handlers.
 * [OUTPUT]: Checks creation tiles, Create Base dialog, unified Sort & Filter popover, and Delete + Undo toast.
 * [POS]: Browser coverage for the Space (/apps/space) creation workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { BOTTEGA_BASE_APP_ID, EnvironmentId, OpenArtifactId, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { ToastProvider } from "../../components/ui/toast";
import { SpacePage } from "./SpacePage";
import type { SpaceItem } from "./spaceFeed.logic";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  runAppCommand: vi.fn(),
  handleNewThread: vi.fn(),
  openScratchProject: vi.fn(),
  items: [] as SpaceItem[],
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
    ],
  };
});

vi.mock("../../state/environments", async () => {
  const actual = await vi.importActual<typeof import("../../state/environments")>(
    "../../state/environments",
  );
  return {
    ...actual,
    useEnvironmentHttpBaseUrl: () => null,
    useEnvironments: () => ({
      environments: [{ environmentId: "env-1", label: "Local" }],
    }),
  };
});

vi.mock("../../hooks/useHandleNewThread", () => ({
  useHandleNewThread: () => ({
    defaultProjectRef: null,
    handleNewThread: mocks.handleNewThread,
  }),
}));

vi.mock("../../hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    openScratchProject: mocks.openScratchProject,
    scratchEnvironmentId: () => "env-1",
  }),
}));

vi.mock("./useSpaceCatalog", () => ({
  useSpaceCatalog: () => ({
    items: mocks.items,
    multiEnvironment: false,
    pending: false,
    failed: false,
    connected: true,
  }),
  recordBaseTableOpened: vi.fn(),
}));

vi.mock("../apps/appRpc", async () => {
  const { Atom } = await import("effect/reactivity");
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

function SpaceHarness() {
  return (
    <ToastProvider>
      <SidebarProvider defaultOpen>
        <SpacePage />
      </SidebarProvider>
    </ToastProvider>
  );
}

it("renders creation tiles, creates Base & artifacts, filters, and restores via Undo toast", async () => {
  await page.viewport(1280, 800);
  mocks.items = sampleItems;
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

  await using screen = await render(<SpaceHarness />);

  // Pure title and all 9 creation tiles (Base + 8 Open Artifact types).
  await expect.element(screen.getByRole("heading", { name: "Space", level: 1 })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Base" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Design" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Slides" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Motion" })).toBeVisible();

  // Both items appear in the aggregated feed with plural count.
  await expect.element(screen.getByText("2 items")).toBeVisible();
  await expect.element(screen.getByText("expenses")).toBeVisible();
  await expect.element(screen.getByText("Q4 Launch Deck").first()).toBeVisible();

  // Clicking Base opens the minimal blank-table dialog and submits to createBlankTable.
  await userEvent.click(screen.getByRole("button", { name: "Base" }));
  await expect.element(page.getByRole("heading", { name: "New Base table" })).toBeVisible();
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

  // Unified Sort & filter popover fits within 1280x800 without bottom clipping, filters by Pinned only, and renders singular "1 item".
  await userEvent.click(screen.getByRole("button", { name: "Sort and filter" }));
  const pinnedOnlyButton = page.getByRole("button", { name: "Pinned only" });
  const clearFiltersButton = page.getByRole("button", { name: "Clear filters" });
  await expect.element(pinnedOnlyButton).toBeVisible();
  await expect.element(clearFiltersButton).toBeVisible();
  const clearRect = (await clearFiltersButton.element()).getBoundingClientRect();
  expect(clearRect.bottom).toBeLessThanOrEqual(800);
  await userEvent.click(pinnedOnlyButton);
  await userEvent.click(page.getByRole("button", { name: "Close" }));

  await expect.element(screen.getByText("1 item")).toBeVisible();
  await expect.element(screen.getByText("expenses")).toBeVisible();
  await expect.element(screen.getByText("Q4 Launch Deck")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Clear" }));
  await expect.element(screen.getByText("Q4 Launch Deck").first()).toBeVisible();

  // Clicking an Open Artifact creation tile creates a blank artifact and navigates with from=space.
  await userEvent.click(
    screen.getByRole("region", { name: "New" }).getByRole("button", { name: "Slides" }),
  );
  await vi.waitFor(() => {
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/apps/space/artifact/$artifactId",
        params: { artifactId: "art-new" },
        search: expect.objectContaining({ from: "space" }),
      }),
    );
  });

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
