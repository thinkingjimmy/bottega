/**
 * [INPUT]: Base TableView, RecordViews, KanbanView, RowDetails, and a stubbed Bottega SDK with project file capabilities.
 * [OUTPUT]: Verifies Project File chip rendering, click-to-open, missing-file error feedback, search-assisted editing, validation, and capability degradation.
 * [POS]: Browser coverage for the Base Project File field across views and editors.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, stubGlobal } from "../../../../web/test/render";
import type { BaseColumn, BaseRow } from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { BaseLocaleProvider, initBaseLocale } from "../i18n/translate";
import "../../base.css";

const baseColumn = (
  overrides: Partial<BaseColumn> & Pick<BaseColumn, "id" | "name">,
): BaseColumn => ({
  type: "text",
  sqlType: "TEXT",
  notNull: false,
  primaryKey: false,
  hidden: false,
  options: [],
  ...overrides,
});

it("renders Project File chips across Table, List, Kanban, and RowDetails, opens files, surfaces errors, edits with search, and degrades cleanly without capability", async () => {
  const noop = () => {};
  const openedPaths: string[] = [];
  const rows = [
    {
      id: 1,
      title: "Find Clean Domain",
      skill_path: ".agents/skills/find-clean-domain/SKILL.md",
      status: "ready",
      __base_storage: "ittt",
    },
    {
      id: 2,
      title: "Missing Script",
      skill_path: "scripts/missing.ts",
      status: "ready",
      __base_storage: "ittt",
    },
  ];
  let pendingSupersededOpen:
    | ReturnType<typeof Promise.withResolvers<{ status: "opened" | "unavailable" }>>
    | undefined;
  const openProjectFile = vi.fn(async ({ path }: { path: string }) => {
    openedPaths.push(path);
    if (pendingSupersededOpen && path === "scripts/missing.ts") {
      const deferred = pendingSupersededOpen;
      pendingSupersededOpen = undefined;
      return deferred.promise;
    }
    if (path === "scripts/missing.ts") return { status: "not_found" as const };
    return { status: "opened" as const };
  });
  let pendingSecondSearch:
    | ReturnType<
        typeof Promise.withResolvers<{
          entries: Array<{ path: string; parentPath: string }>;
          truncated: boolean;
        }>
      >
    | undefined;
  const searchProjectFiles = vi.fn(async ({ query }: { query: string }) => {
    if (query === "docs/brand-new.md") {
      pendingSecondSearch = Promise.withResolvers();
      return pendingSecondSearch.promise;
    }
    return {
      entries: [
        {
          path: ".agents/skills/find-clean-domain/SKILL.md",
          parentPath: ".agents/skills/find-clean-domain",
        },
        { path: "docs/storyboard.md", parentPath: "docs" },
      ].filter((entry) => entry.path.toLowerCase().includes(query.toLowerCase())),
      truncated: false,
    };
  });
  const capabilityListeners = new Set<() => void>();

  const bottegaMock = {
    db: {
      query: async (sql: string) =>
        sql.includes("GROUP BY")
          ? {
              rows: [
                {
                  value: "ready",
                  storage: "text",
                  total: rows.length,
                  position: 0,
                  group_count: 1,
                },
              ],
              hasMore: false,
            }
          : {
              rows,
              hasMore: false,
              tableVersion: "v1",
              recordIdentity: {
                tableId: "tbl-skills",
                tableEpoch: 0,
                rowRevisions: ["0:1", "0:2"],
              },
            },
      exec: async () => ({ changes: 1, lastInsertRowid: 1 }),
      updateRow: async (input: {
        key: readonly { column: string; storage: string; value: string | number }[];
        recordRevision: string;
        columns: readonly { column: string; next: { value: string | number | boolean | null } }[];
      }) => {
        const row = rows.find((item) => item.id === input.key[0]?.value);
        if (!row) return { status: "row_not_found" as const };
        for (const col of input.columns) {
          if (col.column === "skill_path") {
            row.skill_path = col.next.value === null ? "" : String(col.next.value);
          }
        }
        return {
          status: "updated" as const,
          committed: {
            key: input.key,
            recordRevision: input.recordRevision,
            cells: Object.fromEntries(
              input.columns.map((col) => [
                col.column,
                {
                  storage: col.next.value === null ? ("null" as const) : ("text" as const),
                  value: col.next.value,
                },
              ]),
            ),
          },
        };
      },
    },
    files: { url: () => "", accessExpiresAt: 4_000_000_000_000 },
    ui: {
      openProjectFile,
      searchProjectFiles,
    } as {
      openProjectFile?: typeof openProjectFile;
      searchProjectFiles?: typeof searchProjectFiles;
    },
    assets: { renew: async () => {} },
    on: (event: string, listener: () => void) => {
      if (event === "capabilitieschange") {
        capabilityListeners.add(listener);
        return () => capabilityListeners.delete(listener);
      }
      return () => {};
    },
  };
  const emitCapabilitiesChange = () => {
    for (const listener of capabilityListeners) listener();
  };
  using _sdk = stubGlobal("bottega", bottegaMock);

  const { TableView } = await import("../views/TableView");
  const { RecordViews } = await import("../views/RecordViews");
  const { KanbanView } = await import("../views/KanbanView");
  const { RowDetails } = await import("../editors/RowEditor");
  const { ProjectFileProvider, ProjectFileNoticeBanner } = await import("./ProjectFileContext");
  await initBaseLocale("en");

  const table: BaseTable = {
    name: "Skills",
    tableId: "tbl-skills",
    description: "Workspace skills",
    rowCount: rows.length,
    columns: [
      baseColumn({ id: "id", name: "ID", type: "number", sqlType: "INTEGER", primaryKey: true }),
      baseColumn({ id: "title", name: "Title" }),
      baseColumn({ id: "skill_path", name: "Skill file", type: "file" }),
      baseColumn({
        id: "status",
        name: "Status",
        type: "select",
        options: [{ value: "ready", label: "Ready", color: "green" }],
      }),
    ],
    views: [],
  };

  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "760px",
    height: "360px",
  });
  function StatefulTableHarness() {
    const [revision, setRevision] = useState(0);
    const revRef = useRef(0);
    return (
      <BaseLocaleProvider>
        <ProjectFileProvider>
          <ProjectFileNoticeBanner />
          <TableView
            table={table}
            revision={revision}
            view={{ kind: "table", id: "skills", name: "Skills", config: {} }}
            writable
            savingView={false}
            overlay={(items) => items}
            edit={noop}
            remove={noop}
            refresh={async () => {
              const next = revRef.current + 1;
              revRef.current = next;
              setRevision(next);
              return next;
            }}
            changeSort={noop}
            changeWidth={noop}
            changeCalculation={noop}
            columnActions={{
              writable: true,
              canWrite: true,
              editField: noop,
              changeStructure: noop,
              addColumn: noop,
            }}
          />
        </ProjectFileProvider>
      </BaseLocaleProvider>
    );
  }

  await using tableScreen = await render(<StatefulTableHarness />, { container });

  // Chip displays basename with full relative path metadata & tooltip; clicking opens file directly.
  const skillButton = tableScreen.getByRole("button", {
    name: "Open .agents/skills/find-clean-domain/SKILL.md",
  });
  await expect.element(skillButton).toBeVisible();
  expect(skillButton.element().textContent).toBe("SKILL.md");
  expect(skillButton.element().getAttribute("data-file-path")).toBe(
    ".agents/skills/find-clean-domain/SKILL.md",
  );
  await userEvent.hover(skillButton);
  await expect
    .element(page.getByRole("tooltip", { name: ".agents/skills/find-clean-domain/SKILL.md" }))
    .toBeVisible();
  await userEvent.click(skillButton);
  expect(openedPaths).toEqual([".agents/skills/find-clean-domain/SKILL.md"]);
  // Clicking the chip must not open the cell edit popover.
  expect(document.querySelector('[role="textbox"]')).toBeNull();

  // Clicking a missing file surfaces a friendly alert banner.
  const missingButton = tableScreen.getByRole("button", { name: "Open scripts/missing.ts" });
  await userEvent.click(missingButton);
  await expect
    .element(tableScreen.getByRole("alert"))
    .toHaveTextContent("File not found in project: scripts/missing.ts");

  // A superseded open returning "unavailable" after a newer file opens must not show a false error.
  pendingSupersededOpen = Promise.withResolvers();
  const staleOpen = pendingSupersededOpen;
  await userEvent.click(missingButton);
  await userEvent.click(skillButton);
  await expect.poll(() => openedPaths.filter((item) => item.endsWith("SKILL.md")).length).toBe(2);
  staleOpen.resolve({ status: "unavailable" });
  await expect.element(tableScreen.getByRole("alert")).not.toBeInTheDocument();

  // Editing via the cell's edit button opens the popover with search picker and validation.
  const editButtons = tableScreen.getByRole("button", { name: "Edit Skill file" });
  await userEvent.click(editButtons.nth(1));
  const pathInput = page.getByRole("textbox", { name: "Skill file" });
  await expect.element(pathInput).toBeVisible();
  await userEvent.fill(pathInput, "../escape.md");
  await expect
    .element(page.getByText("The file path must stay inside the project folder."))
    .toBeVisible();
  await userEvent.fill(pathInput, "storyboard");
  const suggestion = page.getByRole("option", { name: /storyboard\.md/ });
  await expect.element(suggestion).toBeVisible();

  // Pasting a new path while a second search is still pending must not substitute the stale result on Enter.
  await userEvent.fill(pathInput, "docs/brand-new.md");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => rows[1]?.skill_path).toBe("docs/brand-new.md");
  await expect.element(pathInput).not.toBeInTheDocument();
  pendingSecondSearch?.resolve({ entries: [], truncated: false });

  // Picking from search suggestions and saving persists the chosen workspace path.
  await userEvent.click(editButtons.nth(1));
  const reopenedInput = page.getByRole("textbox", { name: "Skill file" });
  await expect.element(reopenedInput).toBeVisible();
  await userEvent.fill(reopenedInput, "storyboard");
  const pickedSuggestion = page.getByRole("option", { name: /storyboard\.md/ });
  await expect.element(pickedSuggestion).toBeVisible();
  await userEvent.click(pickedSuggestion);
  await userEvent.click(page.getByRole("button", { name: "Save" }));
  await expect.poll(() => rows[1]?.skill_path).toBe("docs/storyboard.md");
  await expect.element(reopenedInput).not.toBeInTheDocument();

  // Clearing the input and pressing Enter preserves the empty value instead of selecting the first suggestion.
  await userEvent.click(editButtons.nth(1));
  const clearableInput = page.getByRole("textbox", { name: "Skill file" });
  await expect.element(clearableInput).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Clear file path" }));
  await expect.element(clearableInput).toHaveValue("");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => rows[1]?.skill_path).toBe("");
  await expect.element(clearableInput).not.toBeInTheDocument();
  rows[1]!.skill_path = "docs/storyboard.md";

  // List view renders clickable Project File chip.
  const listContainer = document.createElement("div");
  Object.assign(listContainer.style, { width: "480px", height: "280px" });
  await using listScreen = await render(
    <BaseLocaleProvider>
      <ProjectFileProvider>
        <RecordViews
          table={table}
          revision={0}
          view={{
            kind: "list",
            id: "list",
            name: "List",
            config: { title: "title", fields: ["skill_path"] },
          }}
          writable={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          changeSort={noop}
        />
      </ProjectFileProvider>
    </BaseLocaleProvider>,
    { container: listContainer },
  );
  const listChip = listScreen.getByRole("button", {
    name: "Open .agents/skills/find-clean-domain/SKILL.md",
  });
  await expect.element(listChip).toBeVisible();
  await userEvent.click(listChip);
  expect(openedPaths.at(-1)).toBe(".agents/skills/find-clean-domain/SKILL.md");

  // Gallery card renders clickable Project File chip without triggering card edit overlay.
  const galleryEdited: BaseRow[] = [];
  const galleryContainer = document.createElement("div");
  Object.assign(galleryContainer.style, { width: "480px", height: "320px" });
  await using galleryScreen = await render(
    <BaseLocaleProvider>
      <ProjectFileProvider>
        <RecordViews
          table={table}
          revision={0}
          view={{
            kind: "gallery",
            id: "gallery",
            name: "Gallery",
            config: { title: "title", coverMode: "none", fields: ["skill_path"] },
          }}
          writable
          overlay={(items) => items}
          edit={(row) => galleryEdited.push(row)}
          remove={noop}
          changeSort={noop}
        />
      </ProjectFileProvider>
    </BaseLocaleProvider>,
    { container: galleryContainer },
  );
  const galleryChip = galleryScreen.getByRole("button", {
    name: "Open .agents/skills/find-clean-domain/SKILL.md",
  });
  await expect.element(galleryChip).toBeVisible();
  await userEvent.click(galleryChip);
  expect(openedPaths.at(-1)).toBe(".agents/skills/find-clean-domain/SKILL.md");
  expect(galleryEdited).toHaveLength(0);

  // Kanban card renders clickable Project File chip above .board-card-open without opening row editor.
  const kanbanEdited: BaseRow[] = [];
  const kanbanContainer = document.createElement("div");
  Object.assign(kanbanContainer.style, { width: "480px", height: "320px" });
  await using kanbanScreen = await render(
    <BaseLocaleProvider>
      <ProjectFileProvider>
        <KanbanView
          table={table}
          revision={0}
          view={{
            kind: "kanban",
            id: "board",
            name: "Board",
            config: { groupBy: "status", cardTitle: "title", cardFields: ["skill_path"] },
          }}
          writable
          overlay={(items) => items}
          edit={(row) => kanbanEdited.push(row)}
          remove={noop}
          changeSort={noop}
          move={async () => {}}
          addCard={noop}
          updateOption={async () => {}}
          addGroupColumn={noop}
          configure={noop}
          refresh={async () => 1}
        />
      </ProjectFileProvider>
    </BaseLocaleProvider>,
    { container: kanbanContainer },
  );
  const kanbanChip = kanbanScreen.getByRole("button", {
    name: "Open .agents/skills/find-clean-domain/SKILL.md",
  });
  await expect.element(kanbanChip).toBeVisible();
  await userEvent.click(kanbanChip);
  expect(kanbanEdited).toHaveLength(0);

  // RowDetails shows both the clickable chip and the full relative path.
  {
    const detailRow: BaseRow = {
      id: "r1",
      key: null,
      values: {
        id: 1,
        title: "Find Clean Domain",
        skill_path: ".agents/skills/find-clean-domain/SKILL.md",
        status: "ready",
      },
      snapshot: [
        { column: "id", storage: "integer", value: 1 },
        { column: "title", storage: "text", value: "Find Clean Domain" },
        {
          column: "skill_path",
          storage: "text",
          value: ".agents/skills/find-clean-domain/SKILL.md",
        },
        { column: "status", storage: "text", value: "ready" },
      ],
    };
    await using _detailsScreen = await render(
      <BaseLocaleProvider>
        <ProjectFileProvider>
          <RowDetails row={detailRow} columns={table.columns} onClose={noop} />
        </ProjectFileProvider>
      </BaseLocaleProvider>,
    );
    await expect
      .element(
        page
          .getByLabelText("Record details")
          .getByText(".agents/skills/find-clean-domain/SKILL.md"),
      )
      .toBeVisible();
  }

  // Without openProjectFile capability, chip degrades to a non-interactive static element,
  // and becomes interactive live when a delayed capabilitieschange grant arrives after mount.
  delete bottegaMock.ui.openProjectFile;
  await using degradedScreen = await render(
    <BaseLocaleProvider>
      <ProjectFileProvider>
        <RecordViews
          table={table}
          revision={0}
          view={{
            kind: "list",
            id: "list-degraded",
            name: "List",
            config: { title: "title", fields: ["skill_path"] },
          }}
          writable={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          changeSort={noop}
        />
      </ProjectFileProvider>
    </BaseLocaleProvider>,
  );
  await expect
    .poll(
      () =>
        degradedScreen.container.querySelector('[data-project-file-chip][data-interactive="false"]')
          ?.textContent,
    )
    .toBe("SKILL.md");
  expect(degradedScreen.container.querySelector("button[data-project-file-chip]")).toBeNull();

  bottegaMock.ui.openProjectFile = openProjectFile;
  emitCapabilitiesChange();
  const upgradedChip = degradedScreen.getByRole("button", {
    name: "Open .agents/skills/find-clean-domain/SKILL.md",
  });
  await expect.element(upgradedChip).toBeVisible();
  await userEvent.click(upgradedChip);
  expect(openedPaths.at(-1)).toBe(".agents/skills/find-clean-domain/SKILL.md");
});
