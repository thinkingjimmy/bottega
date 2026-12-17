/**
 * [INPUT]: LabsSettingsPanel, desktopBridge settings stub, and vitest browser userEvent.
 * [OUTPUT]: Browser tests verifying the Labs Workspace layout dropdown keeps Top tab bar and Multi-column mutually exclusive.
 * [POS]: Browser coverage for apps/web/src/bottega/settings/TopTabBarLabRow in Settings -> Labs.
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

function setup(overrides: Partial<ClientSettings> = {}) {
  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "en",
    labsWarningAccepted: true,
    ...overrides,
  });
}

function renderLabs() {
  return render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <LabsSettingsPanel />
    </SettingsScopeProvider>,
  );
}

describe("TopTabBarLabRow", () => {
  it("recognizes legacy topTabBarEnabled and switches mutually exclusively between layouts", async () => {
    setup({ topTabBarEnabled: true, desktopWorkspaceLayout: "default" });
    await using screen = await renderLabs();

    const trigger = screen.getByRole("combobox", { name: "Workspace layout" });
    await expect.element(trigger).toHaveTextContent("Top tab bar");

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("option", { name: "Multi-column" }));
    await vi.waitFor(() => {
      expect(getClientSettings().desktopWorkspaceLayout).toBe("multi-column");
      expect(getClientSettings().topTabBarEnabled).toBe(false);
    });

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("option", { name: "Default" }));
    await vi.waitFor(() => {
      expect(getClientSettings().desktopWorkspaceLayout).toBe("default");
      expect(getClientSettings().topTabBarEnabled).toBe(false);
    });

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("option", { name: "Top tab bar" }));
    await vi.waitFor(() => {
      expect(getClientSettings().desktopWorkspaceLayout).toBe("top-tab-bar");
      expect(getClientSettings().topTabBarEnabled).toBe(true);
    });
  });
});
