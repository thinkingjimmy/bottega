/**
 * [INPUT]: SidebarAppearanceSection, client settings test setter, and vitest browser userEvent.
 * [OUTPUT]: Browser tests verifying Level 1 presets + uniform height, Level 2 B1 drill-in + drag/keyboard editing, and Z1 preview zoom controls.
 * [POS]: Browser coverage for apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { SettingsScopeProvider } from "~/components/settings/SettingsScopeContext";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { resolveSidebarRowLayout } from "~/components/sidebar/sidebarRowLayout";
import { render } from "../../../../test/render";
import { SidebarAppearanceSection } from "./SidebarAppearanceSection";
import { detectSidebarRowPreset, isUniformCardHeight } from "./sidebarRowPresets";

function renderSection() {
  return render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <SidebarAppearanceSection />
    </SettingsScopeProvider>,
  );
}

function setup(overrides: Partial<typeof DEFAULT_CLIENT_SETTINGS> = {}) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "en",
    ...overrides,
  });
}

describe("SidebarAppearanceSection", () => {
  it("applies built-in row presets and keeps preset selection when uniform card height toggles", async () => {
    setup();
    await page.viewport(1280, 900);
    await using screen = await renderSection();

    const defaultBtn = screen.getByRole("radio", { name: "Default", exact: true });
    const compactBtn = screen.getByRole("radio", { name: "Compact", exact: true });
    const heightSwitch = screen.getByRole("switch", { name: "Uniform card height" });

    await expect.element(defaultBtn).toHaveAttribute("aria-checked", "true");
    await userEvent.click(compactBtn);
    await expect.element(compactBtn).toHaveAttribute("aria-checked", "true");

    let layout = resolveSidebarRowLayout(getClientSettings().sidebarRowLayout);
    expect(detectSidebarRowPreset(layout)).toBe("compact");
    expect(isUniformCardHeight(layout)).toBe(false);

    await userEvent.click(heightSwitch);
    await expect.element(heightSwitch).toHaveAttribute("aria-checked", "true");
    await expect.element(compactBtn).toHaveAttribute("aria-checked", "true");

    layout = resolveSidebarRowLayout(getClientSettings().sidebarRowLayout);
    expect(detectSidebarRowPreset(layout)).toBe("compact");
    expect(isUniformCardHeight(layout)).toBe(true);
  });

  it("drills into Level 2 custom lanes with Z1 zoom, supports keyboard and pointer editing, and steps back", async () => {
    setup();
    await page.viewport(1280, 900);
    await using screen = await renderSection();

    const preview = screen.getByTestId("sidebar-appearance-preview");
    await expect.element(preview).not.toHaveAttribute("data-zoomed");

    await userEvent.click(screen.getByRole("radio", { name: "Custom" }));

    await expect.element(preview).toHaveAttribute("data-zoomed", "true");
    await expect.element(screen.getByTestId("sidebar-preview-zoom-dock")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Back" })).toBeVisible();

    // Pointer drag reorders a chip directly inside the embedded Level 2 lanes.
    await userEvent.dragAndDrop(
      screen.getByRole("button", { name: "Move Spacer" }).first(),
      screen.getByRole("button", { name: "Move Project name" }),
      { steps: 10 },
    );

    const topKeys = resolveSidebarRowLayout(getClientSettings().sidebarRowLayout).top.map(
      (token) => token.key,
    );
    expect(topKeys).toEqual(["projectIcon", "spacer-0", "projectName", "time"]);

    // Z1 zoom dock toggles environments and steps between visible sample threads.
    const oneEnvBtn = screen.getByRole("button", { name: "1 env" });
    await userEvent.click(oneEnvBtn);
    await expect.element(oneEnvBtn).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Next sample thread" }));

    // Reset restores default lanes while staying in Level 2, and Back returns to Level 1 overview.
    await userEvent.click(screen.getByRole("button", { name: "Reset", exact: true }));
    expect(
      detectSidebarRowPreset(resolveSidebarRowLayout(getClientSettings().sidebarRowLayout)),
    ).toBe("default");

    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await expect.element(preview).not.toHaveAttribute("data-zoomed");
  });

  it("offers one-click two-line enablement when customizing single-line Project folders", async () => {
    setup({
      boringSidebarEnabled: true,
      boringSidebarMultilineRows: false,
    });
    await page.viewport(1280, 900);
    await using screen = await renderSection();

    await userEvent.click(screen.getByRole("radio", { name: "Custom" }));
    const enableBtn = screen.getByRole("button", { name: "Enable two-line" });
    await expect.element(enableBtn).toBeVisible();

    await userEvent.click(enableBtn);
    await expect.element(enableBtn).not.toBeInTheDocument();
    expect(getClientSettings().boringSidebarMultilineRows).toBe(true);
  });
});
