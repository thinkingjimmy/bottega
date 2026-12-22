/**
 * [INPUT]: Base Gallery, ViewEditor, Kanban, RowDetails, and FieldEditor rendered in real Chromium with shared option colors, optional cover modes, and media attachments.
 * [OUTPUT]: Verifies Gallery three-state Lightbox cover preview, optional cover modes (attachment/text/none) with empty-cover collapse, ViewEditor creation without attachment columns, Kanban independent cover button preserving card edit, RowDetails pre-wrap/pills/thumbnails, and FieldEditor color edits syncing across Table and Gallery.
 * [POS]: Browser coverage for cross-view rich media previews, optional gallery covers, and shared nine-tone option pills.
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../base.css";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, stubGlobal } from "../../../../web/test/render";
import { TooltipProvider } from "../../components/overlays/tooltip";
import type {
  Attachment,
  BaseColumn,
  BaseRow,
  SqlRow,
  SqlValue,
} from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { BaseLocaleProvider, initBaseLocale } from "../i18n/translate";

const tinyPngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const audioAtt = {
  id: `${"1".repeat(64)}.mp3`,
  name: "intro.mp3",
  type: "audio/mpeg",
  size: 12_000,
};
const imageAtt = {
  id: `${"2".repeat(64)}.png`,
  name: "cover.png",
  type: "image/png",
  size: 8_192,
};
const videoAtt = {
  id: `${"3".repeat(64)}.mp4`,
  name: "teaser.mp4",
  type: "video/mp4",
  size: 95_000,
};

const baseColumn = (overrides: Partial<BaseColumn> & { id: string; name: string }): BaseColumn => ({
  type: "text",
  sqlType: "TEXT",
  notNull: false,
  primaryKey: false,
  hidden: false,
  options: [],
  ...overrides,
});

it("opens Lightbox from Gallery covers in desktop writable, mobile writable, and read-only modes while rendering colored pills", async () => {
  const rows = [
    {
      id: 1,
      title: "First card",
      media: JSON.stringify([audioAtt, imageAtt]),
      status: "ready",
      tags: JSON.stringify(["featured"]),
      __base_storage: "itttt",
    },
    {
      id: 2,
      title: "Audio only card",
      media: JSON.stringify([audioAtt]),
      status: "draft",
      tags: JSON.stringify([]),
      __base_storage: "itttt",
    },
  ];

  const mockQuery = async <Row extends SqlRow>() => ({
    rows: rows as unknown as Row[],
    hasMore: false,
    tableVersion: "v1",
    recordIdentity: {
      tableId: "tbl-gallery",
      tableEpoch: 0,
      rowRevisions: rows.map((r) => `0:${r.id}`),
    },
  });

  using _sdk = stubGlobal("bottega", {
    db: {
      tables: async () => [
        { name: "_base_fields", description: "", columns: [], rowCount: 0 },
        { name: "_base_views", description: "", columns: [], rowCount: 0 },
      ],
      query: mockQuery,
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    files: {
      url: (id: string) =>
        id.endsWith(".png") ? tinyPngDataUrl : `data:application/octet-stream;base64,`,
      accessExpiresAt: 4_000_000_000_000,
    },
    ui: {
      downloadAttachment: async () => ({ status: "started" as const }),
    },
    assets: { renew: async () => {} },
    on: () => () => {},
  });

  const { RecordViews } = await import("./RecordViews");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);

  const table: BaseTable = {
    name: "GalleryItems",
    tableId: "tbl-gallery",
    description: "Gallery items",
    rowCount: rows.length,
    columns: [
      baseColumn({ id: "id", name: "ID", type: "number", sqlType: "INTEGER", primaryKey: true }),
      baseColumn({ id: "title", name: "Title" }),
      baseColumn({ id: "media", name: "Media", type: "attachment" }),
      baseColumn({
        id: "status",
        name: "Status",
        type: "select",
        options: [
          { value: "ready", label: "Ready", color: "green" },
          { value: "draft", label: "Draft", color: "amber" },
        ],
      }),
      baseColumn({
        id: "tags",
        name: "Tags",
        type: "multiselect",
        options: [{ value: "featured", label: "Featured", color: "pink" }],
      }),
    ],
    views: [],
  };

  const view = {
    kind: "gallery" as const,
    id: "gal",
    name: "Gallery",
    config: { title: "title", image: "media", fields: ["status", "tags"] },
  };
  const noop = () => {};

  for (const mode of [
    { label: "desktop-writable", mobile: false, writable: true },
    { label: "mobile-writable", mobile: true, writable: true },
    { label: "read-only", mobile: false, writable: false },
  ]) {
    const editedRows: BaseRow[] = [];
    await using screen = await render(
      <BaseLocaleProvider>
        <RecordViews
          table={table}
          revision={1}
          view={view}
          writable={mode.writable}
          mobile={mode.mobile}
          overlay={(items) => items}
          edit={(row) => editedRows.push(row)}
          remove={noop}
          changeSort={noop}
          refresh={async () => 1}
        />
      </BaseLocaleProvider>,
    );

    // Leading audio is skipped in favor of the image cover; audio-only falls back to audio card.
    const coverTrigger = screen.getByRole("button", { name: "Preview cover.png" });
    await expect.element(coverTrigger).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Preview intro.mp3" })).toBeVisible();

    // Colored pills render inside gallery RecordFields.
    expect(screen.container.querySelector('.tone-chip[data-tone="green"]')?.textContent).toBe(
      "Ready",
    );
    expect(screen.container.querySelector('.tone-chip[data-tone="pink"]')?.textContent).toBe(
      "Featured",
    );

    // Clicking the cover opens Lightbox directly without invoking row edit.
    await userEvent.click(coverTrigger);
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "cover.png" })).toBeVisible();
    expect(editedRows).toHaveLength(0);

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector('[data-slot="lightbox-content"]')).toBeNull();

    // Clicking edit action (or mobile title trigger) still edits the row when writable.
    if (mode.writable) {
      if (mode.mobile) {
        await userEvent.click(screen.getByRole("button", { name: "First card" }));
      } else {
        await userEvent.click(screen.getByRole("button", { name: "Edit row" }).first());
      }
      expect(editedRows).toHaveLength(1);
    }
  }
});

it("gives Kanban covers an independent Lightbox button without breaking card-body editing", async () => {
  const rows = [
    {
      id: 1,
      title: "Card One",
      status: "todo",
      media: JSON.stringify([audioAtt, imageAtt]),
      __base_storage: "ittt",
    },
    {
      id: 2,
      title: "Card Two",
      status: "done",
      media: JSON.stringify([videoAtt]),
      __base_storage: "ittt",
    },
  ];

  const mockQuery = async <Row extends SqlRow>(sql: string, params: SqlValue[] = []) => {
    if (sql.includes("GROUP BY")) {
      return {
        rows: [
          { value: "todo", storage: "text", total: 1, position: 0, group_count: 2 },
          { value: "done", storage: "text", total: 1, position: 1, group_count: 2 },
        ] as unknown as Row[],
        hasMore: false,
      };
    }
    const laneFilter = typeof params[0] === "string" ? params[0] : undefined;
    const matched = laneFilter ? rows.filter((entry) => entry.status === laneFilter) : rows;
    return {
      rows: matched as unknown as Row[],
      hasMore: false,
      tableVersion: "v1",
      recordIdentity: {
        tableId: "tbl-board",
        tableEpoch: 0,
        rowRevisions: matched.map((r) => `0:${r.id}`),
      },
    };
  };

  using _sdk = stubGlobal("bottega", {
    db: {
      tables: async () => [
        { name: "_base_fields", description: "", columns: [], rowCount: 0 },
        { name: "_base_views", description: "", columns: [], rowCount: 0 },
      ],
      query: mockQuery,
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    files: {
      url: (id: string) =>
        id.endsWith(".png") ? tinyPngDataUrl : `data:application/octet-stream;base64,`,
      accessExpiresAt: 4_000_000_000_000,
    },
    ui: { downloadAttachment: async () => ({ status: "started" as const }) },
    assets: { renew: async () => {} },
    on: () => () => {},
  });

  const { KanbanView } = await import("./KanbanView");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);

  const table: BaseTable = {
    name: "Board",
    tableId: "tbl-board",
    description: "Board",
    rowCount: rows.length,
    columns: [
      baseColumn({ id: "id", name: "ID", type: "number", sqlType: "INTEGER", primaryKey: true }),
      baseColumn({ id: "title", name: "Title" }),
      baseColumn({
        id: "status",
        name: "Status",
        type: "select",
        options: [
          { value: "todo", label: "To Do", color: "blue" },
          { value: "done", label: "Done", color: "green" },
        ],
      }),
      baseColumn({ id: "media", name: "Media", type: "attachment" }),
    ],
    views: [],
  };

  const edited: BaseRow[] = [];
  const noop = () => {};
  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    width: "640px",
    height: "480px",
  });

  await using screen = await render(
    <BaseLocaleProvider>
      <KanbanView
        table={table}
        revision={1}
        view={{
          kind: "kanban",
          id: "board",
          name: "Board",
          config: { groupBy: "status", cardTitle: "title" },
        }}
        writable
        overlay={(items) => items}
        edit={(row) => edited.push(row)}
        remove={noop}
        changeSort={noop}
        move={async () => {}}
        addCard={noop}
        updateOption={async () => {}}
        addGroupColumn={noop}
        configure={noop}
        refresh={async () => 1}
      />
    </BaseLocaleProvider>,
    { container },
  );

  const coverButton = screen.getByRole("button", { name: "Preview cover.png" });
  await expect.element(coverButton).toBeVisible();
  expect(coverButton.element().classList.contains("board-card-cover-preview")).toBe(true);
  await expect.element(screen.getByRole("button", { name: "Preview teaser.mp4" })).toBeVisible();

  // Clicking the center of the Move button (positioned over the cover top-right) opens Move, not Lightbox.
  const moveButton = screen.getByRole("button", { name: "Move to" }).first();
  await userEvent.click(moveButton);
  await expect.element(page.getByRole("heading", { name: "Move to" })).toBeVisible();
  expect(document.querySelector('[data-slot="lightbox-content"]')).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();

  await userEvent.click(coverButton);
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "cover.png" })).toBeVisible();
  expect(edited).toHaveLength(0);

  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector('[data-slot="lightbox-content"]')).toBeNull();

  // Clicking the lower card body below the cover hits .board-card-open and still opens row editing.
  const cardOpen = screen.getByRole("button", { name: "Card One" });
  const cardHeight = cardOpen.element().getBoundingClientRect().height;
  await userEvent.click(cardOpen, { position: { x: 24, y: Math.max(8, cardHeight - 16) } });
  expect(edited).toHaveLength(1);
});

it("renders colored pills, multiline text, and Lightbox thumbnails inside RowDetails", async () => {
  using _sdk = stubGlobal("bottega", {
    db: {
      query: async () => ({ rows: [], hasMore: false }),
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    files: {
      url: (id: string) =>
        id.endsWith(".png") ? tinyPngDataUrl : `data:application/octet-stream;base64,`,
      accessExpiresAt: 4_000_000_000_000,
    },
    ui: { downloadAttachment: async () => ({ status: "started" as const }) },
    assets: { renew: async () => {} },
    on: () => () => {},
  });

  const { RowDetails } = await import("../editors/RowEditor");
  await initBaseLocale("en");

  const columns: BaseColumn[] = [
    baseColumn({ id: "notes", name: "Notes" }),
    baseColumn({
      id: "status",
      name: "Status",
      type: "select",
      options: [{ value: "open", label: "Open", color: "teal" }],
    }),
    baseColumn({ id: "media", name: "Media", type: "attachment" }),
  ];
  const row: BaseRow = {
    id: "r1",
    key: null,
    values: {
      notes: "Paragraph one\nParagraph two",
      status: "open",
      media: JSON.stringify([imageAtt]),
    },
    snapshot: [
      { column: "notes", storage: "text", value: "Paragraph one\nParagraph two" },
      { column: "status", storage: "text", value: "open" },
      { column: "media", storage: "text", value: JSON.stringify([imageAtt]) },
    ],
  };

  let closedDetails = false;
  await using _screen = await render(
    <BaseLocaleProvider>
      <RowDetails
        row={row}
        columns={columns}
        onClose={() => {
          closedDetails = true;
        }}
      />
    </BaseLocaleProvider>,
  );

  await expect.element(page.getByText("Record details")).toBeVisible();
  expect(document.querySelector('.tone-chip[data-tone="teal"]')?.textContent).toBe("Open");
  const notesDd = document.querySelector<HTMLElement>(".record-details-fields dd")!;
  expect(window.getComputedStyle(notesDd).whiteSpace).toBe("pre-wrap");

  // Clicking attachment thumbnail inside RowDetails opens Lightbox on top; Escape closes only Lightbox.
  await userEvent.click(page.getByRole("button", { name: "Preview cover.png" }));
  await expect.element(page.getByRole("button", { name: "Download" })).toBeVisible();
  expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector('[data-slot="lightbox-content"]')).toBeNull();
  expect(closedDetails).toBe(false);
  await expect.element(page.getByText("Record details")).toBeVisible();
});

it("saves FieldEditor option color changes to _base_fields and syncs tones across Table and Gallery views", async () => {
  const rows = [
    {
      id: 1,
      title: "Item One",
      status: "open",
      media: JSON.stringify([imageAtt]),
      __base_storage: "ittt",
    },
  ];
  const savedOptionSnapshots: string[] = [];

  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    if (sql.includes("COUNT(*)")) {
      return { rows: [{ count: rows.length }] as unknown as Row[], hasMore: false };
    }
    if (sql.includes("matched_count")) {
      return {
        rows: [{ matched_count: rows.length, r0: 1, r1: 0, r2: 1 }] as unknown as Row[],
        hasMore: false,
      };
    }
    return {
      rows: rows as unknown as Row[],
      hasMore: false,
      tableVersion: "v1",
      recordIdentity: {
        tableId: "tbl-sync",
        tableEpoch: 0,
        rowRevisions: ["0:1"],
      },
    };
  };

  let statusOptions: Array<{ value: string; label: string; color?: string }> = [
    { value: "open", label: "Open", color: "blue" },
    { value: "done", label: "Done | Archived", color: "green" },
    { value: "constructor", label: "constructor" },
  ];
  let statusLabel: string | undefined;

  const mockExec = async (sql: string, params: SqlValue[] = []) => {
    if (sql.includes("_base_fields") && typeof params[3] === "string") {
      savedOptionSnapshots.push(params[3]);
      statusOptions = JSON.parse(params[3]) as typeof statusOptions;
      if (params.length >= 6) {
        statusLabel = typeof params[5] === "string" ? params[5] : undefined;
      }
    }
    return { changes: 1, lastInsertRowid: 0 };
  };

  using _sdk = stubGlobal("bottega", {
    db: {
      tables: async () => [{ name: "_base_fields" }, { name: "_base_views" }],
      query: mockQuery,
      exec: mockExec,
    },
    files: {
      url: () => tinyPngDataUrl,
      accessExpiresAt: 4_000_000_000_000,
    },
    ui: { downloadAttachment: async () => ({ status: "started" as const }) },
    assets: { renew: async () => {} },
    on: () => () => {},
  });

  const { Workbench } = await import("../Workbench");
  const { sdk } = await import("../../data/sdk");
  const { resolveColumnLabel } = await import("../../core/model/column-labels");
  const { translateBase } = await import("../i18n/translate");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  using _execSpy = vi.spyOn(sdk.db, "exec").mockImplementation(mockExec);
  using _tablesSpy = vi.spyOn(sdk.db, "tables").mockImplementation(async () => [
    { name: "_base_fields", description: "", columns: [], rowCount: 0 },
    { name: "_base_views", description: "", columns: [], rowCount: 0 },
  ]);

  function buildTable(): BaseTable {
    return {
      name: "Items",
      tableId: "tbl-sync",
      description: "Items",
      rowCount: rows.length,
      columns: [
        baseColumn({
          id: "id",
          name: "ID",
          type: "number",
          sqlType: "INTEGER",
          primaryKey: true,
          hidden: true,
        }),
        baseColumn({ id: "title", name: "Title" }),
        baseColumn({
          id: "status",
          name: resolveColumnLabel("status", statusLabel, translateBase),
          ...(statusLabel ? { label: statusLabel } : {}),
          type: "select",
          options: statusOptions,
        }),
        baseColumn({ id: "media", name: "Media", type: "attachment" }),
      ],
      views: [
        { kind: "table", id: "tbl", name: "Table", config: {} },
        {
          kind: "gallery",
          id: "gal",
          name: "Gallery",
          config: { title: "title", image: "media", fields: ["status"] },
        },
      ],
    };
  }

  function SyncHarness() {
    const [revision, setRevision] = useState(1);
    const [viewId, setViewId] = useState("tbl");
    const [tableState, setTableState] = useState<BaseTable>(() => buildTable());
    const noop = () => {};
    return (
      <BaseLocaleProvider>
        <TooltipProvider>
          <Workbench
            table={tableState}
            revision={revision}
            refresh={async () => {
              setTableState(buildTable());
              const next = revision + 1;
              setRevision(next);
              return next;
            }}
            targetView={viewId}
            targetRecord={undefined}
            selectRecord={() => false}
            choose={(id) => setViewId(id || "tbl")}
            canWrite
            theme="light"
            switcher={null}
            changeStructure={noop}
            importCsv={noop}
          />
        </TooltipProvider>
      </BaseLocaleProvider>
    );
  }

  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "760px",
    height: "480px",
  });
  await using screen = await render(<SyncHarness />, { container });

  // Initially Table shows Open with tone="blue".
  await expect
    .poll(() => container.querySelector('.tone-chip[data-tone="blue"]')?.textContent)
    .toBe("Open");

  // Open Status column menu -> Edit field -> verify physical key hint and edit display label without touching options.
  await userEvent.click(screen.getByRole("button", { name: "Status" }).first());
  await userEvent.click(page.getByRole("menuitem", { name: "Edit field" }));
  await expect.element(page.getByText("Stored as status")).toBeVisible();
  await userEvent.fill(page.getByLabelText("Display name"), "Workflow stage");
  await userEvent.click(page.getByRole("button", { name: "Save" }));

  // Editing only the display label updates the Table heading and preserves option labels containing "|".
  await expect
    .element(screen.getByRole("button", { name: "Workflow stage" }).first())
    .toBeVisible();
  expect(statusOptions).toEqual([
    { value: "open", label: "Open", color: "blue" },
    { value: "done", label: "Done | Archived", color: "green" },
    { value: "constructor", label: "constructor" },
  ]);

  // Reopen Edit field -> clear Display name back to default, pick Red swatch, and verify prototype-named option ("constructor").
  await userEvent.click(screen.getByRole("button", { name: "Workflow stage" }).first());
  await userEvent.click(page.getByRole("menuitem", { name: "Edit field" }));
  await userEvent.clear(page.getByLabelText("Display name"));
  await expect.element(page.getByText("Option colors")).toBeVisible();
  const constructorAuto = page.getByRole("button", { name: "constructor: Automatic" });
  await expect.element(constructorAuto).toBeVisible();
  await userEvent.click(constructorAuto);
  const redSwatch = page.getByRole("button", { name: "Open: Red" });
  await expect.element(redSwatch).toBeVisible();
  await userEvent.click(redSwatch);
  await userEvent.click(page.getByRole("button", { name: "Save" }));

  // Verify reverted heading, persisted color with untouched pipe-containing label, and live sync in Table view.
  await expect.element(screen.getByRole("button", { name: "Status" }).first()).toBeVisible();
  expect(JSON.parse(savedOptionSnapshots.at(-1)!)).toEqual([
    { value: "open", label: "Open", color: "red" },
    { value: "done", label: "Done | Archived", color: "green" },
    { value: "constructor", label: "constructor" },
  ]);
  await expect
    .poll(() => container.querySelector('.tone-chip[data-tone="red"]')?.textContent)
    .toBe("Open");
  const redDotBg = getComputedStyle(
    container.querySelector('.tone-chip[data-tone="red"] .tone-dot')!,
  ).backgroundColor;
  expect(redDotBg).toBe("rgb(204, 81, 84)");

  // Switch to Gallery view and confirm the same updated tone="red" renders immediately.
  await userEvent.click(screen.getByRole("button", { name: "Gallery" }));
  await expect
    .poll(() => container.querySelector('.record-gallery .tone-chip[data-tone="red"]')?.textContent)
    .toBe("Open");
});

it("keeps a cache-hit video thumbnail rendered across LRU eviction and parent rerenders until unmount", async () => {
  const tinyMp4DataUrl =
    "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAM5bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAmN0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHbbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABhm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUZzdGJsAAAAvnN0c2QAAAAAAAAAAQAAAK5hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2My4yNC4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANGF2Y0MBZAAK/+EAF2dkAAqssj2AiAAAAwAIAAADACB4kTJAAQAGaOvDyyLA/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAArgAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAEAAAgAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAEAAAAAQAAACRzdHN6AAAAAAAAAAAAAAAEAAACjQAAAAwAAAAPAAAAEAAAABRzdGNvAAAAAAAAAAEAAANpAAAAYnVkdGEAAABabWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2My4xNi4xMDAAAAAIZnJlZQAAAsBtZGF0AAACcAYF//9s3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMiBiMzU2MDVhIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0wIHdlaWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49MiBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAABVliIQFP/7s2n4FNwxW+fXTIb3gAYEAAAAIQZo7EFP//vAAAAALQZpPCGTKYQU//vEAAAAMQZpyeEPJlMCCX/7g";
  const cachedVideo: Attachment = {
    id: `${"9".repeat(64)}.mp4`,
    name: "cached-clip.mp4",
    type: "video/mp4",
    size: 1569,
  };

  using _sdk = stubGlobal("bottega", {
    db: {
      query: async () => ({ rows: [], hasMore: false }),
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    files: {
      url: (id: string) => {
        if (id === cachedVideo.id) return tinyMp4DataUrl;
        throw new Error("eviction filler");
      },
      accessExpiresAt: 4_000_000_000_000,
    },
    ui: { downloadAttachment: async () => ({ status: "started" as const }) },
    assets: { renew: async () => {} },
    on: () => () => {},
  });

  const { Thumbnail } = await import("../../components/feedback/thumbnail");
  const { getSharedVideoFrameCache } = await import("../media/videoFrameCache");
  await initBaseLocale("en");

  const cache = getSharedVideoFrameCache();
  cache.clear();
  const revoked: string[] = [];
  const origRevoke = URL.revokeObjectURL.bind(URL);
  using _revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
    revoked.push(url);
    origRevoke(url);
  });

  // Pre-populate the cache before mounting so Thumbnail hits the cache on initial render.
  const preloaded = await cache.request(cachedVideo.id);
  expect(preloaded.status).toBe("ready");
  const preloadedUrl = preloaded.status === "ready" ? preloaded.url : "";

  function Wrapper({ tick }: { tick: number }) {
    return (
      <BaseLocaleProvider>
        <div data-tick={tick} style={{ width: "240px", height: "135px" }}>
          <Thumbnail image={{ ...cachedVideo }} />
        </div>
      </BaseLocaleProvider>
    );
  }

  const screen = await render(<Wrapper tick={1} />);
  await expect
    .poll(() => screen.container.querySelector("img")?.getAttribute("src"))
    .toBe(preloadedUrl);

  // Evict cachedVideo from the 48-entry LRU using 48 distinct filler IDs.
  await Promise.all(Array.from({ length: 48 }, (_, index) => cache.request(`evict-${index}.mp4`)));

  // Ordinary parent rerender (e.g. live data refresh) must keep the mounted frame intact.
  await screen.rerender(<Wrapper tick={2} />);
  expect(screen.container.querySelector("img")?.getAttribute("src")).toBe(preloadedUrl);
  expect(screen.container.querySelector(".vid-placeholder")).toBeNull();
  expect(revoked).not.toContain(preloadedUrl);

  // Unmounting releases the retained reference and revokes the evicted object URL.
  await screen.unmount();
  expect(revoked).toContain(preloadedUrl);
  cache.clear();
});

it("collapses empty gallery covers, renders text preview and compact none-cover cards, and lets ViewEditor create galleries without an attachment column", async () => {
  const longTitle =
    "A very long editorial headline that spans multiple lines to verify strict two-line clamping on gallery cards";
  const longBody = Array.from(
    { length: 10 },
    (_, index) => `Line ${index + 1}: Detailed research notes for full reading inside row details.`,
  ).join("\n");
  const rows = [
    {
      id: 1,
      title: longTitle,
      body: longBody,
      media: JSON.stringify([imageAtt]),
      status: "ready",
      published_at: "2026-12-22",
      link: "https://www.bottega.dev/docs/base",
      __base_storage: "itttttt",
    },
    {
      id: 2,
      title: "Text-only entry",
      body: "   ",
      media: JSON.stringify([]),
      status: "draft",
      published_at: "2026-12-21",
      link: "",
      __base_storage: "itttttt",
    },
  ];

  const mockQuery = async <Row extends SqlRow>() => ({
    rows: rows as unknown as Row[],
    hasMore: false,
    tableVersion: "v1",
    recordIdentity: {
      tableId: "tbl-optional-cover",
      tableEpoch: 0,
      rowRevisions: rows.map((r) => `0:${r.id}`),
    },
  });

  using _sdk = stubGlobal("bottega", {
    db: {
      tables: async () => [
        { name: "_base_fields", description: "", columns: [], rowCount: 0 },
        { name: "_base_views", description: "", columns: [], rowCount: 0 },
      ],
      query: mockQuery,
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    files: {
      url: () => tinyPngDataUrl,
      accessExpiresAt: 4_000_000_000_000,
    },
    ui: { downloadAttachment: async () => ({ status: "started" as const }) },
    assets: { renew: async () => {} },
    on: () => () => {},
  });

  const { RecordViews } = await import("./RecordViews");
  const { ViewEditor } = await import("../editors/ViewEditor");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);

  const tableWithMedia: BaseTable = {
    name: "Notes",
    tableId: "tbl-optional-cover",
    description: "Research notes",
    rowCount: rows.length,
    columns: [
      baseColumn({
        id: "id",
        name: "ID",
        type: "number",
        sqlType: "INTEGER",
        primaryKey: true,
        hidden: true,
      }),
      baseColumn({ id: "title", name: "Title" }),
      baseColumn({ id: "body", name: "Body" }),
      baseColumn({ id: "media", name: "Media", type: "attachment" }),
      baseColumn({
        id: "status",
        name: "Status",
        type: "select",
        options: [
          { value: "ready", label: "Ready", color: "green" },
          { value: "draft", label: "Draft", color: "amber" },
        ],
      }),
      baseColumn({ id: "published_at", name: "Date", type: "date" }),
      baseColumn({ id: "link", name: "Link", type: "url" }),
    ],
    views: [],
  };

  // 1. Attachment cover mode: empty row collapses its cover instead of rendering a 4:3 empty placeholder.
  const openedAttachmentRows: BaseRow[] = [];
  const noop = () => {};
  const container = document.createElement("div");
  Object.assign(container.style, {
    width: "760px",
    height: "540px",
    display: "flex",
    flexDirection: "column",
  });
  {
    await using screen = await render(
      <BaseLocaleProvider>
        <RecordViews
          table={tableWithMedia}
          revision={1}
          view={{
            kind: "gallery",
            id: "gal-att",
            name: "Media Wall",
            config: {
              title: "title",
              coverMode: "attachment",
              coverColumn: "media",
              fields: ["status", "published_at", "link"],
            },
          }}
          writable={false}
          overlay={(items) => items}
          edit={(row) => openedAttachmentRows.push(row)}
          remove={noop}
          changeSort={noop}
          refresh={async () => 1}
        />
      </BaseLocaleProvider>,
      { container },
    );

    await expect.element(screen.getByRole("button", { name: "Preview cover.png" })).toBeVisible();
    expect(container.querySelector(".thumbnail-empty")).toBeNull();
    const cards = container.querySelectorAll<HTMLElement>(".record-gallery .record-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]?.dataset.cover).toBe("attachment");
    expect(cards[1]?.dataset.cover).toBe("none");
    expect(container.querySelector('[data-meta-kind="url"]')?.textContent).toBe("bottega.dev");

    // Clicking the empty-cover card opens row details even in read-only mode.
    await userEvent.click(screen.getByRole("button", { name: "Text-only entry" }));
    expect(openedAttachmentRows).toHaveLength(1);
    expect(openedAttachmentRows[0]?.values.title).toBe("Text-only entry");
  }

  // 2. Text preview cover mode: shaded excerpt renders & clamps; whitespace-only row collapses; clicking card opens details.
  const openedTextRows: BaseRow[] = [];
  {
    await using screen = await render(
      <BaseLocaleProvider>
        <RecordViews
          table={tableWithMedia}
          revision={1}
          view={{
            kind: "gallery",
            id: "gal-text",
            name: "Reading Notes",
            config: {
              title: "title",
              coverMode: "text",
              coverColumn: "body",
              fields: ["status", "published_at"],
            },
          }}
          writable={false}
          overlay={(items) => items}
          edit={(row) => openedTextRows.push(row)}
          remove={noop}
          changeSort={noop}
          refresh={async () => 1}
        />
      </BaseLocaleProvider>,
      { container },
    );

    await expect.element(screen.getByText(/Line 1: Detailed research notes/)).toBeVisible();
    const textCovers = container.querySelectorAll<HTMLElement>(".record-card-text-cover");
    expect(textCovers).toHaveLength(1);
    const cards = container.querySelectorAll<HTMLElement>(".record-gallery .record-card");
    expect(cards[0]?.dataset.cover).toBe("text");
    expect(cards[1]?.dataset.cover).toBe("none");

    // Long excerpt and title are visually clamped instead of stretching unboundedly.
    const excerptEl = container.querySelector<HTMLElement>(".record-card-text-cover-body")!;
    expect(excerptEl.scrollHeight).toBeGreaterThan(excerptEl.clientHeight);
    expect(excerptEl.getBoundingClientRect().height).toBeLessThan(130);

    await userEvent.click(screen.getByRole("button", { name: longTitle }));
    expect(openedTextRows).toHaveLength(1);
    expect(openedTextRows[0]?.values.id).toBe(1);
  }

  // 3. ViewEditor creates a gallery on a table WITHOUT attachment columns and recomputes untouched cover defaults across title round trips.
  const textOnlyTable: BaseTable = {
    ...tableWithMedia,
    columns: tableWithMedia.columns.filter((col) => col.type !== "attachment"),
  };
  const savedViews: unknown[] = [];
  {
    await using _screen = await render(
      <BaseLocaleProvider>
        <ViewEditor
          table={textOnlyTable}
          initialKind="gallery"
          onClose={noop}
          onSave={async (view) => {
            savedViews.push(view);
          }}
        />
      </BaseLocaleProvider>,
    );

    const titleSelect = page.getByLabelText("Title column");
    const coverSelect = page.getByLabelText("Card cover");
    await expect.element(coverSelect).toHaveValue("text");
    const attachmentOption = document.querySelector<HTMLOptionElement>(
      'option[value="attachment"]',
    );
    expect(attachmentOption?.disabled).toBe(true);

    // Switching title to "body" clears the duplicate text cover, and switching back to "title" restores it.
    await userEvent.selectOptions(titleSelect, "body");
    await expect.element(coverSelect).toHaveValue("none");
    await userEvent.selectOptions(titleSelect, "title");
    await expect.element(coverSelect).toHaveValue("text");

    // Saving immediately succeeds with text preview cover on "body" (no noAttachmentColumn error).
    await userEvent.click(page.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(savedViews).toHaveLength(1));
    expect(savedViews[0]).toMatchObject({
      kind: "gallery",
      config: {
        title: "title",
        coverMode: "text",
        coverColumn: "body",
        fields: ["status", "published_at", "link"],
      },
    });
  }

  // 4. Editing an existing legacy gallery to "none" preserves filter and sort cleanly.
  savedViews.length = 0;
  {
    await using _screen = await render(
      <BaseLocaleProvider>
        <ViewEditor
          table={tableWithMedia}
          view={{
            kind: "gallery",
            id: "legacy-gal",
            name: "Legacy",
            config: {
              title: "title",
              image: "media",
              fields: ["status"],
              filter: [{ column: "status", op: "eq", value: "ready" }],
              sort: [{ column: "published_at", dir: "desc" }],
            },
          }}
          onClose={noop}
          onSave={async (view) => {
            savedViews.push(view);
          }}
        />
      </BaseLocaleProvider>,
    );

    const coverSelect = page.getByLabelText("Card cover");
    await expect.element(coverSelect).toHaveValue("attachment");
    await userEvent.selectOptions(coverSelect, "none");
    await userEvent.click(page.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(savedViews).toHaveLength(1));
    expect(savedViews[0]).toEqual({
      id: "legacy-gal",
      name: "Legacy",
      kind: "gallery",
      config: {
        title: "title",
        coverMode: "none",
        fields: ["status"],
        filter: [{ column: "status", op: "eq", value: "ready" }],
        sort: [{ column: "published_at", dir: "desc" }],
      },
    });
  }
});
