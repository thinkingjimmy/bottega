/**
 * [INPUT]: Project move contracts and environment descriptor schema.
 * [OUTPUT]: Checks settings whitelist exclusion, manifest cross-field invariants, edge-space path preservation, and capability compatibility.
 * [POS]: Unit tests for packages/contracts/src/bottegaProjectMove.ts and the projectMove capability bit.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId } from "./baseSchemas.ts";
import {
  MovedOutProjectNotice,
  PROJECT_MOVE_MAX_BYTES,
  PROJECT_MOVE_SETTINGS_WHITELIST_KEYS,
  ProjectMoveBlocker,
  ProjectMoveId,
  ProjectMoveLargestEntry,
  ProjectMoveManifest,
  ProjectMoveRelativePath,
  ProjectMoveSettingsWhitelist,
  ProjectMoveSkippedItem,
  SanitizedOpenArtifactRecord,
  pickProjectMoveSettingsWhitelist,
} from "./bottega.ts";
import { ExecutionEnvironmentDescriptor } from "./environment.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import type { ProjectSettingsOverrides } from "./settings.ts";

const decodeManifest = Schema.decodeUnknownSync(ProjectMoveManifest);
const encodeManifest = Schema.encodeSync(ProjectMoveManifest);
const decodeSettingsWhitelist = Schema.decodeUnknownSync(ProjectMoveSettingsWhitelist);
const decodeRelativePath = Schema.decodeUnknownSync(ProjectMoveRelativePath);
const encodeRelativePath = Schema.encodeSync(ProjectMoveRelativePath);
const decodeSkippedItem = Schema.decodeUnknownSync(ProjectMoveSkippedItem);
const encodeSkippedItem = Schema.encodeSync(ProjectMoveSkippedItem);
const decodeLargestEntry = Schema.decodeUnknownSync(ProjectMoveLargestEntry);
const encodeLargestEntry = Schema.encodeSync(ProjectMoveLargestEntry);
const decodeBlocker = Schema.decodeUnknownSync(ProjectMoveBlocker);
const encodeBlocker = Schema.encodeSync(ProjectMoveBlocker);
const decodeMovedOut = Schema.decodeUnknownSync(MovedOutProjectNotice);
const encodeMovedOut = Schema.encodeSync(MovedOutProjectNotice);
const decodeArtifact = Schema.decodeUnknownSync(SanitizedOpenArtifactRecord);
const decodeDescriptor = Schema.decodeUnknownSync(ExecutionEnvironmentDescriptor);

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function makeValidManifest(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    moveId: "pmv_0195a0b2c3d4",
    sourceEnvironmentId: "env-macbook",
    sourceLabel: "MacBook",
    sourceProjectId: "proj-accounting",
    project: {
      title: "Accounting",
      hasCustomTitle: true,
      projectIcon: { kind: "emoji", emoji: "📒" },
      pinnedAt: "2026-12-20T00:00:00.000Z",
    },
    database: {
      hasDatabase: true,
      sha256: SHA_A,
      sizeBytes: 69_632,
      pinnedTables: [{ name: "expenses", tableId: "tbl-1" }],
    },
    git: {
      included: true,
      strippedForGitlessTarget: false,
      strippedCheckpointRefs: 2,
    },
    publishedApps: [
      {
        appId: "ledger-app",
        currentLabel: "0002-abcd",
        entry: "index.html",
        manifestSha256: SHA_A,
        entrySha256: SHA_B,
      },
    ],
    openArtifacts: [
      {
        id: "art_0123456789abcdef",
        type: "docs",
        relativeRoot: ".bottega/artifacts/ledger-guide",
        title: "Ledger guide",
        pinnedAt: null,
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T01:00:00.000Z",
      },
    ],
    settingsWhitelist: {
      branchNamingMode: "semantic",
      sidebarAutoSettleOnMerge: true,
    },
    deferredConfirmation: {
      disabledScripts: [],
      hadAutoPull: true,
      sharedAgentConfigPaths: [".mcp.json"],
    },
    files: [
      {
        path: ".bottega/data.db",
        sizeBytes: 69_632,
        sha256: SHA_A,
        mode: 0o644,
      },
    ],
    totalArchiveBytes: 105_472,
    ...overrides,
  };
}

describe("project move contracts", () => {
  it("enforces a closed settings whitelist excluding permissions, models, providers, MCP, and scripts", () => {
    const forbiddenKeys = [
      "defaultRuntimeMode",
      "enableAgentBrowserAccess",
      "enableAgentDeviceAccess",
      "defaultModelSelection",
      "textGenerationModelSelection",
      "sourceControlWriterModelSelection",
      "reviewGuideModelSelection",
      "providerInstances",
      "mcpServers",
      "disabledSkills",
      "defaultAutoPull",
      "defaultProjectScripts",
      "worktreeCleanup",
      "newWorktreesStartFromOrigin",
      "worktreeSubmodules",
      "continueThreadsAfterServerUpdate",
      "responseStreamingMode",
    ] as const;

    const whitelistSet = new Set<string>(PROJECT_MOVE_SETTINGS_WHITELIST_KEYS);
    for (const key of forbiddenKeys) {
      expect(whitelistSet.has(key)).toBe(false);
      expect(Object.hasOwn(ProjectMoveSettingsWhitelist.fields, key)).toBe(false);
    }

    const fullOverrides: ProjectSettingsOverrides = {
      defaultRuntimeMode: "full-access",
      enableAgentBrowserAccess: true,
      enableAgentDeviceAccess: true,
      defaultModelSelection: null,
      textGenerationModelSelection: {
        instanceId: ProviderInstanceId.make("codex"),
        model: "gpt-5",
      },
      sourceControlWriterModelSelection: null,
      reviewGuideModelSelection: null,
      providerInstances: {
        [ProviderInstanceId.make("claudeAgent")]: { enabled: false },
      },
      mcpServers: {},
      disabledSkills: {},
      defaultAutoPull: true,
      defaultProjectScripts: [
        {
          id: "s1",
          name: "Dev",
          command: "npm run dev",
          icon: "play",
          runOnWorktreeCreate: false,
        },
      ],
      defaultThreadEnvMode: "worktree",
      threadTitleInstructions: "Keep titles short",
      reviewGuideInstructions: "Focus on safety",
      sourceControlWritingStyle: {
        mode: "conventional_commits",
        customInstructions: "",
        followChangeRequestTemplates: true,
      },
      removeAgentCreditsOnMerge: true,
      branchNamingMode: "custom",
      branchNamePrefix: "feat/",
      branchNameInstructions: "Use kebab case",
      pullRequestMergeMethod: "squash",
      sidebarAutoSettleOnMerge: true,
      sidebarAutoSettleAfterDays: 14,
      sidebarAutoSettleKeepPullRequests: true,
      speechProjectCustomWords: [{ term: "Bottega", aliases: ["botega"] }],
    };

    const picked = pickProjectMoveSettingsWhitelist(fullOverrides);
    expect(Object.keys(picked).toSorted()).toEqual(
      [...PROJECT_MOVE_SETTINGS_WHITELIST_KEYS].toSorted(),
    );
    expect(decodeSettingsWhitelist(picked)).toEqual(picked);

    const decodedWithExtras = decodeSettingsWhitelist({
      ...fullOverrides,
    });
    for (const key of forbiddenKeys) {
      expect(Object.hasOwn(decodedWithExtras, key)).toBe(false);
    }
    expect(decodedWithExtras.branchNamingMode).toBe("custom");
    expect(decodedWithExtras.speechProjectCustomWords).toEqual([
      { term: "Bottega", aliases: ["botega"] },
    ]);
  });

  it("validates ProjectMoveManifest invariants, database/file consistency, and unsafe paths or modes", () => {
    const decoded = decodeManifest(makeValidManifest());
    expect(decoded.version).toBe(1);
    expect(decoded.moveId).toBe(ProjectMoveId.make("pmv_0195a0b2c3d4"));

    // Blank project without database is valid when .bottega/data.db is absent from files.
    const blank = decodeManifest(
      makeValidManifest({
        database: { hasDatabase: false, pinnedTables: [] },
        git: { included: false, strippedForGitlessTarget: true, strippedCheckpointRefs: 0 },
        files: [{ path: "notes.md", sizeBytes: 12, sha256: SHA_B, mode: 0o644 }],
      }),
    );
    expect(blank.database.hasDatabase).toBe(false);

    // hasDatabase=true without sha256/sizeBytes, or without matching .bottega/data.db in files, fails.
    expect(() =>
      decodeManifest(makeValidManifest({ database: { hasDatabase: true, pinnedTables: [] } })),
    ).toThrow();
    expect(() =>
      decodeManifest(
        makeValidManifest({
          files: [{ path: "notes.md", sizeBytes: 12, sha256: SHA_B, mode: 0o644 }],
        }),
      ),
    ).toThrow();
    expect(() =>
      decodeManifest(
        makeValidManifest({
          files: [
            { path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_A, mode: 0o644 },
            { path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_A, mode: 0o644 },
          ],
        }),
      ),
    ).toThrow();
    expect(() =>
      decodeManifest(
        makeValidManifest({
          files: [{ path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_B, mode: 0o644 }],
        }),
      ),
    ).toThrow();
    expect(() =>
      decodeManifest(
        makeValidManifest({
          files: [{ path: ".bottega/data.db", sizeBytes: 123, sha256: SHA_A, mode: 0o644 }],
        }),
      ),
    ).toThrow();

    // hasDatabase=false with sha256 or with .bottega/data.db present in files fails.
    expect(() =>
      decodeManifest(
        makeValidManifest({
          database: { hasDatabase: false, sha256: SHA_A, sizeBytes: 1, pinnedTables: [] },
          files: [],
        }),
      ),
    ).toThrow();
    expect(() =>
      decodeManifest(
        makeValidManifest({
          database: { hasDatabase: false, pinnedTables: [] },
        }),
      ),
    ).toThrow();

    // SQLite sidecar files are forbidden in files regardless of hasDatabase.
    for (const sidecar of [
      ".bottega/data.db-wal",
      ".bottega/data.db-shm",
      ".bottega/data.db-journal",
    ]) {
      expect(() =>
        decodeManifest(
          makeValidManifest({
            files: [
              { path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_A, mode: 0o644 },
              { path: sidecar, sizeBytes: 16, sha256: SHA_B, mode: 0o644 },
            ],
          }),
        ),
      ).toThrow();
      expect(() =>
        decodeManifest(
          makeValidManifest({
            database: { hasDatabase: false, pinnedTables: [] },
            files: [{ path: sidecar, sizeBytes: 16, sha256: SHA_B, mode: 0o644 }],
          }),
        ),
      ).toThrow();
    }

    // git cannot be both included and strippedForGitlessTarget.
    expect(() =>
      decodeManifest(
        makeValidManifest({
          git: { included: true, strippedForGitlessTarget: true, strippedCheckpointRefs: 0 },
        }),
      ),
    ).toThrow();

    // Reject traversal, absolute, backslash, colon paths, and setuid/setgid/sticky modes.
    for (const badPath of ["../escape.txt", "/abs/file.txt", "./rel.txt", "a\\b.txt", "a:b.txt"]) {
      expect(() =>
        decodeManifest(
          makeValidManifest({
            files: [
              { path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_A, mode: 0o644 },
              { path: badPath, sizeBytes: 1, sha256: SHA_A, mode: 0o644 },
            ],
          }),
        ),
      ).toThrow();
    }
    for (const badMode of [0o4755, 0o2755, 0o1777]) {
      expect(() =>
        decodeManifest(
          makeValidManifest({
            files: [
              { path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_A, mode: 0o644 },
              { path: "run.sh", sizeBytes: 1, sha256: SHA_A, mode: badMode },
            ],
          }),
        ),
      ).toThrow();
    }

    // Reject archive larger than PROJECT_MOVE_MAX_BYTES.
    expect(() =>
      decodeManifest(makeValidManifest({ totalArchiveBytes: PROJECT_MOVE_MAX_BYTES + 1 })),
    ).toThrow();

    // Reject open artifacts outside .bottega/artifacts/.
    expect(() =>
      decodeArtifact({
        id: "art_0123456789abcdef",
        type: "docs",
        relativeRoot: "docs/outside",
        title: "Outside",
        pinnedAt: null,
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T01:00:00.000Z",
      }),
    ).toThrow();
  });

  it("preserves edge whitespace in file paths, table names, blocker paths, and workspace roots", () => {
    const names = [" report", "report", "report "] as const;

    const roundTrippedPaths = names.map((name) => encodeRelativePath(decodeRelativePath(name)));
    expect(roundTrippedPaths).toEqual([...names]);
    expect(new Set(roundTrippedPaths).size).toBe(3);

    const manifest = decodeManifest(
      makeValidManifest({
        database: {
          hasDatabase: true,
          sha256: SHA_A,
          sizeBytes: 69_632,
          pinnedTables: names.map((name) => ({ name })),
        },
        files: [
          { path: ".bottega/data.db", sizeBytes: 69_632, sha256: SHA_A, mode: 0o644 },
          ...names.map((path) => ({ path, sizeBytes: 1, sha256: SHA_B, mode: 0o644 })),
        ],
      }),
    );
    const encodedManifest = encodeManifest(manifest);
    expect(encodedManifest.database.pinnedTables.map((table) => table.name)).toEqual([...names]);
    expect(encodedManifest.files.slice(1).map((file) => file.path)).toEqual([...names]);

    expect(
      names.map((path) => encodeSkippedItem(decodeSkippedItem({ path, reason: "env_file" })).path),
    ).toEqual([...names]);
    expect(
      names.map(
        (path) =>
          encodeLargestEntry(decodeLargestEntry({ path, kind: "file", sizeBytes: 10 })).path,
      ),
    ).toEqual([...names]);
    expect(
      encodeBlocker(
        decodeBlocker({ code: "missing_database", message: "Missing DB", paths: [...names] }),
      ).paths,
    ).toEqual([...names]);
    expect(
      encodeMovedOut(
        decodeMovedOut({
          projectId: "proj-a",
          workspaceRoot: " /tmp/ project ",
          moveId: "pmv_1",
          targetEnvironmentId: "env-b",
          targetLabel: "Mac mini",
          targetProjectId: "proj-b",
          movedAt: "2026-12-20T00:02:00.000Z",
        }),
      ).workspaceRoot,
    ).toBe(" /tmp/ project ");
  });

  it("decodes ExecutionEnvironmentDescriptor with optional capabilities.projectMove", () => {
    const descWithoutCap = decodeDescriptor({
      environmentId: EnvironmentId.make("env-a"),
      label: "MacBook",
      platform: { os: "darwin", arch: "arm64" },
      serverVersion: "0.1.0",
      capabilities: { repositoryIdentity: true },
    });
    expect(descWithoutCap.capabilities.projectMove).toBeUndefined();

    const descWithCap = decodeDescriptor({
      environmentId: EnvironmentId.make("env-b"),
      label: "Mac mini",
      platform: { os: "darwin", arch: "arm64" },
      serverVersion: "0.1.0",
      capabilities: { repositoryIdentity: true, projectMove: true },
    });
    expect(descWithCap.capabilities.projectMove).toBe(true);
  });
});
