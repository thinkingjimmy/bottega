/**
 * [INPUT]: Saved Usage views and environments with usage data and access requests.
 * [OUTPUT]: Coverage for keeping access requests after existing usage in the selected view.
 * [POS]: Exercises the Usage page with its real controls and a supplied usage snapshot.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  USAGE_CONTRACT_VERSION,
  UsageDay,
  type UsageSource,
  type UsageSummary,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { UsagePage } from "~/components/usage/UsagePage";
import { readUsagePagePreferences } from "~/components/usage/usagePagePreferences";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  mergeAnsweredUsage,
  type EnvironmentUsageStatus,
} from "@t3tools/client-runtime/state/usage-selection";
import { useUsage } from "~/state/usage";

vi.mock(import("~/state/usage"), async (original) => ({
  ...(await original()),
  useUsage: vi.fn(),
}));
vi.mock(import("~/components/usage/usagePagePreferences"), async (original) => ({
  ...(await original()),
  readUsagePagePreferences: vi.fn(),
}));

it.each([false, true])(
  "keeps consent available in Limits with prior access %s",
  async (hasAllowedAccess) => {
    vi.mocked(readUsagePagePreferences).mockReturnValue({ metric: "limits", windowDays: 30 });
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
    const limits = screen.getByText(
      "No provider on the selected environments reports subscription limits.",
    );
    await expect.element(limits).toBeVisible();
    const pending = screen.getByRole("region", { name: "Agents not counted yet" });
    await expect.element(pending).toBeVisible();
    expect(limits.element().compareDocumentPosition(pending.element())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await expect.element(pending.getByRole("switch")).toBeEnabled();
  },
);

it("renders counted usage before asking for access to another agent", async () => {
  vi.mocked(readUsagePagePreferences).mockReturnValue({ metric: "cost", windowDays: 30 });
  const day = UsageDay.make("2026-12-05");
  const codex: UsageSource = {
    fingerprint: {
      hostId: "desk",
      provider: "codex",
      resolvedHomePath: "/usage/codex",
      volumeId: "1:1",
    },
    status: "ok",
    scannedFiles: 1,
    skippedFiles: 0,
    malformedRecords: 0,
    distinctSessions: 1,
    message: null,
  };
  const summary: UsageSummary = {
    contractVersion: USAGE_CONTRACT_VERSION,
    readAt: "2026-12-05T08:00:00Z",
    sinceDay: day,
    untilDay: day,
    timeZone: "UTC",
    buckets: [],
    sources: [{ ...codex, refreshing: true }],
    pricing: { status: "fresh", source: "test", fetchedAt: null, knownModels: 1 },
    scanDurationMs: 0,
  };
  const environment: EnvironmentUsageStatus = {
    environmentId: EnvironmentId.make("desk"),
    label: "Desk",
    isPending: true,
    isConnected: true,
    canReadDiagnostics: true,
    hasAllowedAccess: true,
    error: null,
    summary,
    accessRequests: [
      {
        instanceId: ProviderInstanceId.make("cursor"),
        driver: ProviderDriverKind.make("cursor"),
        provider: "cursor",
        paths: [],
      },
    ],
  };
  const setUsage = (status: EnvironmentUsageStatus) => {
    const environments = [status];
    const merged = mergeAnsweredUsage(environments);
    vi.mocked(useUsage).mockImplementation((window) => ({
      environments,
      selectedEnvironments: environments,
      merged,
      shown: { window, merged, environments },
      isPending: false,
      isPartial: false,
      refresh: vi.fn(),
    }));
  };
  const page = () => (
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePage />
    </RegistryContext.Provider>
  );

  setUsage(environment);
  await using screen = await render(page());
  await expect.element(screen.getByRole("heading", { name: "Daily cost" })).toBeVisible();
  const pending = screen.getByRole("region", { name: "Agents not counted yet" });
  await expect.element(pending).not.toBeInTheDocument();

  setUsage({
    ...environment,
    isPending: false,
    summary: {
      ...summary,
      sources: [codex],
      buckets: [
        {
          day,
          provider: "codex",
          model: "gpt-5",
          totals: {
            uncachedInputTokens: 100,
            cachedInputTokens: 0,
            cacheCreationTokens: 0,
            outputTokens: 20,
            reasoningTokens: 0,
          },
          costUsd: 12.5,
          cacheSavingsUsd: 0,
          costSource: "modelPriced",
          records: 1,
          unpricedRecords: 0,
          sessions: 1,
        },
      ],
    },
  });
  await screen.rerender(page());
  const amount = screen.getByText("$12.50", { exact: true }).first();
  await expect.element(amount).toBeVisible();
  await expect.element(pending.getByRole("switch")).toBeEnabled();
  expect(amount.element().compareDocumentPosition(pending.element())).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});
