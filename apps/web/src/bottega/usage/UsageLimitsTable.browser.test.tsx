/**
 * [INPUT]: A weekly subscription and two model families with different reset clocks.
 * [OUTPUT]: Browser coverage for comparing limits, sorting, and opening account details.
 * [POS]: Exercises the desktop limits view with the real pooled account controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { UsageLimitsPooled } from "~/components/usage/UsageLimitsPooled";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";

const checkedAt = "2026-12-08T10:00:00.000Z";

function provider(
  driver: string,
  limits: Omit<ServerProviderUsageLimits, "checkedAt">,
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: { checkedAt, ...limits },
  };
}

const codex = provider("codex", {
  resetCredits: { availableCount: 1 },
  windows: [
    {
      id: "secondary",
      kind: "weekly",
      label: "Weekly",
      usedPercent: 7,
      windowDurationMins: 10080,
      resetsAt: "2026-12-14T09:00:00Z",
    },
  ],
});
const antigravity = provider("antigravity", {
  windows: [
    {
      id: "gemini-5h",
      kind: "session",
      label: "Session",
      usedPercent: 0,
      windowDurationMins: 300,
      resetsAt: "2026-12-08T14:14:00Z",
    },
    {
      id: "3p-5h",
      kind: "session",
      label: "Claude and GPT session",
      usedPercent: 0,
      windowDurationMins: 300,
    },
    {
      id: "gemini-weekly",
      kind: "weekly",
      label: "Weekly",
      usedPercent: 60,
      windowDurationMins: 10080,
      resetsAt: "2026-12-09T11:00:00Z",
    },
    {
      id: "3p-weekly",
      kind: "weekly",
      label: "Claude and GPT weekly",
      usedPercent: 0,
      windowDurationMins: 10080,
    },
  ],
});

function renderLimits(providers: readonly ServerProvider[]) {
  const presentations: LimitPresentations = new Map([
    [
      EnvironmentId.make("desk"),
      { entry: { target: { label: "Desk" } }, serverConfig: { providers } },
    ],
  ]);
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageLimitsPooled presentations={presentations} now={Date.parse(checkedAt)} />
    </RegistryContext.Provider>,
  );
}

it("compares each model's limits and keeps account details attached when sorting", async () => {
  await using screen = await renderLimits([codex, antigravity]);
  const headers = screen.getByRole("columnheader");
  await expect.element(headers.nth(1)).toHaveTextContent("5-hour limit");
  await expect.element(headers.nth(2)).toHaveTextContent("Weekly limit");
  const codexRow = screen.getByRole("row", { name: /Codex/ });
  await expect.element(codexRow.getByRole("cell").first()).toHaveTextContent("Not provided");
  await expect
    .element(codexRow.getByRole("cell").last().getByText("93%", { exact: true }))
    .toBeVisible();
  const full = screen.getByRole("row", { name: /Claude and GPT/ });
  expect(full.getByRole("button", { name: /100% left/ }).all()).toHaveLength(2);

  const weekly = screen.getByRole("button", { name: "Weekly limit" });
  const names = screen.getByRole("rowheader");
  await weekly.click();
  await expect.element(names.first().getByText("Gemini")).toBeVisible();
  await screen.getByRole("button", { name: /40% left/ }).click();
  await expect.element(page.getByText("15% left by now")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await weekly.click();
  await expect.element(names.first().getByText("Codex")).toBeVisible();
  await screen.getByRole("button", { name: "5-hour limit" }).click();
  await expect.element(names.last().getByText("Codex")).toBeVisible();
});

it("counts credits once per account and keeps individual meters in the used view", async ({
  onTestFinished,
}) => {
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, usageLimitsShowUsed: true });
  onTestFinished(() => __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS));
  const personal = provider("codex", {
    windows: [
      { id: "primary", kind: "session", label: "Session", usedPercent: 18 },
      { id: "secondary", kind: "weekly", label: "Weekly", usedPercent: 72 },
      { id: "individual", kind: "monthly", label: "Monthly credit limit", usedPercent: 10 },
    ],
    resetCredits: { availableCount: 2 },
  });
  await using screen = await renderLimits([
    provider("claudeAgent", {
      windows: [
        { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 40 },
        { id: "seven_day_fable", kind: "weekly", label: "Fable", usedPercent: 20 },
      ],
      resetCredits: { availableCount: 1 },
    }),
    { ...codex, displayName: "Team" },
    { ...personal, displayName: "Personal", instanceId: ProviderInstanceId.make("personal") },
  ]);
  const table = screen.getByRole("table");
  await expect.element(table.getByRole("img", { name: "3 reset credits banked" })).toBeVisible();
  expect(table.getByRole("img", { name: "1 reset credit banked" }).all()).toHaveLength(1);
  await expect.element(screen.getByText("Monthly credit limit")).toBeVisible();
  await table.getByRole("button", { name: /Team: 7% used/ }).click();
  await expect.element(page.getByRole("button", { name: "Use reset" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await table.getByRole("button", { name: /Personal: 72% used/ }).click();
  await expect.element(page.getByRole("dialog").getByText("Personal")).toBeVisible();
});

it("keeps every account reachable when a period has more meters than fit across the column", async () => {
  const accounts = Array.from({ length: 54 }, (_, index) => ({
    ...codex,
    displayName: `Desk ${index + 1}`,
    instanceId: ProviderInstanceId.make(`desk-${index + 1}`),
  }));
  await using screen = await renderLimits(accounts);
  screen.container.style.width = "640px";
  const last = screen.getByRole("button", { name: /Desk 54:/ });
  expect(last.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
  await last.click();
  await expect.element(page.getByRole("dialog").getByText("Desk 54")).toBeVisible();
});
