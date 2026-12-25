import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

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
import { ComposerUsageRing } from "./ComposerUsageRing";

const instanceId = ProviderInstanceId.make("codex");
const provider = {
  instanceId,
  driver: "codex",
  enabled: true,
  auth: { status: "authenticated", label: "ChatGPT Plus" },
  usageLimits: {
    checkedAt: "2026-12-01T00:00:00.000Z",
    windows: [
      {
        id: "weekly",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 17,
        resetsAt: "2099-01-01T00:00:00.000Z",
      },
    ],
  },
} as unknown as ServerProvider;

const ring = (onCompact: (() => void) | null, agent: ServerProvider = provider) => {
  if (state.providersAtom === null) {
    state.providersAtom = Atom.keepAlive(Atom.make<readonly ServerProvider[]>([]));
  }
  appAtomRegistry.set(state.providersAtom as Atom.Writable<readonly ServerProvider[]>, [agent]);
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <ComposerUsageRing
        environmentId={EnvironmentId.make("primary")}
        threadId={null}
        usage={{
          providerInstanceId: instanceId,
          model: null,
          sources: [],
          contextWindow: {
            usedTokens: 88_200,
            maxTokens: 200_000,
            updatedAt: "2026-12-01T00:00:00.000Z",
          } as never,
          contextDetails: null,
          compact: { onCompact, isCompacting: false },
        }}
      />
    </RegistryContext.Provider>
  );
};

it("offers compaction to an agent that reports no context breakdown", async () => {
  const onCompact = vi.fn();
  await using screen = await render(ring(onCompact));
  await screen.getByRole("button", { name: /Context and usage/ }).click();
  await page.getByRole("button", { name: "Compact now" }).click();
  expect(onCompact).toHaveBeenCalledOnce();
});

it("names the agent and puts each window's label and room above its bar", async () => {
  await using screen = await render(ring(null));
  await screen.getByRole("button", { name: /Context and usage/ }).click();
  await expect.element(page.getByText("Usage · Codex")).toBeVisible();
  await expect.element(page.getByText("Weekly", { exact: true })).toBeVisible();
  await expect.element(page.getByText("83% left", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Compact now" })).not.toBeInTheDocument();
});

it("opens on a click without putting a focus ring on its first link", async () => {
  await using screen = await render(ring(null));
  await screen.getByRole("button", { name: /Context and usage/ }).click();
  await expect.element(page.getByText("83% left", { exact: true })).toBeVisible();
  expect(document.activeElement?.closest("a")).toBeNull();
});

it("asks for usage access from its status, with no prompt text under the skeleton", async () => {
  const waiting = {
    ...provider,
    usageLimits: { checkedAt: "2026-12-01T00:00:00.000Z", windows: [], needsUsageAccess: true },
  } as unknown as ServerProvider;
  await using screen = await render(ring(null, waiting));
  await screen.getByRole("button", { name: /Context and usage/ }).click();
  await expect.element(page.getByText(/limits on this device/)).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Needs permission" }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
});
