/**
 * [INPUT]: Synthetic AppDataSummary, InstalledAppSummary, and ProjectDb table schemas.
 * [OUTPUT]: Unit tests verifying mobile Space appData aggregation, installed-App fallback routing (no external script execution), hidden-table exclusion, safe URL filtering, and primary-key delete SQL.
 * [POS]: Unit test suite for apps/mobile/src/features/apps/space/mobileAppData.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { totalVisibleRows, retentionLimit } from "./mobileAppData.logic";
import {
  AppDataId,
  InstalledAppId,
  InstalledAppPackageId,
  InstalledAppSha256,
  InstalledAppSnapshotId,
  InstalledAppVersion,
  type AppDataSummary,
  type InstalledAppSummary,
  type ProjectDbTablesResult,
} from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  buildMobileAppDataSelectSql,
  buildMobileRowDeleteStatement,
  filterMobileAppDataRows,
  formatMobileAppDataBytes,
  mapSpaceAppDataSummary,
  mobileAppTables,
  parseSafeMobileExternalUrl,
  resolveInstalledAppDatasetRoute,
  selectVisibleAppDataTables,
  sortMobileInstalledApps,
  sortSpaceAppDataItems,
} from "./mobileAppData.logic";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");

function makeSummary(overrides?: Partial<AppDataSummary>): AppDataSummary {
  return {
    dataId: AppDataId.make("x_reader_1"),
    appId: "x-reader",
    name: "X Reader History",
    description: "Seen posts",
    timeZone: "UTC",
    createdAt: "2026-12-26T00:00:00.000Z",
    updatedAt: "2026-12-26T12:00:00.000Z",
    quotaBytes: 256 * 1024 * 1024,
    sizeBytes: 4096,
    dataVersion: 3,
    schemaVersion: 1,
    retentionPolicy: null,
    tables: [
      { name: "x_seen_posts", description: "Visible posts", hidden: false, rowCount: 12 },
      { name: "x_state", description: "Internal state", hidden: true, rowCount: 4 },
    ],
    authorizedProjectCount: 1,
    ...overrides,
  };
}

function makeInstalledApp(overrides?: Partial<InstalledAppSummary>): InstalledAppSummary {
  return {
    installationId: InstalledAppId.make("inst_12345678"),
    packageId: InstalledAppPackageId.make("x-reader"),
    name: "X Reader",
    description: "Read X inside Bottega",
    icon: "globe",
    publisher: "Bottega Official",
    repo: "thinkingjimmy/bottega-x",
    version: InstalledAppVersion.make("1.0.0"),
    releaseTag: "v1.0.0",
    snapshotId: InstalledAppSnapshotId.make("snap_12345678"),
    sha256: InstalledAppSha256.make("a".repeat(64)),
    dataId: AppDataId.make("x_reader_1"),
    pinned: false,
    browserOrigin: "https://x.com",
    installedAt: "2026-12-26T00:00:00.000Z",
    updatedAt: "2026-12-26T12:00:00.000Z",
    ...overrides,
  };
}

describe("mobileAppData.logic", () => {
  it("excludes hidden tables when summarizing Space appData items and sorts newest first", () => {
    const older = mapSpaceAppDataSummary(
      ENV_A,
      makeSummary({
        dataId: AppDataId.make("older_data"),
        name: "Older",
        updatedAt: "2026-12-25T00:00:00.000Z",
      }),
    );
    const newer = mapSpaceAppDataSummary(
      ENV_B,
      makeSummary({
        dataId: AppDataId.make("newer_data"),
        name: "Newer",
        updatedAt: "2026-12-27T00:00:00.000Z",
      }),
    );

    expect(newer.visibleTableCount).toBe(1);
    expect(newer.visibleRowCount).toBe(12);
    expect(newer.visibleTables.map((t) => t.name)).toEqual(["x_seen_posts"]);

    const sorted = sortSpaceAppDataItems([older, newer]);
    expect(sorted.map((item) => item.name)).toEqual(["Newer", "Older"]);
  });

  it("maps installed Apps to built-in Space dataset routes without external code execution", () => {
    const pinned = {
      key: `${ENV_B}:inst_pinned`,
      environmentId: ENV_B,
      app: makeInstalledApp({
        installationId: InstalledAppId.make("inst_pinned01"),
        name: "Pinned Reader",
        pinned: true,
        dataUnavailable: true,
      }),
    };
    const regular = {
      key: `${ENV_A}:inst_regular`,
      environmentId: ENV_A,
      app: makeInstalledApp({
        installationId: InstalledAppId.make("inst_regular1"),
        name: "Alpha Reader",
        pinned: false,
      }),
    };

    const sorted = sortMobileInstalledApps([regular, pinned]);
    expect(sorted.map((entry) => entry.app.name)).toEqual(["Pinned Reader", "Alpha Reader"]);

    expect(resolveInstalledAppDatasetRoute(pinned)).toEqual({
      environmentId: ENV_B,
      dataId: AppDataId.make("x_reader_1"),
      title: "Pinned Reader",
      installedAppName: "Pinned Reader",
      dataUnavailable: true,
    });
  });

  it("builds visible-only select and primary-key delete SQL safely and rejects unsafe URLs", () => {
    const tables: ProjectDbTablesResult = [
      {
        name: "x_seen_posts",
        description: "",
        hidden: false,
        rowCount: 2,
        columns: [
          { name: "post_id", type: "TEXT", notNull: true, primaryKey: true },
          { name: "last_seen_at", type: "TEXT", notNull: true, primaryKey: false },
          { name: "url", type: "TEXT", notNull: false, primaryKey: false },
        ],
      },
      {
        name: "x_internal_state",
        description: "",
        hidden: true,
        rowCount: 1,
        columns: [{ name: "id", type: "INTEGER", notNull: true, primaryKey: true }],
      },
    ];

    const library = [
      ...tables,
      { ...tables[0]!, name: "authors", tableId: "authors", rowCount: 3 },
    ];
    expect(selectVisibleAppDataTables(library, "authors").map((t) => t.name)).toEqual(["authors"]);
    expect(selectVisibleAppDataTables(library, "missing")).toEqual([]);
    expect(totalVisibleRows(library)).toBe(5);
    const visible = selectVisibleAppDataTables(tables);
    expect(visible.map((table) => table.name)).toEqual(["x_seen_posts"]);

    const table = visible[0]!;
    expect(buildMobileAppDataSelectSql(table, "last_seen_at")).toBe(
      'SELECT * FROM "x_seen_posts" ORDER BY "last_seen_at" DESC',
    );
    expect(
      buildMobileRowDeleteStatement(table, { post_id: "123", url: "https://x.com/a/123" }),
    ).toEqual({
      sql: 'DELETE FROM "x_seen_posts" WHERE "post_id" = ?',
      params: ["123"],
    });

    expect(parseSafeMobileExternalUrl("https://x.com/bottega/status/1")).toBe(
      "https://x.com/bottega/status/1",
    );
    expect(parseSafeMobileExternalUrl("javascript:alert(1)")).toBeNull();
    expect(formatMobileAppDataBytes(2048)).toBe("2.0 KB");

    const rows = [
      { post_id: "1", url: "https://x.com/a/1" },
      { post_id: "2", url: "https://x.com/b/2" },
    ];
    expect(filterMobileAppDataRows(rows, ["post_id", "url"], "b/2")).toEqual([rows[1]]);

    // F25: Refuse ambiguous deletions when PK value is NULL or when a user column shadows SQLite's implicit rowid.
    expect(buildMobileRowDeleteStatement(table, { post_id: null, url: "https://x.com/a/1" })).toBe(
      null,
    );
    const shadowedTable: ProjectDbTablesResult[number] = {
      name: "logs",
      description: "",
      hidden: false,
      rowCount: 2,
      columns: [
        { name: "rowid", type: "TEXT", notNull: false, primaryKey: false },
        { name: "body", type: "TEXT", notNull: false, primaryKey: false },
      ],
    };
    expect(buildMobileAppDataSelectSql(shadowedTable)).toBe('SELECT * FROM "logs"');
    expect(
      buildMobileRowDeleteStatement(shadowedTable, {
        __bottega_rowid: 1,
        rowid: "dup",
        body: "x",
      }),
    ).toBeNull();
    const syntheticAliasTable: ProjectDbTablesResult[number] = {
      name: "alias_logs",
      description: "",
      hidden: false,
      rowCount: 2,
      columns: [
        { name: "__bottega_rowid", type: "INTEGER", notNull: false, primaryKey: false },
        { name: "body", type: "TEXT", notNull: false, primaryKey: false },
      ],
    };
    expect(buildMobileAppDataSelectSql(syntheticAliasTable)).toBe('SELECT * FROM "alias_logs"');
    expect(
      buildMobileRowDeleteStatement(syntheticAliasTable, {
        __bottega_rowid: 1,
        body: "x",
      }),
    ).toBeNull();
  });
});

it("lists each visible table independently and distinguishes identical names on other hosts", () => {
  const data = makeSummary({
    tables: [
      { name: "Books", tableId: "books", hidden: false, rowCount: 5, description: "Books" },
      { name: "Authors", tableId: "authors", hidden: false, rowCount: 3, description: "Authors" },
      { name: "_config", hidden: true, rowCount: 2, description: "Internal" },
    ],
  });
  const tables = mobileAppTables(ENV_A, data);
  expect(tables.map((t) => [t.tableId, t.visibleRowCount])).toEqual([
    ["books", 5],
    ["authors", 3],
  ]);
  expect(tables[0]?.key).not.toEqual(mobileAppTables(ENV_B, data)[0]?.key);
});

it("keeps unlimited retention explicit and rejects invalid limits", () => {
  expect(retentionLimit("")).toBeNull();
  expect(retentionLimit(" 14 ")).toBe(14);
  expect(retentionLimit("0")).toBeUndefined();
  expect(retentionLimit("4.5")).toBeUndefined();
});
