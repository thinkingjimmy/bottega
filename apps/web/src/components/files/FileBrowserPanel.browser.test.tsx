import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectEntry } from "@t3tools/contracts/project";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { COMPOSER_MENTION_DRAG_TYPE } from "~/components/chat/composerMentionDrag";
import { isMacPlatform } from "~/lib/utils";
import { render } from "../../../test/render";
import FileBrowserPanel from "./FileBrowserPanel";
// bottega: Exercise both the first visit and an existing layout preference.
import { startWorkspaceFocusIn, workspaceAreaProps } from "~/lib/workspaceFocus";
import { FILE_VIEW_KEY } from "~/bottega/files/useFileNavigation";
import "~/index.css";

const entries: readonly ProjectEntry[] = [
  { path: "src", kind: "directory" },
  { path: "README.md", kind: "file" },
];
const loadingDirectories: ReadonlySet<string> = new Set();
const directory: {
  // bottega: Folder layouts use the same per-directory listings as the tree.
  directories: ReadonlyMap<string, readonly ProjectEntry[]>;
  needsDetails: (path: string) => boolean;
  entries: readonly ProjectEntry[];
  load: (directoryPath: string) => Promise<void>;
  refresh: () => void;
  revalidate: (directoryPath: string) => void;
  ready: boolean;
  error: null;
  isPending: boolean;
  loadingDirectories: ReadonlySet<string>;
} = {
  entries,
  // bottega: Partition the fixture by immediate parent for folder navigation.
  needsDetails: () => false,
  get directories() {
    const result = new Map<string, ProjectEntry[]>([["", []]]);
    for (const entry of this.entries) {
      const parent = entry.path.slice(0, Math.max(0, entry.path.lastIndexOf("/")));
      if (!result.has(parent)) result.set(parent, []);
      result.get(parent)!.push(entry);
      if (entry.kind === "directory" && !result.has(entry.path)) result.set(entry.path, []);
    }
    return result;
  },
  load: () => Promise.resolve(),
  refresh: () => {},
  revalidate: () => {},
  ready: true,
  error: null,
  isPending: false,
  loadingDirectories,
};
const pathSearch = {
  get entries(): readonly ProjectEntry[] {
    return [];
  },
  isPending: false,
  error: null,
  truncated: false,
  refresh: () => {},
};

vi.mock("./useDirectoryEntries", () => ({ useDirectoryEntries: () => directory }));
vi.mock("~/state/queries", () => ({ useProjectPathSearch: () => pathSearch }));
vi.mock("~/fileContextMenu", () => ({
  useFileContextMenu: () => ({ buildItems: () => [], activate: () => Promise.resolve() }),
}));
const downloadFile = vi.fn();
vi.mock("./useFileDownload", () => ({ useFileDownload: () => downloadFile }));
const contextMenuChoice = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("~/localApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/localApi")>();
  return {
    ...actual,
    readLocalApi: () =>
      contextMenuChoice.value === null
        ? actual.readLocalApi()
        : ({ contextMenu: { show: async () => contextMenuChoice.value } } as never),
  };
});
vi.mock("~/hooks/useWorkspaceMutationRefresh", () => ({ useWorkspaceMutationRefresh: () => {} }));

function findTreeRow(path: string): HTMLElement | null {
  for (const host of document.querySelectorAll("*")) {
    const row = host.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
    if (row) return row;
  }
  return null;
}

function withDirectoryListing(listing: readonly ProjectEntry[]): Disposable {
  directory.entries = listing;
  return {
    [Symbol.dispose]: () => {
      directory.entries = entries;
      directory.ready = true;
    },
  };
}

function chooseContextMenuItem(id: string): Disposable {
  contextMenuChoice.value = id;
  return { [Symbol.dispose]: () => (contextMenuChoice.value = null) };
}

function openContextMenu(row: HTMLElement) {
  row.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: 10,
      clientY: 10,
    }),
  );
}

// bottega: A test must not leave a chosen layout for the next panel.
function withView(view?: string): Disposable {
  const previous = localStorage.getItem(FILE_VIEW_KEY);
  if (view) localStorage.setItem(FILE_VIEW_KEY, JSON.stringify(view));
  else localStorage.removeItem(FILE_VIEW_KEY);
  return {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(FILE_VIEW_KEY);
      else localStorage.setItem(FILE_VIEW_KEY, previous);
    },
  };
}

