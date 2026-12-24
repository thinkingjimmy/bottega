/**
 * [INPUT]: CommandPalette, client settings test helpers, and window.desktopBridge stubs.
 * [OUTPUT]: Browser tests covering the three custom-frontend command palette states and recovery path.
 * [POS]: Browser coverage for apps/web/src/bottega/customFrontendPalette.ts wired through CommandPalette.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DesktopBridge } from "@t3tools/contracts/ipc";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { openCommandPalette } from "~/commandPaletteBus";
import { useCommandPaletteStore } from "~/commandPaletteStore";
import { CommandPalette } from "~/components/CommandPalette";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "~/hooks/useSettings";
import { render } from "../../test/render";

function setup(customDesktopFrontendEnabled: boolean) {
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "en",
    customDesktopFrontendEnabled,
  });
}

function withDesktopBridge(overrides: {
  readonly isCustomFrontend: () => boolean;
  readonly chooseCustomFrontend?: () => Promise<void>;
  readonly restoreBundledFrontend: () => Promise<void>;
}) {
  const previous = window.desktopBridge;
  Object.defineProperty(window, "desktopBridge", {
    configurable: true,
    writable: true,
    value: {
      getClientSettings: async () => getClientSettings(),
      setClientSettings: async () => undefined,
      getLocalEnvironmentEnabled: () => true,
      getLocalEnvironmentBootstraps: () => [],
      ...overrides,
    } as unknown as DesktopBridge,
  });
  return {
    [Symbol.dispose]() {
      Object.defineProperty(window, "desktopBridge", {
        configurable: true,
        writable: true,
        value: previous,
      });
    },
  };
}

describe("CommandPalette custom desktop frontend gating", () => {
  it("hides custom frontend actions when the Labs toggle is off and the bundled frontend is running", async () => {
    const isCustomFrontend = vi.fn(() => false);
    const chooseCustomFrontend = vi.fn(async () => undefined);
    const restoreBundledFrontend = vi.fn(async () => undefined);
    setup(false);
    using _bridge = withDesktopBridge({
      isCustomFrontend,
      chooseCustomFrontend,
      restoreBundledFrontend,
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Custom frontend" });
    await expect.element(page.getByRole("combobox")).toHaveValue("Custom frontend");
    await expect
      .element(page.getByRole("option", { name: /Custom frontend/i }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("option", { name: /Restore bundled frontend/i }))
      .not.toBeInTheDocument();

    await userEvent.fill(page.getByRole("combobox"), "Restore bundled");
    await expect
      .element(page.getByRole("option", { name: /Restore bundled frontend/i }))
      .not.toBeInTheDocument();
    expect(isCustomFrontend).toHaveBeenCalledTimes(1);
  });

  it("shows the Custom frontend submenu with Configure and Restore actions when the Labs toggle is on", async () => {
    const isCustomFrontend = vi.fn(() => false);
    const chooseCustomFrontend = vi.fn(async () => undefined);
    const restoreBundledFrontend = vi.fn(async () => undefined);
    setup(true);
    using _bridge = withDesktopBridge({
      isCustomFrontend,
      chooseCustomFrontend,
      restoreBundledFrontend,
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Custom frontend" });
    await page.getByRole("option", { name: "Custom frontend" }).click();

    const configure = page.getByRole("option", { name: "Configure…" });
    await expect.element(configure).toBeVisible();
    await expect.element(page.getByText("Restore bundled frontend")).toBeVisible();
    await expect
      .element(page.getByRole("option", { name: "Restore bundled frontend" }))
      .not.toBeInTheDocument();

    await configure.click();
    await vi.waitFor(() => expect(chooseCustomFrontend).toHaveBeenCalledTimes(1));
    expect(restoreBundledFrontend).not.toHaveBeenCalled();
  });

  it("enables Restore bundled frontend inside the submenu when the Labs toggle is on and a custom frontend is running", async () => {
    const isCustomFrontend = vi.fn(() => true);
    const chooseCustomFrontend = vi.fn(async () => undefined);
    const restoreBundledFrontend = vi.fn(async () => undefined);
    setup(true);
    using _bridge = withDesktopBridge({
      isCustomFrontend,
      chooseCustomFrontend,
      restoreBundledFrontend,
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Custom frontend" });
    await page.getByRole("option", { name: "Custom frontend" }).click();

    await expect.element(page.getByRole("option", { name: "Configure…" })).toBeVisible();
    const restore = page.getByRole("option", { name: "Restore bundled frontend" });
    await expect.element(restore).toBeVisible();
    await expect.element(restore).not.toHaveAttribute("aria-disabled", "true");

    await restore.click();
    await vi.waitFor(() => expect(restoreBundledFrontend).toHaveBeenCalledTimes(1));
    expect(chooseCustomFrontend).not.toHaveBeenCalled();
  });

  it("keeps a direct Restore bundled frontend recovery action when the Labs toggle is off while running a custom frontend", async () => {
    const isCustomFrontend = vi.fn(() => true);
    const chooseCustomFrontend = vi.fn(async () => undefined);
    const restoreBundledFrontend = vi.fn(async () => undefined);
    setup(false);
    using _bridge = withDesktopBridge({
      isCustomFrontend,
      chooseCustomFrontend,
      restoreBundledFrontend,
    });
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({ query: "Custom frontend" });
    await expect
      .element(page.getByRole("option", { name: /^Custom frontend$/ }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole("option", { name: /Configure/i })).not.toBeInTheDocument();

    const restore = page.getByRole("option", { name: "Restore bundled frontend" });
    await expect.element(restore).toBeVisible();
    await expect.element(restore).not.toHaveAttribute("aria-disabled", "true");

    await restore.click();
    await vi.waitFor(() => expect(restoreBundledFrontend).toHaveBeenCalledTimes(1));
    expect(chooseCustomFrontend).not.toHaveBeenCalled();
    expect(isCustomFrontend).toHaveBeenCalledTimes(1);
  });
});
