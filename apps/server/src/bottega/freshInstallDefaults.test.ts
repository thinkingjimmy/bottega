/**
 * [INPUT]: ServerSettingsService, ManagedPolicy, SqlitePersistence, ServerConfig, and freshInstallDefaults.
 * [OUTPUT]: Unit and integration tests verifying fresh-install-only `worktreeOnDelete` seeding and existing-profile preservation.
 * [POS]: Regression guard for `apps/server/src/bottega/freshInstallDefaults.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ManagedPolicyDocument } from "@t3tools/contracts/managedPolicy";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ServerSettingsModule from "../serverSettings.ts";

const makeSettingsLayer = (options?: {
  readonly baseDir?: string;
  readonly policy?: ManagedPolicyDocument;
}) =>
  ServerSettingsModule.layer.pipe(
    Layer.provide(ServerSecretStore.layer),
    Layer.provide(ManagedPolicy.layerTest(options?.policy)),
    Layer.provideMerge(Layer.fresh(SqlitePersistence.layerMemory)),
    Layer.provideMerge(
      Layer.fresh(
        ServerConfig.layerTest(
          process.cwd(),
          options?.baseDir ?? { prefix: "t3code-fresh-defaults-test-" },
        ),
      ),
    ),
  );

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))(
  "fresh-install server defaults",
  (it) => {
    it.effect(
      "enables and persists worktreeOnDelete on a fresh install, and respects turning it off across restarts",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3code-fresh-profile-" });

          const firstRun = yield* Effect.gen(function* () {
            const settings = yield* ServerSettingsModule.ServerSettingsService;
            const config = yield* ServerConfig.ServerConfig;
            const loaded = yield* settings.getSettings;
            const raw = yield* fs.readFileString(config.settingsPath);
            return { loaded, raw };
          }).pipe(Effect.provide(makeSettingsLayer({ baseDir })));

          assert.isTrue(firstRun.loaded.storageCleanup.worktreeOnDelete);
          assert.deepEqual(JSON.parse(firstRun.raw).storageCleanup, {
            worktreeOnDelete: true,
          });

          // Reopening the profile keeps worktreeOnDelete enabled and persists turning it off.
          const secondRun = yield* Effect.gen(function* () {
            const settings = yield* ServerSettingsModule.ServerSettingsService;
            const beforeDisable = yield* settings.getSettings;
            yield* settings.updateSettings({ storageCleanup: { worktreeOnDelete: false } });
            const afterDisable = yield* settings.getSettings;
            return { beforeDisable, afterDisable };
          }).pipe(Effect.provide(makeSettingsLayer({ baseDir })));

          assert.isTrue(secondRun.beforeDisable.storageCleanup.worktreeOnDelete);
          assert.isFalse(secondRun.afterDisable.storageCleanup.worktreeOnDelete);

          // After disabling, settings.json holds sparse `{}` and reopening keeps it off.
          const thirdRun = yield* Effect.gen(function* () {
            const settings = yield* ServerSettingsModule.ServerSettingsService;
            return yield* settings.getSettings;
          }).pipe(Effect.provide(makeSettingsLayer({ baseDir })));

          assert.isFalse(thirdRun.storageCleanup.worktreeOnDelete);
        }),
    );

    it.effect(
      "keeps worktreeOnDelete off when reopening an existing profile with sparse settings",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const config = yield* ServerConfig.ServerConfig;
          const settings = yield* ServerSettingsModule.ServerSettingsService;

          yield* fs.writeFileString(config.settingsPath, "{}\n");

          const loaded = yield* settings.getSettings;
          assert.isFalse(loaded.storageCleanup.worktreeOnDelete);
          assert.equal(yield* fs.readFileString(config.settingsPath), "{}\n");
        }).pipe(Effect.provide(makeSettingsLayer())),
    );

    it.effect(
      "keeps worktreeOnDelete off without settings.json when SQLite already has a deleted thread",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const config = yield* ServerConfig.ServerConfig;
          const sql = yield* SqlClient.SqlClient;
          const settings = yield* ServerSettingsModule.ServerSettingsService;

          yield* sql`
          INSERT INTO orchestration_v2_projection_threads (
            thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
            created_at, updated_at, deleted_at, payload_json
          )
          VALUES (
            ${"thread-deleted-before-upgrade"}, ${"project-existing"}, ${"Deleted thread"},
            ${"codex"}, ${"full-access"}, ${"default"},
            ${"2026-08-01T00:00:00.000Z"}, ${"2026-08-01T00:00:00.000Z"},
            ${"2026-08-02T00:00:00.000Z"}, ${"{}"}
          )
        `;

          const loaded = yield* settings.getSettings;
          assert.isFalse(loaded.storageCleanup.worktreeOnDelete);
          assert.isFalse(yield* fs.exists(config.settingsPath));
        }).pipe(Effect.provide(makeSettingsLayer())),
    );

    it.effect(
      "reloads a concurrently created settings file instead of overwriting it when seeding collides",
      () =>
        Effect.gen(function* () {
          const baseFs = yield* FileSystem.FileSystem;
          const baseDir = yield* baseFs.makeTempDirectoryScoped({
            prefix: "t3code-fresh-conflict-",
          });
          let hideInitialExists = true;
          let targetPath: string | undefined;
          const racingFs = FileSystem.FileSystem.of({
            ...baseFs,
            exists: (filePath) => {
              if (hideInitialExists && targetPath !== undefined && filePath === targetPath) {
                hideInitialExists = false;
                return Effect.succeed(false);
              }
              return baseFs.exists(filePath);
            },
          });

          const conflictLayer = ServerSettingsModule.layer.pipe(
            Layer.provide(ServerSecretStore.layer),
            Layer.provide(ManagedPolicy.layerTest()),
            Layer.provideMerge(Layer.fresh(SqlitePersistence.layerMemory)),
            Layer.provideMerge(Layer.fresh(ServerConfig.layerTest(process.cwd(), baseDir))),
            Layer.provide(Layer.succeed(FileSystem.FileSystem, racingFs)),
          );

          yield* Effect.gen(function* () {
            const config = yield* ServerConfig.ServerConfig;
            const settings = yield* ServerSettingsModule.ServerSettingsService;
            targetPath = config.settingsPath;
            yield* baseFs.writeFileString(config.settingsPath, '{"defaultAutoPull":true}\n');

            const loaded = yield* settings.getSettings;
            assert.isTrue(loaded.defaultAutoPull);
            assert.isFalse(loaded.storageCleanup.worktreeOnDelete);
            assert.equal(
              yield* baseFs.readFileString(config.settingsPath),
              '{"defaultAutoPull":true}\n',
            );
          }).pipe(Effect.provide(conflictLayer));
        }),
    );

    it.effect.each([
      { label: "managed default", locked: false },
      { label: "managed lock", locked: true },
    ])("respects a $label disabling worktreeOnDelete on a fresh installation", ({ locked }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const config = yield* ServerConfig.ServerConfig;
        const settings = yield* ServerSettingsModule.ServerSettingsService;

        const loaded = yield* settings.getSettings;
        assert.isFalse(loaded.storageCleanup.worktreeOnDelete);
        assert.isFalse(yield* fs.exists(config.settingsPath));
      }).pipe(
        Effect.provide(
          makeSettingsLayer({
            policy: {
              schemaVersion: 1,
              organization: "Example Corp",
              settings: {
                "storageCleanup.worktreeOnDelete": { value: false, locked },
                ...(locked ? { worktreeCleanup: { value: null, locked: true } } : {}),
              },
            },
          }),
        ),
      ),
    );
  },
);
