import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  ProviderInstanceId,
  type ServerProvider,
  UsageLimitSourceId,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));

import "~/index.css";
import { render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import { ThreadDetailsUsage } from "./ThreadDetailsUsage";

function clearCollapseStorage() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("bottega:thread-details-section-collapsed:v1:")) {
      window.localStorage.removeItem(key);
    }
  }
}

function cleanCollapseState() {
  clearCollapseStorage();
  return { [Symbol.dispose]: clearCollapseStorage };
}

const instanceId = ProviderInstanceId.make("codex");
const codex = (usageLimits: unknown) =>
  ({
    instanceId,
    driver: "codex",
    enabled: true,
    displayName: "Work Codex",
    auth: { status: "authenticated", label: "ChatGPT Plus" },
    usageLimits,
  }) as unknown as ServerProvider;

const details = (provider: ServerProvider, sources: UsageLimitSourceSnapshots = []) => (
  <RegistryContext.Provider value={appAtomRegistry}>
    <SharedTooltipProvider>
      <ThreadDetailsUsage
        environmentId={EnvironmentId.make("primary")}
        providerInstanceId={instanceId}
        model={null}
        providers={[provider]}
        sources={sources}
      />
    </SharedTooltipProvider>
  </RegistryContext.Provider>
);

it("names the agent and keeps Open usage usable when its label does not fit", async () => {
  using _collapse = cleanCollapseState();
  const container = document.createElement("div");
  container.style.width = "320px";
  await using screen = await render(
    details(
      codex({
        checkedAt: "2026-12-01T00:00:00.000Z",
        windows: [
          {
            id: "weekly",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 37,
            resetsAt: "2099-01-01T00:00:00.000Z",
          },
        ],
      }),
    ),
    { container },
  );
  await expect.element(screen.getByText("Usage · Work Codex")).toBeVisible();
  await expect.element(screen.getByText("Weekly", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("63% left", { exact: true })).toBeVisible();
  const action = screen.getByRole("link", { name: "Open usage" });
  const label = action.getByText("Open usage", { exact: true });
  const labelFits = () =>
    label.element().getBoundingClientRect().top < action.element().getBoundingClientRect().bottom;
  expect(labelFits()).toBe(true);

  container.style.width = "178px";
  expect(labelFits()).toBe(false);
  const tooltipText = () =>
    document.querySelector('[data-slot="tooltip-popup"][data-open]')?.textContent;
  await userEvent.hover(action);
  await vi.waitFor(() => expect(tooltipText()).toBe("Open usage"));
  await userEvent.unhover(action);
  await vi.waitFor(() => expect(tooltipText()).toBeUndefined());

  // First Tab focuses the collapsible Usage header; second Tab reaches Open usage.
  await userEvent.keyboard("{Tab}");
  await expect.element(screen.getByRole("button", { name: "Usage · Work Codex" })).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(action).toHaveFocus();
  await vi.waitFor(() => expect(tooltipText()).toBe("Open usage"));

  // Collapsing the section hides the rows and reveals the lowest remaining percentage summary.
  await screen.getByRole("button", { name: "Usage · Work Codex" }).click();
  await expect.element(screen.getByText("Weekly", { exact: true })).not.toBeInTheDocument();
  await expect.element(screen.getByText("63% left", { exact: true })).toBeVisible();
});

it("shows independent quotas while the provider is waiting for usage access", async () => {
  using _collapse = cleanCollapseState();
  const checkedAt = "2026-12-01T00:00:00.000Z";
  await using _screen = await render(
    details(codex({ checkedAt, windows: [], needsUsageAccess: true }), [
      {
        id: UsageLimitSourceId.make("work"),
        kind: "http",
        label: "Team quotas",
        checkedAt,
        accounts: [],
        quotaAccounts: [
          {
            id: "team",
            label: "Team",
            providerInstanceId: instanceId,
            windows: [{ id: "monthly", kind: "monthly", label: "Monthly", usedPercent: 35 }],
          },
        ],
      },
    ]),
  );
  await expect.element(page.getByText("Team · Monthly", { exact: true })).toBeVisible();
  await expect.element(page.getByText("65% left", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Needs permission" }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
});
