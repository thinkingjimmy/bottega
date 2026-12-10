import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ComposerContextLabel } from "../ComposerContextLabel";
import { ComposerControl } from "./ComposerControl";
import { ComposerSurface } from "./ComposerSurface";
import { ProviderModelPicker } from "./ProviderModelPicker";

// bottega: Narrow composers keep only the agent icon for the model picker and only icons for checkout/branch labels.
it("collapses composer model and context labels to icons only inside a narrow composer surface", async () => {
  const instanceId = ProviderInstanceId.make("codex");
  const entries = deriveProviderInstanceEntries([
    {
      instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: [{ slug: "gpt-5.4", name: "GPT-5.4", isCustom: false, capabilities: {} }],
      slashCommands: [],
      skills: [],
    },
  ]);

  const container = document.createElement("div");
  container.style.width = "340px";
  await using screen = await render(
    <ComposerSurface.Shell>
      <ComposerSurface.ContextStrip>
        <ComposerControl size="xs" data-testid="checkout-control">
          <span className="inline-block size-3 shrink-0" />
          <ComposerContextLabel>Current checkout</ComposerContextLabel>
        </ComposerControl>
        <ComposerControl size="xs" data-testid="branch-control">
          <span className="inline-block size-3 shrink-0" />
          <ComposerContextLabel>main</ComposerContextLabel>
        </ComposerControl>
      </ComposerSurface.ContextStrip>
      <div className="flex items-center">
        <ProviderModelPicker
          environmentId={null}
          isComposerOwned
          activeInstanceId={instanceId}
          model="gpt-5.4"
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={new Map([[instanceId, entries[0]!.models]])}
          triggerSuffix={<span>Medium</span>}
          triggerDetail="Medium"
          onInstanceModelChange={() => {}}
        />
      </div>
    </ComposerSurface.Shell>,
    { container },
  );

  const picker = screen.container.querySelector<HTMLElement>("[data-chat-provider-model-picker]")!;
  const label = picker.querySelector<HTMLElement>(
    '[data-chat-provider-model-picker-label="true"]',
  )!;
  const suffix = screen.getByText("Medium").element();
  const checkoutControl = screen.getByTestId("checkout-control").element();
  const branchControl = screen.getByTestId("branch-control").element();

  expect(picker.getBoundingClientRect().width).toBeLessThanOrEqual(40);
  expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  expect(suffix.getBoundingClientRect().width).toBe(0);
  expect(checkoutControl.getBoundingClientRect().width).toBeLessThanOrEqual(36);
  expect(branchControl.getBoundingClientRect().width).toBeLessThanOrEqual(36);

  container.style.width = "520px";
  await vi.waitFor(() => {
    expect(picker.getBoundingClientRect().width).toBeGreaterThan(80);
    expect(suffix.getBoundingClientRect().width).toBeGreaterThan(20);
    expect(checkoutControl.getBoundingClientRect().width).toBeGreaterThan(80);
    expect(branchControl.getBoundingClientRect().width).toBeGreaterThan(40);
  });
});
