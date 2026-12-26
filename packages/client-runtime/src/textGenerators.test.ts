import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { followMatrixRow, matrixPage } from "./environmentMatrix.ts";
import type { ProvidersEnvironment } from "./providersMatrix.ts";
import { buildTextGeneratorRows, nextTextGeneratorId } from "./textGenerators.ts";

describe("nextTextGeneratorId", () => {
  it("skips ids that would make a selection name another target", () => {
    const settings = {
      providerInstances: {
        [ProviderInstanceId.make("openai")]: { driver: ProviderDriverKind.make("codex") },
      },
      textGenerators: {
        [ProviderInstanceId.make("openai-2")]: {
          kind: "openaiCompatible" as const,
          baseUrl: "https://api.openai.com/v1",
          apiKey: "",
          enabled: true,
        },
      },
    };
    const providers = [{ instanceId: ProviderInstanceId.make("openai-3") }];

    expect(nextTextGeneratorId("openai", settings, providers)).toBe("openai-4");
    // A driver's default instance id is taken even before it has a snapshot or config.
    expect(nextTextGeneratorId("cursor", settings, [])).toBe("cursor-2");
    expect(nextTextGeneratorId("openrouter", settings, providers)).toBe("openrouter");
  });
});

describe("followMatrixRow with duplicate text generators", () => {
  const env = (
    id: string,
    textGenerators: Record<
      string,
      {
        readonly kind: "openaiCompatible";
        readonly baseUrl: string;
        readonly apiKey: string;
        readonly enabled: boolean;
        readonly label?: string;
      }
    >,
  ): ProvidersEnvironment =>
    ({
      environmentId: EnvironmentId.make(id),
      label: id,
      machine: "mac",
      online: true,
      canWrite: true,
      canManage: true,
      providers: [],
      config: { settings: { textGenerators } },
    }) as unknown as ProvidersEnvironment;

  it("keeps the same instance selected when renaming or removing the first of two identical generators", () => {
    const openai = {
      kind: "openaiCompatible" as const,
      baseUrl: "https://api.openai.com/v1",
      apiKey: "",
      enabled: true,
    };
    const initialRows = buildTextGeneratorRows([env("env-1", { openai, "openai-2": openai })]);
    expect(initialRows).toHaveLength(2);
    const first = initialRows.find((row) => row.cells[0]?.id === "openai")!;
    const opened = followMatrixRow(initialRows, matrixPage(first.key));
    expect(opened.row?.cells.map((cell) => cell.id)).toEqual(["openai"]);

    // Renaming openai shifts openai-2 into the old :1 key; the page must stay on openai.
    const renamedRows = buildTextGeneratorRows([
      env("env-1", {
        openai: { ...openai, label: "Work" },
        "openai-2": openai,
      }),
    ]);
    const afterRename = followMatrixRow(renamedRows, opened.page);
    expect(afterRename.row?.cells.map((cell) => cell.id)).toEqual(["openai"]);
    expect(afterRename.page.name).toBe("Work");

    // Removing openai while openai-2 remains must not jump the page to openai-2.
    const afterRemoveRows = buildTextGeneratorRows([env("env-1", { "openai-2": openai })]);
    const afterRemove = followMatrixRow(afterRemoveRows, afterRename.page);
    expect(afterRemove.row).toBeUndefined();
  });

  it("keeps following a multi-environment row when its first environment drops its copy", () => {
    const openai = {
      kind: "openaiCompatible" as const,
      baseUrl: "https://api.openai.com/v1",
      apiKey: "",
      enabled: true,
    };
    const initialRows = buildTextGeneratorRows([
      env("env-1", { openai }),
      env("env-2", { openai }),
    ]);
    const opened = followMatrixRow(initialRows, matrixPage(initialRows[0]!.key));
    expect(opened.row?.cells.map((cell) => cell.environment.environmentId)).toEqual([
      "env-1",
      "env-2",
    ]);

    const afterSingleDrop = followMatrixRow(
      buildTextGeneratorRows([env("env-1", {}), env("env-2", { openai })]),
      opened.page,
    );
    expect(afterSingleDrop.row?.cells.map((cell) => cell.environment.environmentId)).toEqual([
      "env-2",
    ]);
  });

  it("preserves original identities across staggered two-environment rename and removal updates", () => {
    const openai = {
      kind: "openaiCompatible" as const,
      baseUrl: "https://api.openai.com/v1",
      apiKey: "",
      enabled: true,
    };
    const initialRows = buildTextGeneratorRows([
      env("env-1", { openai, "openai-2": openai }),
      env("env-2", { openai, "openai-2": openai }),
    ]);
    const first = initialRows.find((row) => row.cells.every((cell) => cell.id === "openai"))!;
    const opened = followMatrixRow(initialRows, matrixPage(first.key));
    expect(opened.page.places).toEqual(["env-1:openai", "env-2:openai"]);

    // Update 1: env-1 renames openai -> Work before env-2 lands. env-1:openai-2 transiently groups
    // with env-2:openai under OpenAI:1, so followMatrixRow must pick Work and not pollute places.
    const staggeredRename1 = followMatrixRow(
      buildTextGeneratorRows([
        env("env-1", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
        env("env-2", { openai, "openai-2": openai }),
      ]),
      opened.page,
    );
    expect(
      staggeredRename1.row?.cells.map((cell) => `${cell.environment.environmentId}:${cell.id}`),
    ).toEqual(["env-1:openai"]);
    expect(staggeredRename1.page.places).toEqual(["env-1:openai", "env-2:openai"]);

    // Update 2: env-2 finishes renaming openai -> Work. Both environments rejoin without jumping to openai-2.
    const staggeredRename2 = followMatrixRow(
      buildTextGeneratorRows([
        env("env-1", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
        env("env-2", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
      ]),
      staggeredRename1.page,
    );
    expect(
      staggeredRename2.row?.cells.map((cell) => `${cell.environment.environmentId}:${cell.id}`),
    ).toEqual(["env-1:openai", "env-2:openai"]);
    expect(staggeredRename2.page.name).toBe("Work");

    // Staggered removal: env-1 deletes openai first (transiently merging env-1:openai-2 with env-2:openai),
    // then env-2 deletes openai. Returned row must exclude foreign env-1:openai-2 even mid-removal.
    const staggeredRemove1 = followMatrixRow(
      buildTextGeneratorRows([
        env("env-1", { "openai-2": openai }),
        env("env-2", { openai, "openai-2": openai }),
      ]),
      opened.page,
    );
    expect(
      staggeredRemove1.row?.cells.map((cell) => `${cell.environment.environmentId}:${cell.id}`),
    ).toEqual(["env-2:openai"]);
    expect([...(staggeredRemove1.row?.added ?? [])]).toEqual(["env-2"]);
    expect(staggeredRemove1.row?.states.has(EnvironmentId.make("env-1"))).toBe(false);
    expect(staggeredRemove1.page.places).toEqual(["env-1:openai", "env-2:openai"]);

    const staggeredRemove2 = followMatrixRow(
      buildTextGeneratorRows([
        env("env-1", { "openai-2": openai }),
        env("env-2", { "openai-2": openai }),
      ]),
      staggeredRemove1.page,
    );
    expect(staggeredRemove2.row).toBeUndefined();
  });

  it("prefers the clean renamed row over a mixed sibling row when one of three environments renames first", () => {
    const openai = {
      kind: "openaiCompatible" as const,
      baseUrl: "https://api.openai.com/v1",
      apiKey: "",
      enabled: true,
    };
    const initialRows = buildTextGeneratorRows([
      env("env-1", { openai, "openai-2": openai }),
      env("env-2", { openai, "openai-2": openai }),
      env("env-3", { openai, "openai-2": openai }),
    ]);
    const first = initialRows.find((row) => row.cells.every((cell) => cell.id === "openai"))!;
    const opened = followMatrixRow(initialRows, matrixPage(first.key));

    // Only env-1 has landed its rename: Work has [env-1:openai] (clean), while OpenAI:1 has
    // [env-1:openai-2, env-2:openai, env-3:openai] (mixed with foreign sibling env-1:openai-2).
    const afterFirstRename = followMatrixRow(
      buildTextGeneratorRows([
        env("env-1", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
        env("env-2", { openai, "openai-2": openai }),
        env("env-3", { openai, "openai-2": openai }),
      ]),
      opened.page,
    );
    expect(
      afterFirstRename.row?.cells.map((cell) => `${cell.environment.environmentId}:${cell.id}`),
    ).toEqual(["env-1:openai"]);
    expect(afterFirstRename.page.name).toBe("Work");
    expect(afterFirstRename.page.places).toEqual(["env-1:openai", "env-2:openai", "env-3:openai"]);

    const afterAllRenames = followMatrixRow(
      buildTextGeneratorRows([
        env("env-1", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
        env("env-2", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
        env("env-3", { openai: { ...openai, label: "Work" }, "openai-2": openai }),
      ]),
      afterFirstRename.page,
    );
    expect(
      afterAllRenames.row?.cells.map((cell) => `${cell.environment.environmentId}:${cell.id}`),
    ).toEqual(["env-1:openai", "env-2:openai", "env-3:openai"]);
  });
});
