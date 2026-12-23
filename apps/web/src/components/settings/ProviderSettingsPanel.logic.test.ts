import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  buildProviderEnvironmentOptions,
  resolveSelectedProviderEnvironmentId,
} from "./ProviderSettingsPanel.logic";

describe("buildProviderEnvironmentOptions", () => {
  it("orders the primary environment ahead of other environments alphabetically", () => {
    const primary = EnvironmentId.make("env-primary");
    const alpha = EnvironmentId.make("env-alpha");
    const zeta = EnvironmentId.make("env-zeta");
    const beta = EnvironmentId.make("env-beta");

    const ordered = buildProviderEnvironmentOptions(
      [
        { environmentId: alpha, label: "Alpha" },
        { environmentId: primary, label: "Primary" },
        { environmentId: zeta, label: "Zeta" },
        { environmentId: beta, label: "Beta" },
      ],
      primary,
    );

    expect(ordered.map((env) => env.environmentId)).toEqual([primary, alpha, beta, zeta]);
    expect(resolveSelectedProviderEnvironmentId(ordered, null, null)).toBe(primary);
    expect(resolveSelectedProviderEnvironmentId(ordered, beta, primary)).toBe(beta);
  });
});
