/**
 * [INPUT]: Source control model targets and provider snapshots with per-model text-generation support flags.
 * [OUTPUT]: Unit test assertions verifying targetsWithoutModel rejects unsupported text-generation models.
 * [POS]: Regression tests for packages/client-runtime/src/sourceControlWriting.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import { targetsWithoutModel } from "./sourceControlWriting.ts";

const pi = ProviderInstanceId.make("pi");

function makePiProvider(models: ServerProvider["models"]): ServerProvider {
  return {
    instanceId: pi,
    driver: ProviderDriverKind.make("pi"),
    displayName: "Pi",
    enabled: true,
    installed: true,
    availability: "available",
    auth: { status: "authenticated" },
    models,
  } as unknown as ServerProvider;
}

function makeTarget(label: string) {
  return {
    environment: { environmentId: EnvironmentId.make(label), label },
    projectId: null,
    settings: {
      ...DEFAULT_SERVER_SETTINGS,
      providerInstances: {
        [pi]: { driver: ProviderDriverKind.make("pi"), enabled: true },
      },
    },
  };
}

describe("targetsWithoutModel", () => {
  it("rejects models marked supportsTextGeneration: false on the primary and other environments", () => {
    const laptop = makeTarget("Laptop");
    const studio = makeTarget("Studio");
    const laptopProvider = makePiProvider([
      {
        slug: "text-ok",
        name: "Text OK",
        isCustom: false,
        capabilities: null,
      },
      {
        slug: "no-text-gen",
        name: "No Text Gen",
        isCustom: false,
        supportsTextGeneration: false,
        capabilities: null,
      },
    ]);
    const studioProvider = makePiProvider([
      {
        slug: "text-ok",
        name: "Text OK",
        isCustom: false,
        supportsTextGeneration: false,
        capabilities: null,
      },
      {
        slug: "no-text-gen",
        name: "No Text Gen",
        isCustom: false,
        supportsTextGeneration: false,
        capabilities: null,
      },
    ]);
    const providersOf = (id: EnvironmentId) =>
      id === laptop.environment.environmentId ? [laptopProvider] : [studioProvider];

    const unsupportedSelection: ModelSelection = { instanceId: pi, model: "no-text-gen" };
    expect(
      targetsWithoutModel(
        [laptop, studio],
        providersOf,
        "sourceControlWriterModelSelection",
        unsupportedSelection,
      ),
    ).toEqual([laptop, studio]);

    const mixedSelection: ModelSelection = { instanceId: pi, model: "text-ok" };
    expect(
      targetsWithoutModel(
        [laptop, studio],
        providersOf,
        "sourceControlWriterModelSelection",
        mixedSelection,
      ),
    ).toEqual([studio]);

    expect(
      targetsWithoutModel(
        [laptop, studio],
        providersOf,
        "reviewGuideModelSelection",
        unsupportedSelection,
      ),
    ).toEqual([laptop, studio]);
  });
});
