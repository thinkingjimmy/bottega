import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { createModelCapabilities } from "@t3tools/shared/model";
import { useState } from "react";
import { createPortal } from "react-dom";
import { expect, it } from "vite-plus/test";
// bottega: Exercise the portaled choices and the actual slider animation.
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { OwnerWindowContext } from "../../lib/ownerWindow";
import { PortalContainerContext } from "../ui/portal-container";
import {
  ComposerEffortColumn,
  ComposerPickerFooter,
  describeComposerEffort,
} from "./ComposerModelEffort";
import type { TraitsSelectionInput } from "./TraitsPicker";

// Shaped like Devin over ACP: its session mode comes first, and its reasoning id is its own.
const models: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "fusion",
    name: "Fusion (Claude Opus 5.5 Medium + SWE-2 High)",
    isCustom: false,
    capabilities: createModelCapabilities({
      optionDescriptors: [
        {
          id: "mode",
          label: "Session Mode",
          type: "select",
          currentValue: "bypass",
          options: [
            { id: "code", label: "Code" },
            { id: "plan", label: "Plan" },
            { id: "bypass", label: "Bypass Permissions" },
          ],
        },
        {
          id: "thought_level",
          label: "Thinking",
          type: "select",
          role: "reasoning",
          currentValue: "medium",
          options: [
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High" },
          ],
        },
        {
          id: "serviceTier",
          label: "Service tier",
          type: "select",
          currentValue: "standard",
          options: [
            { id: "standard", label: "Standard" },
            { id: "fast", label: "Fast" },
            // bottega: Both accelerated tiers share the same streaks.
            { id: "ultrafast", label: "Ultrafast" },
          ],
        },
        { id: "auto_approve", label: "Auto-approve tools", type: "boolean", currentValue: false },
      ],
    }),
  },
];

function traitsInput(
  modelOptions: ReadonlyArray<ProviderOptionSelection>,
  onModelOptionsChange: (next: ReadonlyArray<ProviderOptionSelection> | undefined) => void,
): TraitsSelectionInput {
  return {
    provider: ProviderDriverKind.make("acpRegistry"),
    instanceId: ProviderInstanceId.make("devin"),
    models,
    model: "fusion",
    modelOptions,
    onModelOptionsChange,
  };
}

function Column() {
  const [options, setOptions] = useState<ReadonlyArray<ProviderOptionSelection>>([]);
  const traits = traitsInput(options, (next) => setOptions(next ?? []));
  return (
    <>
      <div data-model-picker-effort>
        <ComposerEffortColumn traits={traits} />
      </div>
      <ComposerPickerFooter traits={traits} />
      <p role="status">{describeComposerEffort(traits, "bars", "sm").suffix}</p>
    </>
  );
}

it("draws an agent's reasoning as bars and keeps its mode out of the levels", async () => {
  await using screen = await render(<Column />, { router: false }); // no routes involved
  const status = screen.getByRole("status");
  expect(status.element().querySelector("[data-composer-effort-glyph]")).not.toBeNull();
  await expect.element(status).toHaveTextContent("");

  // The levels are one stepped slider; the mode is not one of its stops.
  const slider = screen.getByRole("slider", { name: "Reasoning effort" });
  await expect.element(slider).toHaveAttribute("aria-valuemax", "2");
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");
  await expect.element(screen.getByRole("radio", { name: "Plan" })).not.toBeInTheDocument();

  // Left and Right step the level and End jumps to the top.
  await userEvent.tab();
  await expect.element(slider).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(slider).toHaveAttribute("aria-valuetext", "High");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Low");
  await userEvent.keyboard("{End}");
  await expect.element(slider).toHaveAttribute("aria-valuetext", "High");
  await expect.element(slider).toHaveFocus();

  // bottega: Short settings stay visible. Long choices open above the same panel.
  await userEvent.click(screen.getByRole("button", { name: /Session Mode/ }));
  await userEvent.click(page.getByRole("menuitemradio", { name: /Plan/ }));
  await expect
    .element(screen.getByRole("button", { name: /Session Mode/ }))
    .toHaveTextContent("Plan");
  await userEvent.click(screen.getByRole("switch", { name: "Auto-approve tools" }));
  await expect.element(screen.getByRole("switch", { name: "Auto-approve tools" })).toBeChecked();
  await expect.element(slider).toHaveAttribute("aria-valuetext", "High");
});

// bottega: Speed changes the playback rate without restarting the animation.
it("keeps the running streaks when speed changes and stops them on Standard", async () => {
  await using screen = await render(<Column />, { router: false }); // no routes involved
  const slider = screen.getByRole("slider", { name: "Reasoning effort" });
  const streaks = () =>
    screen.container
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === "bottega-reasoning-streak",
      );
  await userEvent.tab();
  await userEvent.keyboard("{End}");
  expect(streaks()).toHaveLength(0);
  await userEvent.keyboard("{ArrowLeft}");
  await userEvent.click(screen.getByRole("radio", { name: "Fast" }));
  const fast = streaks();
  expect(fast.length).toBeGreaterThan(0);
  expect(fast.every((motion) => motion.playbackRate === 1)).toBe(true);
  await userEvent.click(screen.getByRole("radio", { name: "Ultrafast" }));
  await Promise.all(fast.map((motion) => motion.ready));
  const ultra = streaks();
  expect(ultra).toHaveLength(fast.length);
  for (const motion of fast) {
    expect(ultra).toContain(motion);
    expect(motion.playbackRate).toBe(1.6);
  }
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");
  // At the first stop, the thumb covers the fill and carries one moving glint.
  await userEvent.click(slider);
  await userEvent.keyboard("{Home}");
  await expect.element(slider).toHaveAttribute("aria-valuetext", "Low");
  const compact = streaks();
  expect(compact).toHaveLength(1);
  await compact[0]!.ready;
  expect(compact[0]!.playbackRate).toBe(1.6);
  await userEvent.click(screen.getByRole("radio", { name: "Standard" }));
  expect(streaks()).toHaveLength(0);
});

it("moves between reasoning effort levels with arrow keys in a thread pop-out", async () => {
  const popoutWindow = window.open("about:blank", "", "popup,width=480,height=320");
  if (popoutWindow === null) throw new Error("expected pop-out window to open");
  using _popout = { [Symbol.dispose]: () => popoutWindow.close() };
  await using _screen = await render(
    createPortal(
      <OwnerWindowContext value={popoutWindow}>
        <PortalContainerContext value={popoutWindow.document.body}>
          <Column />
        </PortalContainerContext>
      </OwnerWindowContext>,
      popoutWindow.document.body,
    ),
    { router: false },
  );

  const slider = popoutWindow.document.querySelector<HTMLElement>('[role="slider"]');
  if (slider === null) throw new Error("expected reasoning slider");
  slider.focus();
  expect(popoutWindow.document.activeElement).toBe(slider);
  expect(slider.getAttribute("aria-valuetext")).toBe("Medium");

  const press = (key: string) =>
    act(async () => {
      const PopoutKeyboardEvent = (popoutWindow as typeof window).KeyboardEvent;
      popoutWindow.document.activeElement?.dispatchEvent(
        new PopoutKeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });

  await press("ArrowRight");
  expect(slider.getAttribute("aria-valuetext")).toBe("High");

  await press("ArrowLeft");
  expect(slider.getAttribute("aria-valuetext")).toBe("Medium");
});
