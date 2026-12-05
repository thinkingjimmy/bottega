/**
 * [INPUT]: The saved Limits metric and an environment with a pending usage access request.
 * [OUTPUT]: Coverage for answering the request without leaving the Limits view.
 * [POS]: Exercises the Usage page with its real controls and a supplied usage snapshot.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { UsagePage } from "~/components/usage/UsagePage";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { mergeAnsweredUsage, useUsage, type EnvironmentUsageStatus } from "~/state/usage";

vi.mock(import("~/state/usage"), async (original) => ({
  ...(await original()),
  useUsage: vi.fn(),
}));
vi.mock(import("~/components/usage/usagePagePreferences"), async (original) => ({
  ...(await original()),
  readUsagePagePreferences: () => ({ metric: "limits" as const, windowDays: 30 as const }),
}));

it.each([false, true])(
  "keeps consent available in Limits with prior access %s",
  async (hasAllowedAccess) => {
    const environments: EnvironmentUsageStatus[] = [
      {
        environmentId: EnvironmentId.make("desk"),
        label: "Desk",
        isPending: false,
        canReadDiagnostics: true,
        hasAllowedAccess,
        isConnected: true,
        error: null,
        summary: null,
        accessRequests: [
          {
            instanceId: ProviderInstanceId.make("cursor"),
            driver: ProviderDriverKind.make("cursor"),
            provider: "cursor",
            paths: [],
          },
        ],
      },
    ];
    vi.mocked(useUsage).mockReturnValue({
      environments,
      selectedEnvironments: environments,
      merged: mergeAnsweredUsage(environments),
      shown: null,
      isPending: false,
      isPartial: false,
      refresh: vi.fn(),
    });
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <UsagePage />
      </RegistryContext.Provider>,
    );
    await expect.element(screen.getByRole("button", { name: "Refresh limits" })).toBeEnabled();
    await expect
      .element(
        screen.getByText("No provider on the selected environments reports subscription limits."),
      )
      .toBeVisible();
    const pending = screen.getByRole("region", { name: "Agents not counted yet" });
    await expect.element(pending.getByRole("switch")).toBeEnabled();
  },
);
