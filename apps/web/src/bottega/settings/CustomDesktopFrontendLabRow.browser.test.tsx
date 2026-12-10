/**
 * [INPUT]: LabsSettingsPanel, desktopBridge window stub, client settings test helpers, and vitest browser userEvent.
 * [OUTPUT]: Browser tests verifying that Custom desktop frontend renders only on desktop, defaults off, and persists toggle updates via desktopBridge.
 * [POS]: Browser coverage for apps/web/src/bottega/settings/CustomDesktopFrontendLabRow in Settings -> Labs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { LabsSettingsPanel } from "~/components/settings/LabsSettingsPanel";
import { SettingsScopeProvider } from "~/components/settings/SettingsScopeContext";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "~/hooks/useSettings";
import { render } from "../../../test/render";

function renderLabs() {
  return render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <LabsSettingsPanel />
    </SettingsScopeProvider>,
  );
}

function withDesktopBridge(setClientSettings: (settings: ClientSettings) => Promise<void>) {
  const previous = window.desktopBridge;
  Object.defineProperty(window, "desktopBridge", {
    configurable: true,
    writable: true,
    value: {
      getClientSettings: async () => getClientSettings(),
      setClientSettings,
      getLocalEnvironmentBootstraps: () => [],
    },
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

describe("CustomDesktopFrontendLabRow", () => {
  it("stays hidden in browser sessions without desktopBridge", async () => {
    __resetClientSettingsPersistenceForTests();
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, language: "en" });
    await using screen = await renderLabs();

    await expect
      .element(screen.getByRole("switch", { name: "Custom desktop frontend" }))
      .not.toBeInTheDocument();
  });

  it("defaults off on desktop and persists toggling on and off through desktopBridge", async () => {
    const persisted: ClientSettings[] = [];
    const setClientSettings = vi.fn(async (next: ClientSettings) => {
      persisted.push(next);
    });
    __resetClientSettingsPersistenceForTests();
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, language: "en" });
    using _bridge = withDesktopBridge(setClientSettings);
    await using screen = await renderLabs();

    const toggle = screen.getByRole("switch", { name: "Custom desktop frontend" });
    await expect.element(toggle).toHaveAttribute("aria-checked", "false");

    await userEvent.click(toggle);
    await expect.element(toggle).toHaveAttribute("aria-checked", "true");
    await vi.waitFor(() => {
      expect(persisted.at(-1)?.customDesktopFrontendEnabled).toBe(true);
    });

    await userEvent.click(toggle);
    await expect.element(toggle).toHaveAttribute("aria-checked", "false");
    await vi.waitFor(() => {
      expect(persisted.at(-1)?.customDesktopFrontendEnabled).toBe(false);
    });
  });
});
