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
});
