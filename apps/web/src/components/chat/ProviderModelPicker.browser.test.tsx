import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it, vi } from "vite-plus/test";

// bottega: Exercise the docked picker through its portaled controls.
import { useState } from "react";
import { ReasoningSlider } from "~/bottega/composer/ReasoningSlider";
import { page, userEvent } from "vite-plus/test/browser";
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

// bottega: Keep a scrollable provider, an overflow provider, and one unique single-key match.
function DockedPicker() {
  const entries = deriveProviderInstanceEntries(
    Array.from({ length: 8 }, (_, i) => ({
      instanceId: ProviderInstanceId.make(`account-${i}`),
      displayName: `Account ${i}`,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready" as const,
      auth: { status: "authenticated" as const },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: [
        `Model ${i}`,
        ...(i === 0 ? Array.from({ length: 64 }, (_, index) => `Option ${index}`) : []),
        ...(i === 6 ? ["Zebra"] : []),
      ].map((name) => ({
        slug: name.toLowerCase().replace(" ", "-"),
        name,
        isCustom: false,
        capabilities: {},
      })),
      slashCommands: [],
      skills: [],
    })),
  );
  const [choice, setChoice] = useState({ instanceId: entries[0]!.instanceId, model: "model-0" });
  return (
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={choice.instanceId}
      model={choice.model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={new Map(entries.map((entry) => [entry.instanceId, entry.models]))}
      triggerAriaLabel="Choose model"
      effortColumn={
        <ReasoningSlider
          label="Effort"
          speed={null}
          options={[
            { id: "low", label: "Low" },
            { id: "high", label: "High" },
          ]}
          value="low"
          onPick={() => {}}
        />
      }
      onInstanceModelChange={(instanceId, model) => setChoice({ instanceId, model })}
    />
  );
}

// bottega: Searching across providers keeps the panel in place and restores the browsed tab.
it("returns to an overflow provider after searching across the catalog", async () => {
  await using screen = await render(<DockedPicker />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  await page.getByRole("button", { name: "More providers" }).click();
  await page.getByRole("menuitem", { name: "Account 7" }).click();
  const selected = page.getByRole("button", { name: "Account 7" });
  await expect.element(selected).toHaveAttribute("aria-pressed", "true");
  const row = page.getByRole("option", { name: /Model 7/ });
  await expect.element(row).toBeVisible();
  const top = row.element().getBoundingClientRect().top;
  await page.getByRole("button", { name: "Search models" }).click();
  const search = page.getByPlaceholder("Search models...");
  await expect.element(search).toHaveFocus();
  expect(row.element().getBoundingClientRect().top).toBeCloseTo(top, 0);
  await userEvent.keyboard("model-0");
  await expect.element(page.getByRole("option", { name: /Model 0/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(selected).toHaveAttribute("aria-pressed", "true");
  await expect.element(row).toBeVisible();

  // Typing reopens search. Picking a result follows its provider instead of restoring the old tab.
  await userEvent.keyboard("model-6");
  await expect.element(search).toHaveValue("model-6");
  await page.getByRole("option", { name: /Model 6/ }).click();
  await expect
    .element(page.getByRole("button", { name: "Account 6" }))
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
});

// bottega: The row under keyboard focus must follow its model when a filtered list is replaced.
it("restores the keyboard row after cancelling search and after choosing a result", async () => {
  await using screen = await render(<DockedPicker />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  await userEvent.keyboard("{ArrowDown}".repeat(34));
  const previous = page.getByRole("option", { name: /Option 33/ });
  await expect.element(previous).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("z");
  await expect.element(page.getByRole("option", { name: /Zebra/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(previous).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Enter}");
  await expect.element(previous).toHaveAttribute("aria-selected", "true");
  const slider = page.getByRole("slider");
  await expect.element(slider).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}option-58{Enter}");
  await expect.element(slider).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  const picked = page.getByRole("option", { name: /Option 58/ });
  await expect.element(picked).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Enter}");
  await expect.element(picked).toHaveAttribute("aria-selected", "true");
});

// bottega: A single letter typed from another control must highlight the first matching model.
it("starts a single-key search from the effort slider", async () => {
  await using screen = await render(<DockedPicker />);
  const trigger = screen.getByRole("button", { name: "Choose model" });
  await trigger.click();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await page.getByRole("slider").click();
  await userEvent.keyboard("z");
  const match = page.getByRole("option", { name: /Zebra/ });
  await expect.element(match).toHaveAttribute("data-highlighted");
  await userEvent.keyboard("{Enter}");
  await expect.element(match).toHaveAttribute("aria-selected", "true");
});
