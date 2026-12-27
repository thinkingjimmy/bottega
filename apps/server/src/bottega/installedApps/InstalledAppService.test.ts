/**
 * [INPUT]: InstalledAppService, AppDataService, GitHubReleaseFetcher, AssetSigner, host SQLite migrations, and test ZIP bundles.
 * [OUTPUT]: End-to-end server tests for allowlist enforcement, immutable release & repo ID checks, atomic install/update/rollback, uninstall preserving Space data/hidden tables/retention, and reinstall refusal of tombstoned datasets.
 * [POS]: Integration test suite for Stage 3 InstalledAppService lifecycle.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test uses temporary filesystem directories and deterministic HMAC signing.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AssetSigner from "../../assets/AssetSigner.ts";
import { runMigrations } from "../../persistence/Migrations.ts";
import { make as makeAppDataService, AppDataService } from "../appData/AppDataService.ts";
import { sha256Hex } from "./BundleVerifier.ts";
import { createGitHubReleaseFetcher } from "./GitHubReleaseFetcher.ts";
import {
  InstalledAppService,
  make as makeInstalledAppService,
  type InstalledAppServiceOptions,
} from "./InstalledAppService.ts";
import {
  DEFAULT_OFFICIAL_APP_ALLOWLIST,
  type OfficialAppAllowlistEntry,
} from "./OfficialAppAllowlist.ts";
import { buildTestZip } from "./testZipHelper.ts";

const TEST_REPO_ID = 990001001;
const TEST_ALLOWLIST: readonly OfficialAppAllowlistEntry[] = [
  {
    ...DEFAULT_OFFICIAL_APP_ALLOWLIST[0]!,
    expectedRepoId: TEST_REPO_ID,
  },
];

function makeReleaseBundle(options: {
  readonly version: string;
  readonly schemaVersion?: number;
  readonly minClientVersion?: string;
  readonly markerTag?: string;
  readonly bodyLabel?: string;
}) {
  const manifest = {
    version: 1,
    id: "x-reader",
    name: "X",
    description: "Browse X with searchable local reading history.",
    icon: "globe",
    entry: "index.html",
    tables: ["x_history"],
    sdk: "1",
    minClientVersion: options.minClientVersion ?? "0.1.0",
    schemaVersion: options.schemaVersion ?? 1,
    browser: {
      origin: "https://x.com",
      startPath: "/home",
      detailPaths: ["/{handle}/status/{digits}"],
      panelTitle: "Recently viewed",
      observe: {
        paths: ["/home"],
        scope: "main",
        items: ['article[data-testid="tweet"]'],
        allowedLinks: ["/{handle}/status/{digits}"],
        nodeMarkers: [{ tag: options.markerTag ?? "promoted", attr: "id", suffix: "-promoted" }],
        maxSnapshotBytes: 32768,
      },
    },
  };
  const zip = buildTestZip([
    { name: "app.json", content: JSON.stringify(manifest) },
    {
      name: "index.html",
      content: `<!doctype html><html><body><h1>${options.bodyLabel ?? options.version}</h1></body></html>`,
    },
  ]);
  return { zip, sha256: sha256Hex(zip), manifest };
}

interface MockReleaseState {
  repoId: number;
  latestVersion: string;
  releases: Map<
    string,
    {
      version: string;
      zip: Buffer;
      sha256: string;
      immutable: boolean;
      draft?: boolean;
      prerelease?: boolean;
      minClientVersion?: string;
      schemaVersion?: number;
      releaseNotes?: string;
    }
  >;
}

function createMockGitHubFetch(state: MockReleaseState): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "https://api.github.com/repos/thinkingjimmy/bottega-x") {
      return new Response(
        JSON.stringify({
          id: state.repoId,
          name: "bottega-x",
          full_name: "thinkingjimmy/bottega-x",
          html_url: "https://github.com/thinkingjimmy/bottega-x",
          owner: { login: "thinkingjimmy" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const latestMatch =
      url === "https://api.github.com/repos/thinkingjimmy/bottega-x/releases/latest";
    const tagMatch = /\/releases\/tags\/v([^/]+)$/.exec(url);
    if (latestMatch || tagMatch) {
      const targetVersion = latestMatch ? state.latestVersion : tagMatch![1]!;
      const rel = state.releases.get(targetVersion);
      if (!rel) return new Response("Not Found", { status: 404 });
      return new Response(
        JSON.stringify({
          tag_name: `v${rel.version}`,
          html_url: `https://github.com/thinkingjimmy/bottega-x/releases/tag/v${rel.version}`,
          body: rel.releaseNotes ?? `Release ${rel.version}`,
          draft: rel.draft ?? false,
          prerelease: rel.prerelease ?? false,
          immutable: rel.immutable,
          assets: [
            {
              id: 1001,
              name: `x-reader-v${rel.version}.zip`,
              size: rel.zip.byteLength,
              url: `https://api.github.com/repos/thinkingjimmy/bottega-x/releases/assets/${rel.version}`,
              digest: `sha256:${rel.sha256}`,
            },
            {
              id: 1002,
              name: "checksums.json",
              size: 128,
              url: `https://api.github.com/repos/thinkingjimmy/bottega-x/releases/assets/checksums-${rel.version}`,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const checksumMatch = /\/releases\/assets\/checksums-([^/]+)$/.exec(url);
    if (checksumMatch) {
      const rel = state.releases.get(checksumMatch[1]!);
      if (!rel) return new Response("Not Found", { status: 404 });
      return new Response(
        JSON.stringify({
          sha256: rel.sha256,
          minClientVersion: rel.minClientVersion ?? "0.1.0",
          schemaVersion: rel.schemaVersion ?? 1,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const assetMatch = /\/releases\/assets\/([^/]+)$/.exec(url);
    if (assetMatch) {
      const rel = state.releases.get(assetMatch[1]!);
      if (!rel) return new Response("Not Found", { status: 404 });
      return new Response(new Uint8Array(rel.zip), {
        status: 200,
        headers: {
          "content-type": "application/zip",
          "content-length": String(rel.zip.byteLength),
        },
      });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

function makeTestEnv(
  tempRoot: string,
  state: MockReleaseState,
  overrides: Partial<InstalledAppServiceOptions> = {},
) {
  let clockMs = Date.parse("2026-12-27T12:00:00.000Z");
  const sqliteLayer = NodeSqliteClient.layer({
    filename: NodePath.join(tempRoot, "host.sqlite"),
  });
  const appDataLayer = Layer.effect(
    AppDataService,
    makeAppDataService({
      rootDir: NodePath.join(tempRoot, "app-data"),
      retentionIntervalMs: 60 * 60_000,
      nowMs: () => clockMs,
    }),
  ).pipe(Layer.provide(sqliteLayer));
  const testSignerLayer = Layer.succeed(AssetSigner.AssetSigner, {
    sign: (payload: string) =>
      Effect.sync(() =>
        NodeCrypto.createHmac("sha256", "test-secret").update(payload).digest("base64url"),
      ),
    verify: (payload: string, signature: string) =>
      Effect.sync(
        () =>
          NodeCrypto.createHmac("sha256", "test-secret").update(payload).digest("base64url") ===
          signature,
      ),
  });
  const installedLayer = Layer.effect(
    InstalledAppService,
    makeInstalledAppService({
      rootDir: NodePath.join(tempRoot, "installed-apps"),
      allowlist: overrides.allowlist ?? TEST_ALLOWLIST,
      releaseFetcher: createGitHubReleaseFetcher({ fetchImpl: createMockGitHubFetch(state) }),
      clientVersion: overrides.clientVersion ?? "0.2.0",
      nowMs: () => clockMs,
      ...overrides,
    }),
  ).pipe(Layer.provide(Layer.mergeAll(sqliteLayer, appDataLayer, testSignerLayer)));
  return {
    layer: Layer.mergeAll(sqliteLayer, appDataLayer, installedLayer),
    advanceMs: (ms: number) => {
      clockMs += ms;
    },
  };
}

describe("InstalledAppService", () => {
  it.effect(
    "blocks non-allowlisted packages, repo ID mismatch, mutable releases, and SHA drift",
    () =>
      Effect.gen(function* () {
        const tempRoot = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-inst-sec-")),
        );
        const v1 = makeReleaseBundle({ version: "1.0.0" });
        const state: MockReleaseState = {
          repoId: TEST_REPO_ID,
          latestVersion: "1.0.0",
          releases: new Map([
            ["1.0.0", { version: "1.0.0", zip: v1.zip, sha256: v1.sha256, immutable: true }],
          ]),
        };
        const env = makeTestEnv(tempRoot, state);

        yield* Effect.gen(function* () {
          yield* runMigrations();
          const installed = yield* InstalledAppService;

          // 1. Arbitrary package not in allowlist
          const badPkg = yield* Effect.flip(installed.previewInstall({ packageId: "random-repo" }));
          assert.strictEqual(badPkg.code, "not_in_allowlist");

          // 2. Repo numeric ID mismatch
          state.repoId = 123456;
          const badRepo = yield* Effect.flip(installed.previewInstall({ packageId: "x-reader" }));
          assert.strictEqual(badRepo.code, "repo_mismatch");
          state.repoId = TEST_REPO_ID;

          // 3. Mutable / non-immutable release rejected
          state.releases.get("1.0.0")!.immutable = false;
          const badImmutable = yield* Effect.flip(
            installed.previewInstall({ packageId: "x-reader" }),
          );
          assert.strictEqual(badImmutable.code, "release_not_immutable");
          state.releases.get("1.0.0")!.immutable = true;

          // 4. SHA drift between preview and confirm rejected without creating cards
          const drift = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              expectedSha256: "f".repeat(64),
            }),
          );
          assert.strictEqual(drift.code, "checksum_mismatch");
          assert.deepStrictEqual((yield* installed.list()).apps, []);
        }).pipe(
          Effect.provide(env.layer),
          Effect.ensuring(
            Effect.promise(() => NodeFSP.rm(tempRoot, { recursive: true, force: true })),
          ),
        );
      }),
  );

  it.effect(
    "installs, updates while preserving history, rolls back safely, uninstalls while keeping Space data & retention, and blocks adopting tombstoned datasets",
    () =>
      Effect.gen(function* () {
        const tempRoot = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-inst-life-")),
        );
        const v1 = makeReleaseBundle({ version: "1.0.0", schemaVersion: 1, bodyLabel: "v1" });
        const v2 = makeReleaseBundle({ version: "1.1.0", schemaVersion: 1, bodyLabel: "v2" });
        const v3 = makeReleaseBundle({ version: "2.0.0", schemaVersion: 2, bodyLabel: "v3" });
        const state: MockReleaseState = {
          repoId: TEST_REPO_ID,
          latestVersion: "1.0.0",
          releases: new Map([
            [
              "1.0.0",
              {
                version: "1.0.0",
                zip: v1.zip,
                sha256: v1.sha256,
                immutable: true,
                schemaVersion: 1,
              },
            ],
            [
              "1.1.0",
              {
                version: "1.1.0",
                zip: v2.zip,
                sha256: v2.sha256,
                immutable: true,
                schemaVersion: 1,
              },
            ],
            [
              "2.0.0",
              {
                version: "2.0.0",
                zip: v3.zip,
                sha256: v3.sha256,
                immutable: true,
                schemaVersion: 2,
              },
            ],
          ]),
        };
        const env = makeTestEnv(tempRoot, state);

        yield* Effect.gen(function* () {
          yield* runMigrations();
          const installed = yield* InstalledAppService;
          const appData = yield* AppDataService;

          // Preview v1 does not install or create datasets
          const preview1 = yield* installed.previewInstall({ packageId: "x-reader" });
          assert.strictEqual(preview1.version, "1.0.0");
          assert.strictEqual(preview1.immutable, true);
          assert.strictEqual(preview1.browserOrigin, "https://x.com");
          assert.deepStrictEqual((yield* appData.list()).datasets, []);

          // Install v1
          const detail1 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview1.sha256,
          });
          assert.strictEqual(detail1.version, "1.0.0");
          assert.include(
            detail1.entryUrl,
            `/api/installed-apps/${detail1.installationId}/${detail1.snapshotId}/~`,
          );
          const mount1 = detail1.entryUrl.split("/").find((seg) => seg.startsWith("~"))!;
          const grant1 = yield* installed.resolveAssetGrant(mount1);
          assert.isDefined(grant1);
          const entryAsset = yield* installed.file(
            detail1.installationId,
            detail1.snapshotId,
            "index.html",
          );
          assert.strictEqual(entryAsset?.isEntry, true);

          // Populate isolated dataset with tables, hidden helper table, data row, and retention policy
          yield* appData.migrate({
            dataId: detail1.dataId,
            name: "001_init",
            source: "app:x-reader",
            tables: [
              { name: "x_history", description: "X reading history" },
              { name: "x_views", description: "Per-view timestamps" },
              { name: "x_history_state", description: "Retention state" },
            ],
            sql: `
              CREATE TABLE x_history (post_id TEXT PRIMARY KEY, body TEXT, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, view_count INTEGER NOT NULL DEFAULT 1);
              CREATE TABLE x_views (event_id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES x_history(post_id) ON DELETE CASCADE, seen_at TEXT NOT NULL);
              CREATE TABLE x_history_state (id INTEGER PRIMARY KEY CHECK (id = 1), keep_days INTEGER, max_posts INTEGER, retention_cutoff_at TEXT);
              INSERT INTO x_history_state (id) VALUES (1);
            `,
          });
          yield* appData.setTableVisibility({
            dataId: detail1.dataId,
            table: "x_views",
            hidden: true,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_history (post_id, body, first_seen_at, last_seen_at, view_count) VALUES ('100', 'Old post', '2026-12-20T10:00:00.000Z', '2026-12-20T10:00:00.000Z', 1)`,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_views (event_id, post_id, seen_at) VALUES ('ev-1', '100', '2026-12-20T10:00:00.000Z')`,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_history (post_id, body, first_seen_at, last_seen_at, view_count) VALUES ('101', 'Fresh post', '2026-12-27T11:00:00.000Z', '2026-12-27T11:00:00.000Z', 1)`,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_views (event_id, post_id, seen_at) VALUES ('ev-2', '101', '2026-12-27T11:00:00.000Z')`,
          });
          const retentionPolicy = {
            table: "x_history",
            keyColumn: "post_id",
            timeColumn: "last_seen_at",
            eventsTable: "x_views",
            eventsKeyColumn: "post_id",
            eventsTimeColumn: "seen_at",
            summaryColumns: {
              firstSeenColumn: "first_seen_at",
              lastSeenColumn: "last_seen_at",
              countColumn: "view_count",
            },
            timeZone: "UTC",
            keepDays: 3,
            maxRows: null,
            cutoffSync: {
              stateTable: "x_history_state",
              keepDaysColumn: "keep_days",
              maxRowsColumn: "max_posts",
              cutoffColumn: "retention_cutoff_at",
            },
          } as const;
          const retentionPreview = yield* appData.previewRetentionPolicy({
            dataId: detail1.dataId,
            policy: retentionPolicy,
          });
          yield* appData.applyRetentionPolicy({
            dataId: detail1.dataId,
            policy: retentionPolicy,
            expectedDataVersion: retentionPreview.dataVersion,
            expectedDayKey: retentionPreview.dayKey,
            source: "user",
          });

          // Pin to sidebar
          const pinned = yield* installed.pin({
            installationId: detail1.installationId,
            pinned: true,
          });
          assert.strictEqual(pinned.pinned, true);

          // Manual checkUpdate detects v1.1.0, update preserves dataId, pinned, and rows
          state.latestVersion = "1.1.0";
          const updatePreview = yield* installed.checkUpdate({
            installationId: detail1.installationId,
          });
          assert.strictEqual(updatePreview.version, "1.1.0");
          assert.strictEqual(updatePreview.alreadyInstalled?.isSameVersion, false);

          const detail2 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: updatePreview.sha256,
          });
          assert.strictEqual(detail2.installationId, detail1.installationId);
          assert.strictEqual(detail2.dataId, detail1.dataId);
          assert.strictEqual(detail2.pinned, true);
          assert.strictEqual(detail2.version, "1.1.0");
          assert.strictEqual(detail2.snapshots.length, 2);

          // Rollback to v1.0.0 succeeds (same schemaVersion 1)
          const rolledBack = yield* installed.rollback({
            installationId: detail2.installationId,
            snapshotId: detail1.snapshotId,
          });
          assert.strictEqual(rolledBack.version, "1.0.0");

          // Upgrade to v2.0.0 (schemaVersion 2), then rollback to schemaVersion 1 is blocked
          state.latestVersion = "2.0.0";
          const preview3 = yield* installed.checkUpdate({ installationId: detail2.installationId });
          const detail3 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview3.sha256,
          });
          assert.strictEqual(detail3.version, "2.0.0");
          const badRollback = yield* Effect.flip(
            installed.rollback({
              installationId: detail3.installationId,
              snapshotId: detail1.snapshotId,
            }),
          );
          assert.strictEqual(badRollback.code, "schema_incompatible");

          // Uninstall revokes asset grants & removes snapshot files, but preserves Space data, hidden tables, and retention!
          const uninstallRes = yield* installed.uninstall({
            installationId: detail3.installationId,
          });
          assert.strictEqual(uninstallRes.preservedDataId, detail1.dataId);
          assert.deepStrictEqual((yield* installed.list()).apps, []);
          assert.isUndefined(yield* installed.resolveAssetGrant(mount1));

          // Space data still readable with hidden table metadata intact
          const tablesAfterUninstall = yield* appData.tables({ dataId: detail1.dataId });
          const viewsTable = tablesAfterUninstall.find((t) => t.name === "x_views");
          assert.strictEqual(viewsTable?.hidden, true);
          const rowsAfterUninstall = yield* appData.query({
            dataId: detail1.dataId,
            sql: "SELECT post_id FROM x_history ORDER BY post_id",
          });
          assert.deepStrictEqual(rowsAfterUninstall.rows, [{ post_id: "101" }]);

          // Advance clock 5 days after uninstall -> retention sweep STILL expires the old post!
          env.advanceMs(5 * 24 * 60 * 60_000);
          yield* appData.enforceRetentionSweep();
          const rowsAfterSweep = yield* appData.query({
            dataId: detail1.dataId,
            sql: "SELECT post_id FROM x_history",
          });
          assert.deepStrictEqual(rowsAfterSweep.rows, []);

          // Reinstall preview offers the preserved active dataset
          const reinstallPreview = yield* installed.previewInstall({ packageId: "x-reader" });
          assert.strictEqual(reinstallPreview.existingDataCandidates.length, 1);
          assert.strictEqual(reinstallPreview.existingDataCandidates[0]?.dataId, detail1.dataId);

          // Permanently delete the dataset via appData.delete -> tombstoned dataId MUST NOT be offered or adoptable!
          yield* appData.delete({ dataId: detail1.dataId });
          const afterDeletePreview = yield* installed.previewInstall({ packageId: "x-reader" });
          assert.deepStrictEqual(afterDeletePreview.existingDataCandidates, []);
          const adoptDeleted = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              expectedSha256: afterDeletePreview.sha256,
              dataId: detail1.dataId,
            }),
          );
          assert.strictEqual(adoptDeleted.code, "data_unavailable");

          // Creating a mismatched package's dataset and trying to adopt it is also refused
          const otherDataset = yield* appData.create({
            appId: "other-app",
            name: "Other",
            description: "",
          });
          const adoptWrongPkg = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              expectedSha256: afterDeletePreview.sha256,
              dataId: otherDataset.dataId,
            }),
          );
          assert.strictEqual(adoptWrongPkg.code, "data_unavailable");
        }).pipe(
          Effect.provide(env.layer),
          Effect.ensuring(
            Effect.promise(() => NodeFSP.rm(tempRoot, { recursive: true, force: true })),
          ),
        );
      }),
  );

  it.effect(
    "enforces dataset deletion invalidation, persisted schema floor across uninstall/reinstall, stale install expectations, and idempotent snapshot reuse (F13, F14, F15, F16)",
    () =>
      Effect.gen(function* () {
        const tempRoot = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-inst-hardening-")),
        );
        const v1 = makeReleaseBundle({ version: "1.0.0", schemaVersion: 1, bodyLabel: "v1" });
        const v2 = makeReleaseBundle({ version: "2.0.0", schemaVersion: 2, bodyLabel: "v2" });
        const state: MockReleaseState = {
          repoId: TEST_REPO_ID,
          latestVersion: "1.0.0",
          releases: new Map([
            [
              "1.0.0",
              {
                version: "1.0.0",
                zip: v1.zip,
                sha256: v1.sha256,
                immutable: true,
                schemaVersion: 1,
              },
            ],
            [
              "2.0.0",
              {
                version: "2.0.0",
                zip: v2.zip,
                sha256: v2.sha256,
                immutable: true,
                schemaVersion: 2,
              },
            ],
          ]),
        };
        const env = makeTestEnv(tempRoot, state);

        yield* Effect.gen(function* () {
          yield* runMigrations();
          const installed = yield* InstalledAppService;
          const appData = yield* AppDataService;

          // 1. Install v1, upgrade to v2 (schemaVersion 2) -> dataset records schema floor 2.
          const preview1 = yield* installed.previewInstall({ packageId: "x-reader" });
          const inst1 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview1.sha256,
          });
          state.latestVersion = "2.0.0";
          const preview2 = yield* installed.previewInstall({ packageId: "x-reader" });
          const inst2 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview2.sha256,
            expectedInstallationId: inst1.installationId,
            expectedSnapshotId: inst1.snapshotId,
          });
          assert.strictEqual(inst2.version, "2.0.0");

          // F15: Stale expectedSnapshotId fails with installation_changed without mutating the installation.
          const staleExpectation = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectedInstallationId: inst1.installationId,
              expectedSnapshotId: inst1.snapshotId,
            }),
          );
          assert.strictEqual(staleExpectation.code, "installation_changed");

          // F16: Reinstalling the exact same immutable snapshot succeeds without clobbering active files.
          const sameSnapReinstall = yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            expectedInstallationId: inst2.installationId,
            expectedSnapshotId: inst2.snapshotId,
          });
          assert.strictEqual(sameSnapReinstall.snapshotId, inst2.snapshotId);
          const entryStillPresent = yield* installed.file(
            sameSnapReinstall.installationId,
            sameSnapReinstall.snapshotId,
            "index.html",
          );
          assert.isDefined(entryStillPresent);

          // F14: Uninstall deletes snapshots, then reinstalling older v1.0.0 (schemaVersion 1) against the retained dataset MUST fail with schema_incompatible!
          const { preservedDataId } = yield* installed.uninstall({
            installationId: inst2.installationId,
          });
          const downgradeReinstall = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "1.0.0",
              expectedSha256: preview1.sha256,
              dataId: preservedDataId,
            }),
          );
          assert.strictEqual(downgradeReinstall.code, "schema_incompatible");

          // F15: Confirming an update with the old installationId after uninstall MUST fail with installation_changed (never recreate silently).
          const ghostUpdate = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectedInstallationId: inst2.installationId,
              expectedSnapshotId: inst2.snapshotId,
            }),
          );
          assert.strictEqual(ghostUpdate.code, "installation_changed");
          assert.deepStrictEqual((yield* installed.list()).apps, []);

          // Reinstall v2 cleanly against the preserved dataset, then delete the dataset from Space while installed (F13).
          const inst3 = yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            dataId: preservedDataId,
          });
          const mountBeforeDelete = inst3.entryUrl.split("/").find((seg) => seg.startsWith("~"))!;
          assert.isDefined(yield* installed.resolveAssetGrant(mountBeforeDelete));

          yield* appData.delete({ dataId: preservedDataId });

          // Asset grant must be invalidated and installation marked dataUnavailable.
          assert.isUndefined(yield* installed.resolveAssetGrant(mountBeforeDelete));
          const listedAfterDelete = yield* installed.list();
          assert.strictEqual(listedAfterDelete.apps[0]?.dataUnavailable, true);
          const detailAfterDelete = yield* installed.get({
            installationId: inst3.installationId,
          });
          assert.strictEqual(detailAfterDelete.dataUnavailable, true);

          // Updating without explicitly choosing a replacement dataset must fail with data_unavailable.
          const staleReuse = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectedInstallationId: inst3.installationId,
              expectedSnapshotId: inst3.snapshotId,
            }),
          );
          assert.strictEqual(staleReuse.code, "data_unavailable");

          // Explicitly opting into createNewData repairs the binding and clears dataUnavailable.
          const repaired = yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            expectedInstallationId: inst3.installationId,
            expectedSnapshotId: inst3.snapshotId,
            expectedDataId: preservedDataId,
            createNewData: true,
          });
          assert.notStrictEqual(repaired.dataId, preservedDataId);
          assert.strictEqual(repaired.dataUnavailable, undefined);
          // F13: Unexpired grant issued for the deleted dataset MUST stay invalid even after replacement!
          assert.isUndefined(yield* installed.resolveAssetGrant(mountBeforeDelete));
          const repairedMount = repaired.entryUrl.split("/").find((seg) => seg.startsWith("~"))!;
          assert.isDefined(yield* installed.resolveAssetGrant(repairedMount));

          // F15: Stale first-install confirmation (expectNotInstalled: true) fails when already installed.
          const staleFirstInstall = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectNotInstalled: true,
            }),
          );
          assert.strictEqual(staleFirstInstall.code, "installation_changed");

          // F27: Corrupting an existing snapshot file on disk triggers atomic verification & repair on reinstall.
          const corruptEntryPath = NodePath.join(
            tempRoot,
            "installed-apps",
            repaired.installationId,
            repaired.snapshotId,
            "index.html",
          );
          yield* Effect.promise(() => NodeFSP.writeFile(corruptEntryPath, "CORRUPTED"));
          yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            expectedInstallationId: repaired.installationId,
            expectedSnapshotId: repaired.snapshotId,
            expectedDataId: repaired.dataId,
          });
          const restoredHtml = yield* Effect.promise(() =>
            NodeFSP.readFile(corruptEntryPath, "utf8"),
          );
          assert.include(restoredHtml, "<h1>v2</h1>");
        }).pipe(
          Effect.provide(env.layer),
          Effect.ensuring(
            Effect.promise(() => NodeFSP.rm(tempRoot, { recursive: true, force: true })),
          ),
        );
      }),
  );
});
