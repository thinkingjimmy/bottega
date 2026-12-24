/**
 * [INPUT]: Saved Usage views and environments with usage data and access requests.
 * [OUTPUT]: Coverage for keeping access requests after existing usage in the selected view.
 * [POS]: Exercises the Usage page with its real controls and a supplied usage snapshot.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  USAGE_CONTRACT_VERSION,
  UsageDay,
  type UsageSource,
  type UsageSummary,
} from "@t3tools/contracts/usage";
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

it("inspects models inline, folds low-usage tail models, and shows Set price only when unpriced tokens exist", async () => {
  vi.mocked(readUsagePagePreferences).mockReturnValue({ metric: "cost", windowDays: 30 });
  const dayA = UsageDay.make("2026-12-19");
  const dayB = UsageDay.make("2026-12-20");
  const makeBucket = (
    model: string,
    provider: "codex" | "antigravity",
    costUsd: number,
    totalInput: number,
    day = dayB,
    unpricedRecords = 0,
    unpricedTokens = 0,
  ) => ({
    day,
    provider,
    model,
    totals: {
      uncachedInputTokens: Math.round(totalInput * 0.2),
      cachedInputTokens: Math.round(totalInput * 0.7),
      cacheCreationTokens: 0,
      outputTokens: Math.round(totalInput * 0.1),
      reasoningTokens: 0,
    },
    costUsd,
    cacheSavingsUsd: costUsd * 0.1,
    costSource: unpricedRecords > 0 ? ("unpriced" as const) : ("modelPriced" as const),
    records: 10,
    unpricedRecords,
    unpricedTokens,
    sessions: 1,
  });

  const summary: UsageSummary = {
    contractVersion: USAGE_CONTRACT_VERSION,
    readAt: "2026-12-20T10:00:00Z",
    sinceDay: dayA,
    untilDay: dayB,
    timeZone: "UTC",
    buckets: [
      makeBucket("gpt-6-astra", "codex", 1000, 1_000_000, dayB),
      makeBucket("gpt-6-astra", "codex", 600, 600_000, dayA),
      makeBucket("gpt-6.1-sol", "codex", 500, 4_000_000, dayB),
      makeBucket("gemini-4-neon", "antigravity", 300, 2_000_000, dayB),
      makeBucket("gpt-6.2-astra", "codex", 200, 500_000, dayB),
      makeBucket("gpt-6.2-sol", "codex", 150, 800_000, dayB),
      makeBucket("custom-local", "codex", 0, 200_000, dayB, 10, 200_000),
      makeBucket("tail-model-1", "codex", 1, 10_000, dayA),
      makeBucket("tail-model-2", "antigravity", 0.5, 5_000, dayB),
    ],
    sources: [
      {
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
        distinctSessions: 3,
        message: null,
      },
      {
        fingerprint: {
          hostId: "desk",
          provider: "antigravity",
          resolvedHomePath: "/usage/antigravity",
          volumeId: "1:1",
        },
        status: "ok",
        scannedFiles: 1,
        skippedFiles: 0,
        malformedRecords: 0,
        distinctSessions: 2,
        message: null,
      },
    ],
    pricing: { status: "fresh", source: "test", fetchedAt: null, knownModels: 6 },
    scanDurationMs: 0,
  };
  const setUsageBuckets = (buckets: UsageSummary["buckets"]) => {
    const environments: EnvironmentUsageStatus[] = [
      {
        environmentId: EnvironmentId.make("desk"),
        label: "Desk",
        isPending: false,
        isConnected: true,
        canReadDiagnostics: true,
        hasAllowedAccess: true,
        error: null,
        summary: { ...summary, buckets },
        accessRequests: [],
      },
    ];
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

  setUsageBuckets(summary.buckets);
  await using screen = await render(page());

  // First ranked model is selected by default in the live inspector, without a Set price button.
  await expect
    .element(screen.getByRole("heading", { name: "gpt-6-astra", level: 3 }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Set price" })).not.toBeInTheDocument();

  // Tail models (<0.5%) start folded behind a single summary button and expand on click.
  await expect.element(screen.getByText("tail-model-1")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: /Show 2 more low-usage models/ }).click();
  await expect.element(screen.getByText("tail-model-1")).toBeVisible();
  await screen.getByRole("button", { name: /Hide 2 low-usage models/ }).click();
  await expect.element(screen.getByText("tail-model-1")).not.toBeInTheDocument();

  // Selecting an unpriced model updates the inspector and reveals Set price conditionally.
  await screen.getByRole("button", { name: /custom-local/ }).click();
  await expect
    .element(screen.getByRole("heading", { name: "custom-local", level: 3 }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Set price" })).toBeVisible();

  // Switching to Day mode and jumping to a folded tail model reveals its row and selects it.
  await screen.getByRole("button", { name: "Day", exact: true }).click();
  await expect.element(screen.getByRole("heading", { name: "Top models", level: 4 })).toBeVisible();
  await screen.getByRole("button", { name: /Dec 19/ }).click();
  await screen.getByRole("button", { name: /tail-model-1/ }).click();
  await expect
    .element(screen.getByRole("heading", { name: "tail-model-1", level: 3 }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /tail-model-1/, pressed: true }))
    .toBeVisible();

  // Collapsing the tail while a tail row is selected falls back to the top visible primary row.
  await screen.getByRole("button", { name: /Hide 2 low-usage models/ }).click();
  await expect.element(screen.getByText("tail-model-1")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("heading", { name: "gpt-6-astra", level: 3 }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /gpt-6-astra/, pressed: true }))
    .toBeVisible();

  // An expanded model chart closes if the model disappears and stays closed if it later returns.
  await screen.getByRole("button", { name: "Open detailed chart" }).click();
  await expect.element(screen.getByRole("dialog", { name: "gpt-6-astra" })).toBeVisible();
  setUsageBuckets(summary.buckets.filter((bucket) => bucket.model !== "gpt-6-astra"));
  await screen.rerender(page());
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
  setUsageBuckets(summary.buckets);
  await screen.rerender(page());
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
});