// bottega: Search expands inline in the shared toolbar.
async function openFileSearch() {
  await page.getByRole("button", { name: "Search files" }).click();
  return page.getByRole("searchbox", { name: "Search repo files" });
}

describe("FileBrowserPanel", () => {
  // bottega: Resize the actual pane, leaving the window at the same width throughout.
  it("keeps the current file through all layouts and restores the last choice on reopen", async () => {
    using _view = withView();
    using _listing = withDirectoryListing([
      ...entries,
      { path: "src/components", kind: "directory" },
      { path: "src/main.ts", kind: "file" },
    ]);
    const onOpenFile = vi.fn();
    const panel = (width: number, key = "first") => (
      <div className="flex h-96" style={{ width }}>
        <FileBrowserPanel
          key={key}
          environmentId={EnvironmentId.make("env-views")}
          cwd="/repo"
          projectName="repo"
          selectedPath={null}
          selectedPathRevealId={0}
          onOpenFile={onOpenFile}
          workspaceMutationId={null}
        />
      </div>
    );
    await using screen = await render(panel(620));
    const button = (name: string) => screen.getByRole("button", { name, exact: true });
    const file = screen.getByRole("option", { name: "main.ts" });
    await expect.element(button("Column view")).toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("option", { name: "src" }).click();
    await expect.element(screen.getByRole("listbox", { name: "repo" })).toBeVisible();
    await file.click();
    await expect.element(button("Open file")).toBeVisible();
    await button("List view").click();
    await expect.element(file).toHaveAttribute("aria-selected", "true");
    await screen.rerender(panel(459));
    await button("File view").click();
    await expect
      .element(page.getByRole("menuitemradio", { name: "List view" }))
      .toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitemradio", { name: "Tree view" }).click();
    await vi.waitFor(() =>
      expect(findTreeRow("src/main.ts")?.getAttribute("aria-selected")).toBe("true"),
    );
    await screen.rerender(panel(460));
    await button("Icon view").click();
    await expect.element(file).toHaveAttribute("aria-selected", "true");
    expect(onOpenFile).not.toHaveBeenCalled();
    await button("Back").click();
    await expect.element(file).not.toBeInTheDocument();
    await button("Forward").click();
    await expect.element(file).toHaveAttribute("aria-selected", "true");
    await button("Tree view").click();
    await screen.getByRole("treeitem", { name: "src", exact: true }).click();
    await button("Column view").click();
    await expect.element(file).toHaveAttribute("aria-selected", "false");
    await expect.element(button("Open file")).not.toBeInTheDocument();
    await button("Icon view").click();
    await screen.rerender(panel(460, "second"));
    await expect.element(button("Icon view")).toHaveAttribute("aria-pressed", "true");
    await expect.element(screen.getByRole("option", { name: "src" })).toBeVisible();
    await button("Tree view").click();
    await screen.getByRole("treeitem", { name: "src", exact: true }).click();
    await button("List view").click();
    await expect.element(file).toBeVisible();
    await expect.element(screen.getByRole("option", { name: "README.md" })).not.toBeInTheDocument();
  });

  // bottega: A result clicked in the tree must keep its search until a different reveal arrives.
  it("follows the root breadcrumb and a new folder reveal during a search", async () => {
    using _view = withView();
    using _listing = withDirectoryListing([...entries, { path: "src/main.ts", kind: "file" }]);
    const onOpenFile = vi.fn();
    const panel = (path: string | null, id: number) => (
      <div className="flex h-96 w-[620px]">
        <FileBrowserPanel
          environmentId={EnvironmentId.make("env-reveal-search")}
          cwd="/repo"
          projectName="repo"
          selectedPath={path}
          selectedPathRevealId={id}
          onOpenFile={onOpenFile}
          workspaceMutationId={null}
        />
      </div>
    );
    await using screen = await render(panel("src/main.ts", 1));
    const folder = screen.getByRole("listbox", { name: "src" });
    await expect.element(folder).toBeVisible();
    await screen.rerender(panel(null, 0));
    await expect.element(folder).not.toBeInTheDocument();
    await expect.element(screen.getByRole("option", { name: "README.md" })).toBeVisible();
    const search = await openFileSearch();
    await userEvent.fill(search, "README");
    await screen.getByRole("treeitem", { name: "README.md" }).click();
    await screen.rerender(panel("README.md", 2));
    await expect.element(search).toHaveValue("README");
    await screen.rerender(panel("src", 3));
    await expect.element(folder).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Search files" })).toBeVisible();

    await screen.rerender(panel(null, 0));
    await screen.getByRole("button", { name: "Tree view" }).click();
    await userEvent.fill(await openFileSearch(), "main");
    const src = screen.getByRole("treeitem", { name: "src", exact: true });
    await expect.element(src).toHaveAttribute("aria-expanded", "true");
    await src.click();
    await expect.element(src).toHaveAttribute("aria-expanded", "false");
    await screen.rerender(panel("src", 4));
    await expect.element(screen.getByRole("button", { name: "Search files" })).toBeVisible();
    await expect.element(src).toHaveAttribute("aria-expanded", "true");

    const readme = screen.getByRole("treeitem", { name: "README.md" });
    await expect.element(src).toHaveAttribute("aria-selected", "true");
    await readme.click({ modifiers: ["ControlOrMeta"] });
    await expect.element(readme).toHaveAttribute("aria-selected", "true");
    await expect.element(src).toHaveAttribute("aria-selected", "true");
    onOpenFile.mockClear();
    await screen.rerender(panel(null, 0));
    expect(onOpenFile).not.toHaveBeenCalled();
    await expect.element(readme).not.toHaveAttribute("aria-selected", "true");
  });

  // bottega: A file revealed from chat can start far outside the virtual window.
  it("reveals a distant file and keeps it visible when the icon grid changes stride", async () => {
    using _view = withView("icons");
    using _listing = withDirectoryListing([
      ...entries,
      ...Array.from({ length: 900 }, (_, index): ProjectEntry => ({
        path: `src/part-${index}.ts`,
        kind: "file",
      })),
    ]);
    const onOpenFile = vi.fn();
    const panel = (width: number, revealId = 1) => (
      <div className="flex h-[760px]" style={{ width }}>
        <FileBrowserPanel
          environmentId={EnvironmentId.make("env-reveal")}
          cwd="/repo"
          projectName="repo"
          selectedPath="src/part-800.ts"
          selectedPathRevealId={revealId}
          onOpenFile={onOpenFile}
          workspaceMutationId={null}
        />
      </div>
    );
    await using screen = await render(panel(620));
    const file = screen.getByRole("option", { name: "part-800.ts" });
    await expect.element(file).toBeInViewport();
    await screen.rerender(panel(230));
    await expect.element(file).toBeInViewport();
    const rows = screen.getByRole("listbox", { name: "src" });
    rows.element().scrollTop = 0;
    await expect.element(file).not.toBeInTheDocument();
    await screen.rerender(panel(230, 2));
    await expect.element(file).toBeInViewport();
    rows.element().focus();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith("src/part-802.ts", "kept");

    const root = document.documentElement;
    const previous = root.style.fontSize;
    using _font = {
      [Symbol.dispose]: () => {
        root.style.fontSize = previous;
      },
    };
    root.style.fontSize = "12px";
    await screen.rerender(panel(640, 2));
    await screen.getByRole("button", { name: "List view" }).click();
    rows.element().focus();
    await userEvent.keyboard("{End}");
    await expect.element(screen.getByRole("option", { name: "part-899.ts" })).toBeInViewport();
  });

  // bottega: The same file actions must work outside Pierre and keep literal tilde paths relative.
  it("opens, drags and downloads from a narrow column without confusing a folder with home", async () => {
    using _view = withView();
    using _listing = withDirectoryListing([
      { path: "~", kind: "directory" },
      { path: "~/report.pdf", kind: "file" },
    ]);
    using _focus = { [Symbol.dispose]: startWorkspaceFocusIn(document) };
    using _choice = chooseContextMenuItem("download");
    const onOpenFile = vi.fn();
    downloadFile.mockClear();
    await using screen = await render(
      <div className="flex h-96 w-64" {...workspaceAreaProps("panel", 1)}>
        <button data-file-content-focus>Editor</button>
        <FileBrowserPanel
          environmentId={EnvironmentId.make("env-narrow-files")}
          cwd="/repo"
          projectName="repo"
          selectedPath={null}
          selectedPathRevealId={0}
          onOpenFile={onOpenFile}
          workspaceMutationId={null}
        />
      </div>,
    );
    await screen.getByRole("option", { name: "~" }).click();
    const row = screen.getByRole("option", { name: "report.pdf" });
    await expect.element(row).toBeVisible();
    const dataTransfer = new DataTransfer();
    row.element().dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
    expect(dataTransfer.getData(COMPOSER_MENTION_DRAG_TYPE)).toContain("~/report.pdf");
    row.element().dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
    openContextMenu(row.element() as HTMLElement);
    await vi.waitFor(() => expect(downloadFile).toHaveBeenCalledWith("/repo", "./~/report.pdf"));
    expect(onOpenFile).not.toHaveBeenCalled();
    await row.click();
    expect(onOpenFile).toHaveBeenCalledWith("./~/report.pdf", "preview");
    const editor = screen.getByRole("button", { name: "Editor" });
    await expect.element(editor).toHaveFocus();
    screen.getByRole("listbox", { name: "~" }).element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(editor).toHaveFocus();
  });

  it("dragging a file row carries a composer mention without opening it, and dragend releases it", async () => {
    // bottega: This case exercises Pierre's drag selection behavior.
    using _view = withView("tree");
    const onOpenFile = vi.fn();
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={onOpenFile}
        workspaceMutationId={null}
      />,
    );
    await vi.waitFor(() => expect(findTreeRow("README.md")).not.toBeNull());
    const row = findTreeRow("README.md")!;

    const dataTransfer = new DataTransfer();
    row.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, cancelable: true, composed: true, dataTransfer }),
    );
    // The tree selects the row the drag picked up; mid-drag that must not open it.
    row.click();
    await vi.waitFor(() => expect(row.getAttribute("aria-selected")).toBe("true"));

    expect(dataTransfer.getData(COMPOSER_MENTION_DRAG_TYPE)).toContain("README.md");
    expect(onOpenFile).not.toHaveBeenCalled();

    row.dispatchEvent(new DragEvent("dragend", { bubbles: true, composed: true, dataTransfer }));
    await vi.waitFor(() => expect(row.getAttribute("aria-selected")).not.toBe("true"));

    row.click();
    await vi.waitFor(() => expect(onOpenFile).toHaveBeenCalledTimes(1));

    // The selection stays put, so reopening the selected file must not depend on a selection change.
    row.click();
    await vi.waitFor(() => expect(onOpenFile).toHaveBeenCalledTimes(2));
  });

  it("opens a file under a folder literally named ~ as a workspace-relative path", async () => {
    using _listing = withDirectoryListing([
      { path: "~", kind: "directory" },
      { path: "~/notes.txt", kind: "file" },
    ]);
    const onOpenFile = vi.fn();
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files-tilde")}
        cwd="/repo-tilde"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={onOpenFile}
        workspaceMutationId={null}
      />,
    );
    // bottega: Open the shared search field before entering a query.
    const search = await openFileSearch();
    await userEvent.type(search, "notes");
    await vi.waitFor(() => expect(findTreeRow("~/notes.txt")).not.toBeNull());
    findTreeRow("~/notes.txt")!.click();

    await vi.waitFor(() => expect(onOpenFile).toHaveBeenCalledWith("./~/notes.txt", "preview"));
  });

  it("Cmd/Ctrl+F focuses the file search on a non-Latin keyboard layout", async () => {
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo-find-shortcut-layout"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />,
    );
    const refresh = page.getByRole("button", { name: "Refresh workspace files" });
    await expect.element(refresh).toBeVisible();
    refresh.element().focus();

    const isMac = isMacPlatform(navigator.platform);
    // A Russian layout's physical F key reports "а".
    refresh.element().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "а",
        code: "KeyF",
        metaKey: isMac,
        ctrlKey: !isMac,
        bubbles: true,
        cancelable: true,
      }),
    );

    await expect.element(page.getByRole("searchbox", { name: "Search repo files" })).toHaveFocus();
  });

  it("downloads a file under a folder literally named ~ as a workspace-relative path", async () => {
    using _listing = withDirectoryListing([
      { path: "~", kind: "directory" },
      { path: "~/notes.txt", kind: "file" },
      { path: "README.md", kind: "file" },
    ]);
    using _choice = chooseContextMenuItem("download");
    downloadFile.mockClear();
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files-tilde-download")}
        cwd="/repo-tilde"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />,
    );
    // bottega: Open the shared search field before entering a query.
    const search = await openFileSearch();
    await userEvent.type(search, "notes");
    await vi.waitFor(() => expect(findTreeRow("~/notes.txt")).not.toBeNull());
    openContextMenu(findTreeRow("~/notes.txt")!);
    await vi.waitFor(() =>
      expect(downloadFile).toHaveBeenCalledWith("/repo-tilde", "./~/notes.txt"),
    );

    await userEvent.fill(search, "README");
    await vi.waitFor(() => expect(findTreeRow("README.md")).not.toBeNull());
    openContextMenu(findTreeRow("README.md")!);
    await vi.waitFor(() => expect(downloadFile).toHaveBeenCalledWith("/repo-tilde", "README.md"));
  });

  it("search keeps typed spaces and casing while filtering", async () => {
    using _listing = withDirectoryListing([...entries, { path: "my notes.md", kind: "file" }]);
    await using _screen = await render(
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo-search-spaces"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />,
    );
    // bottega: Open the shared search field before entering a query.
    const search = await openFileSearch();
    await userEvent.type(search, "My notes");

    await expect.element(search).toHaveValue("My notes");
    await vi.waitFor(() => {
      expect(findTreeRow("my notes.md")).not.toBeNull();
      expect(findTreeRow("README.md")).toBeNull();
    });
  });

  it("lists a folder opened during search, with its unlisted ancestors and only child", async () => {
    const renderPanel = () => (
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo-open-in-search"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />
    );
    using _listing = withDirectoryListing([{ path: "packages", kind: "directory" }]);
    using load = vi.spyOn(directory, "load");
    using _search = vi
      .spyOn(pathSearch, "entries", "get")
      .mockReturnValue([{ path: "packages/app/dist", kind: "directory", ignored: true }]);
    await using screen = await render(renderPanel());
    // bottega: Open the shared search field before entering a query.
    const search = await openFileSearch();
    await userEvent.fill(search, "dist");
    const folder = "packages/app/dist/";
    await vi.waitFor(() => expect(findTreeRow(folder)?.ariaExpanded).toBe("true"));
    findTreeRow(folder)!.click();
    await vi.waitFor(() => expect(findTreeRow(folder)?.ariaExpanded).toBe("false"));
    expect(load).not.toHaveBeenCalled();

    findTreeRow(folder)!.click();
    await vi.waitFor(() =>
      expect(load.mock.calls.map(([path]) => path)).toEqual(
        expect.arrayContaining(["packages", "packages/app", "packages/app/dist"]),
      ),
    );

    directory.entries = [
      { path: "packages", kind: "directory" },
      { path: "packages/app", kind: "directory" },
      { path: "packages/app/dist", kind: "directory", ignored: true },
      { path: "packages/app/dist/assets", kind: "directory", ignored: true },
    ];
    await screen.rerender(renderPanel());
    await vi.waitFor(() => expect(load).toHaveBeenCalledWith("packages/app/dist/assets"));
    await expect.element(search).toHaveValue("dist");
  });

  it("keeps an open search accurate when a very large folder listing arrives", async () => {
    const renderPanel = () => (
      <FileBrowserPanel
        environmentId={EnvironmentId.make("env-files")}
        cwd="/repo-large-folder-3"
        projectName="repo"
        selectedPath={null}
        selectedPathRevealId={0}
        onOpenFile={() => {}}
        workspaceMutationId={null}
      />
    );
    using _listing = withDirectoryListing([
      ...entries,
      { path: "lib", kind: "directory" },
      { path: "lib/generated-existing.ts", kind: "file" },
    ]);
    await using screen = await render(renderPanel());
    // bottega: Open the shared search field before entering a query.
    const search = await openFileSearch();
    await userEvent.fill(search, "generated-");
    await vi.waitFor(() => expect(findTreeRow("lib/generated-existing.ts")).not.toBeNull());

    directory.entries = [
      ...directory.entries,
      ...Array.from({ length: 2_000 }, (_, index): ProjectEntry => {
        const name = String((index * 7_919) % 2_000).padStart(4, "0");
        return { path: `src/generated-${name}.ts`, kind: "file" };
      }),
    ];
    await screen.rerender(renderPanel());

    await vi.waitFor(() => expect(findTreeRow("src/generated-0000.ts")).not.toBeNull());
    expect(findTreeRow("lib/generated-existing.ts")).not.toBeNull();
    await expect.element(search).toHaveValue("generated-");
  });
});
