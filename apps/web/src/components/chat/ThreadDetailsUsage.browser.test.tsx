import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UsageLimitSourceSnapshots } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  providersAtom: null as unknown,
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providersAtom) as never,
    },
  };
});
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

const details = (provider: ServerProvider, sources: UsageLimitSourceSnapshots = []) => {
  if (state.providersAtom === null) {
    state.providersAtom = Atom.keepAlive(Atom.make<readonly ServerProvider[]>([]));
  }
  appAtomRegistry.set(state.providersAtom as Atom.Writable<readonly ServerProvider[]>, [provider]);
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <SharedTooltipProvider>
        <ThreadDetailsUsage
          environmentId={EnvironmentId.make("primary")}
          providerInstanceId={instanceId}
          model={null}
          sources={sources}
          cwd={null}
        />
      </SharedTooltipProvider>
    </RegistryContext.Provider>
  );
};

it("shows provider branding, collapses Open usage label on narrow widths, and folds to dotted summary with hover details", async () => {
  using _collapse = cleanCollapseState();
  const container = document.createElement("div");
  container.style.width = "320px";
  await using screen = await render(
    details(
      codex({
        checkedAt: "2026-12-01T00:00:00.000Z",
        windows: [
          {
            id: "session",
            kind: "session",
            label: "Session",
            usedPercent: 48,
            resetsAt: "2099-01-01T00:00:00.000Z",
          },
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
  await expect.element(screen.getByText("Work Codex", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Session", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Weekly", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("52%", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("63%", { exact: true })).toBeVisible();

  const action = screen.getByRole("link", { name: "Open usage" });
  const label = action.getByText("Open usage", { exact: true });
  const labelFits = () =>
    label.element().getBoundingClientRect().top < action.element().getBoundingClientRect().bottom;
  expect(labelFits()).toBe(true);

  container.style.width = "178px";
  expect(labelFits()).toBe(false);
  // bottega: The meter must leave enough room to tell the two quotas apart.
  const session = screen.getByText("Session", { exact: true }).element();
  expect(session.clientWidth).toBeGreaterThanOrEqual(session.scrollWidth);
  const tooltipText = () =>
    document.querySelector('[data-slot="tooltip-popup"][data-open]')?.textContent;
  await userEvent.hover(action);
  await vi.waitFor(() => expect(tooltipText()).toBe("Open usage"));
  await userEvent.unhover(action);
  await vi.waitFor(() => expect(tooltipText()).toBeUndefined());

  // First Tab focuses the collapsible provider header; keyboard toggles keep focus on the same button.
  await userEvent.keyboard("{Tab}");
  const headerButton = screen.getByRole("button", { name: /^Work Codex/ });
  const initialButtonNode = headerButton.element();
  await expect.element(headerButton).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("link", { name: /^Weekly:/ })).not.toBeInTheDocument();
  expect(headerButton.element()).toBe(initialButtonNode);
  await expect.element(headerButton).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("link", { name: /^Weekly:/ })).toBeVisible();
  expect(headerButton.element()).toBe(initialButtonNode);
  await expect.element(headerButton).toHaveFocus();

  // Second Tab reaches Open usage and shows its tooltip.
  await userEvent.keyboard("{Tab}");
  await expect.element(action).toHaveFocus();
  await vi.waitFor(() => expect(tooltipText()).toBe("Open usage"));

  // Collapsing hides the window rows and reveals both percentages in the header summary.
  container.style.width = "280px";
  await headerButton.click();
  await expect.element(screen.getByRole("link", { name: /^Weekly:/ })).not.toBeInTheDocument();
  await expect.element(screen.getByText("Session 52%", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Weekly 63%", { exact: true })).toBeVisible();

  // Hovering the collapsed header opens the multi-window breakdown tooltip.
  await userEvent.unhover(headerButton);
  await userEvent.hover(headerButton);
  await vi.waitFor(
    () => {
      const text = tooltipText() ?? "";
      expect(text).toContain("Session");
      expect(text).toContain("52% left");
      expect(text).toContain("Weekly");
      expect(text).toContain("63% left");
    },
    { timeout: 3000 },
  );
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
  await expect.element(page.getByRole("button", { name: /Team/ })).toBeVisible();
  await expect.element(page.getByRole("link", { name: /^Monthly: 65% left/ })).toBeVisible();
  await page.getByRole("button", { name: "Needs permission" }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
});
