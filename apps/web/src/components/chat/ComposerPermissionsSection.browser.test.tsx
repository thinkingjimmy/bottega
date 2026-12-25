/**
 * [INPUT]: The styled composer picker, supported modes, browser input, and a controlled dismissal timer.
 * [OUTPUT]: Browser checks for permission selection, managed limits, shortcuts, and focus return.
 * [POS]: Interaction coverage for the composer permission picker.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";

import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// bottega: Control when the permission menu commits the pending selection.
import { act, fakeTimers, render } from "../../../test/render";
import { ComposerHandleContext, type ComposerHandleRef } from "../../composerHandleContext";
import { OwnerWindowContext } from "../../lib/ownerWindow";
import { ComposerContextPermissions } from "../ComposerContextPermissions";
import { PortalContainerContext } from "../ui/portal-container";
import { CompactComposerControlsMenu } from "./CompactComposerControlsMenu";
import { markOpenToPermissions } from "./composerEventScope";
import { ComposerFooterModeControls } from "./ComposerFooterControls";
import { resolveRuntimeModeOption, runtimeModeOptions } from "./runtimeModeConfig";

const options = runtimeModeOptions.map((mode) => resolveRuntimeModeOption(mode));

function OverflowMenu({
  initialMode = "full-access",
  choices = options,
}: {
  initialMode?: RuntimeMode;
  choices?: typeof options;
}) {
  const [mode, setMode] = useState<RuntimeMode>(initialMode);
  return (
    <>
      <CompactComposerControlsMenu
        showPermissions
        runtimeMode={mode}
        runtimeModeOptions={choices}
        onRuntimeModeChange={setMode}
      />
      <p role="status">{mode}</p>
    </>
  );
}

it("reaches Permissions with arrow keys, previews, and picks with Enter", async () => {
  await using screen = await render(<OverflowMenu />, { router: false }); // no routes involved
  const trigger = screen.getByRole("button", { name: "More composer controls" });
  await userEvent.tab();
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  const supervised = page.getByRole("menuitemradio", { name: "Supervised" });
  await expect.element(supervised).toHaveFocus();
  await expect
    .element(supervised)
    .toHaveAccessibleDescription("Ask before commands and file changes.");

  await userEvent.keyboard("{ArrowRight}");
  await expect
    .element(page.getByRole("menuitemradio", { name: "Auto-accept edits" }))
    .toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  await expect.element(page.getByRole("menuitemradio", { name: "Supervised" })).toHaveFocus();

  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(screen.getByRole("status")).toHaveTextContent("auto-accept-edits");
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
});

it("keeps the current mode checked when a restricted stop is pressed and closes on Escape", async () => {
  const reason = "Example limits threads to Auto.";
  const choices = options.map((option) =>
    option.mode === "full-access" ? { ...option, disabledReason: reason } : option,
  );
  await using screen = await render(<OverflowMenu initialMode="auto" choices={choices} />, {
    router: false,
  }); // no routes involved
  await userEvent.tab();
  await userEvent.keyboard("{ArrowDown}");
  const fullAccess = page.getByRole("menuitemradio", { name: "Full access" });
  await expect.element(fullAccess).toBeDisabled();
  await expect.element(fullAccess).toHaveAccessibleDescription(reason);
  await userEvent.click(fullAccess, { force: true });
  await expect
    .element(page.getByRole("menuitemradio", { name: "Auto", exact: true }))
    .toHaveAttribute("aria-checked", "true");
  await expect.element(page.getByText(reason, { exact: true }).last()).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(fullAccess).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "More composer controls" }))
    .toHaveFocus();
});

// The real composer menu focus rule (useComposerMenuProps), with a stub composer handle.
function withComposer(children: ReactNode) {
  const handle = { focusAtEnd: vi.fn() };
  const ref = { current: handle } as unknown as ComposerHandleRef;
  return { handle, ui: <ComposerHandleContext value={ref}>{children}</ComposerHandleContext> };
}

it("returns focus to the editor after a pick", async () => {
  const { handle, ui } = withComposer(<OverflowMenu />);
  await using screen = await render(ui, { router: false }); // no routes involved
  await userEvent.tab();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitemradio", { name: "Supervised" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("status")).toHaveTextContent("approval-required");
  await vi.waitFor(() => expect(handle.focusAtEnd).toHaveBeenCalled());
});

it("opens on the checked permission when composer.mode marked the trigger", async () => {
  await using screen = await render(<OverflowMenu />, { router: false }); // no routes involved
  const trigger = screen.getByRole("button", { name: "More composer controls" });
  markOpenToPermissions(trigger.element() as HTMLElement);
  await userEvent.click(trigger);
  await expect.element(page.getByRole("menuitemradio", { name: "Full access" })).toHaveFocus();

  // The mark is used once: a plain reopen lands on the menu's usual first focus.
  await userEvent.keyboard("{Escape}");
  await userEvent.click(trigger);
  await expect.element(page.getByRole("menuitemradio", { name: "Full access" })).not.toHaveFocus();
});

// Mirrors ComposerControlsBar: the chip shows only while the mode differs from the default.
function PermissionsChip() {
  const [mode, setMode] = useState<RuntimeMode>("approval-required");
  return (
    <div data-slot="composer-shell">
      <button type="button" data-composer-shortcut="composer.effort composer.mode">
        Model
      </button>
      {mode === "full-access" ? null : (
        <ComposerFooterModeControls
          runtimeMode={mode}
          runtimeModeOptions={options}
          accessDisplay="label"
          onRuntimeModeChange={setMode}
        />
      )}
    </div>
  );
}

it("returns focus to the editor when picking the default hides the chip", async () => {
  const { handle, ui } = withComposer(<PermissionsChip />);
  await using screen = await render(ui, { router: false }); // no routes involved
  await userEvent.click(screen.getByRole("button", { name: "Permissions: Supervised" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: "Full access" }));
  await vi.waitFor(() => expect(handle.focusAtEnd).toHaveBeenCalled());
  await expect.element(screen.getByRole("button", { name: "Model" })).not.toHaveFocus();
});

function ContextPermissions() {
  const [mode, setMode] = useState<RuntimeMode>("full-access");
  return (
    <ComposerContextPermissions
      environmentId={null}
      runtimeMode={mode}
      supportedRuntimeModes={["approval-required", "full-access"]}
      instanceId={undefined}
      cwd={null}
      onRuntimeModeChange={setMode}
    />
  );
}

it("opens permissions directly from the context strip and applies a supported mode", async () => {
  await using screen = await render(<ContextPermissions />, { router: false }); // no routes involved
  await userEvent.click(screen.getByRole("button", { name: "Permissions: Full access" }));
  await expect
    .element(page.getByRole("menuitemradio", { name: "Full access" }))
    .toHaveAttribute("aria-checked", "true");
  await expect
    .element(page.getByRole("menuitemradio", { name: "Auto", exact: true }))
    .not.toBeInTheDocument();
  await userEvent.click(page.getByRole("menuitemradio", { name: "Supervised" }));
  const trigger = screen.getByRole("button", { name: "Permissions: Supervised" });
  await expect.element(trigger).toBeVisible();
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .not.toBeInTheDocument();
  await userEvent.click(trigger);
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
});

it("keeps hover preview stable when radio-item blur fires inside the track and omits the Permissions eyebrow", async () => {
  await using screen = await render(<OverflowMenu initialMode="auto" />, { router: false }); // no routes involved
  await userEvent.click(screen.getByRole("button", { name: "More composer controls" }));
  const details = page.getByRole("group", { name: "Permissions" });
  await expect.element(details).toBeVisible();
  expect(
    document.querySelector("[data-composer-permissions]")?.textContent?.includes("Permissions"),
  ).toBe(false);

  const editStop = page.getByRole("menuitemradio", { name: "Auto-accept edits" });
  await userEvent.hover(editStop);
  await vi.waitFor(() =>
    expect(document.querySelector('[data-slot="permission-details"]')?.textContent).toContain(
      "Auto-accept edits",
    ),
  );

  // Simulates Base UI blurring the 32px radio item while the pointer stays inside the track.
  const editEl = editStop.element() as HTMLElement;
  editEl.focus();
  editEl.blur();
  expect(document.querySelector('[data-slot="permission-details"]')?.textContent).toContain(
    "Auto-accept edits",
  );
});

it("lets a picked stop settle before closing and can be redirected by another click", async () => {
  await using screen = await render(<OverflowMenu initialMode="auto" />, { router: false }); // no routes involved
  const trigger = screen.getByRole("button", { name: "More composer controls" });
  await userEvent.click(trigger);
  const editStop = page.getByRole("menuitemradio", { name: "Auto-accept edits" });
  const supervisedStop = page.getByRole("menuitemradio", { name: "Supervised" });

  // bottega: The second click must reach the menu during the first selection's settling period.
  using _timers = fakeTimers();
  await userEvent.click(editStop);
  expect(editStop.element()).toHaveAttribute("aria-checked", "true");
  expect(trigger.element()).toHaveAttribute("aria-expanded", "true");

  await userEvent.click(supervisedStop);
  await act(() => vi.runOnlyPendingTimers());
  expect(screen.getByRole("status").element()).toHaveTextContent("approval-required");
  expect(trigger.element()).toHaveAttribute("aria-expanded", "false");
});

it("focuses the checked permission and navigates with Left and Right arrows in a thread pop-out", async () => {
  const popoutWindow = window.open("about:blank", "", "popup,width=480,height=320");
  if (popoutWindow === null) throw new Error("expected pop-out window to open");
  using _popout = { [Symbol.dispose]: () => popoutWindow.close() };
  await using _screen = await render(
    createPortal(
      <OwnerWindowContext value={popoutWindow}>
        <PortalContainerContext value={popoutWindow.document.body}>
          <OverflowMenu />
        </PortalContainerContext>
      </OwnerWindowContext>,
      popoutWindow.document.body,
    ),
    { router: false },
  );

  const trigger = popoutWindow.document.querySelector<HTMLButtonElement>("button");
  if (trigger === null) throw new Error("expected pop-out menu trigger");
  markOpenToPermissions(trigger);
  await act(async () => {
    trigger.click();
  });

  await vi.waitFor(() => {
    expect(popoutWindow.document.activeElement?.getAttribute("aria-label")).toBe("Full access");
  });

  const press = (key: string) =>
    act(async () => {
      const PopoutKeyboardEvent = (popoutWindow as typeof window).KeyboardEvent;
      popoutWindow.document.activeElement?.dispatchEvent(
        new PopoutKeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });

  await press("ArrowLeft");
  expect(popoutWindow.document.activeElement?.getAttribute("aria-label")).toBe("Auto");

  await press("ArrowRight");
  expect(popoutWindow.document.activeElement?.getAttribute("aria-label")).toBe("Full access");
});
