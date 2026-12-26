/**
 * [INPUT]: UsagePendingAgents with mocked provider settings and instance mutation.
 * [OUTPUT]: Browser cases for answering new agents one by one, all at once, and folding a long list.
 * [POS]: Covers the Usage summary's new-agent rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  mutateProviderInstance: vi.fn(),
  config: null as unknown,
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => state.config) as never,
      mutateProviderInstance: "mutateProviderInstance" as never,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "mutateProviderInstance") => state[command]) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import type { UsageAccessPrompt } from "@t3tools/client-runtime/state/usage-access";
import { UsagePendingAgents } from "./UsagePendingAgents";

const environmentId = EnvironmentId.make("primary");
const prompt = (driver: string): UsageAccessPrompt => ({
  environmentId,
  environmentLabel: "cups",
  instanceId: ProviderInstanceId.make(driver),
  driver: ProviderDriverKind.make(driver),
});

const savedAccess = () =>
  state.mutateProviderInstance.mock.calls.map(([call]) => [
    call.input.providerInstanceMutation.instanceId,
    call.input.providerInstanceMutation.instance.usageAccess,
  ]);

const renderRows = (prompts: readonly UsageAccessPrompt[]) => {
  state.config = Atom.make({ settings: { providerInstances: {} } });
  state.mutateProviderInstance.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePendingAgents prompts={prompts} refreshing={false} />
    </RegistryContext.Provider>,
  );
};

it("allows one agent with its switch and ignores another, leaving each answer separate", async () => {
  await using screen = await renderRows([prompt("codex"), prompt("cursor")]);
  await expect.element(screen.getByText("2 new agents not counted")).toBeVisible();

  await screen.getByRole("switch", { name: "Count Codex usage" }).click();
  await vi.waitFor(() => expect(savedAccess()).toEqual([["codex", "allowed"]]));

  await screen.getByRole("button", { name: "Ignore" }).nth(1).click();
  await vi.waitFor(() =>
    expect(savedAccess()).toEqual([
      ["codex", "allowed"],
      ["cursor", "denied"],
    ]),
  );
});

it("turns every new agent on at once", async () => {
  await using screen = await renderRows([prompt("codex"), prompt("cursor")]);
  await screen.getByRole("button", { name: "Turn all on" }).click();
  await vi.waitFor(() =>
    expect(savedAccess()).toEqual([
      ["codex", "allowed"],
      ["cursor", "allowed"],
    ]),
  );
});

it("asks for a single new agent without a group heading", async () => {
  await using screen = await renderRows([prompt("codex")]);
  await expect.element(screen.getByRole("switch", { name: "Count Codex usage" })).toBeVisible();
  expect(screen.container.textContent).not.toContain("not counted");
});

it("folds a long list after two agents and unfolds it on request", async () => {
  await using screen = await renderRows([
    prompt("codex"),
    prompt("cursor"),
    prompt("opencode"),
    prompt("grok"),
  ]);
  expect(screen.getByRole("switch").all()).toHaveLength(2);

  await screen.getByRole("button", { name: /^2 more:/ }).click();
  await vi.waitFor(() => expect(screen.getByRole("switch").all()).toHaveLength(4));
  await expect.element(screen.getByRole("button", { name: "Show fewer" })).toBeVisible();
});
