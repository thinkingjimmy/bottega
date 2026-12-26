/**
 * [INPUT]: SidebarAppearanceSection, client settings test setter, and vitest browser userEvent.
 * [OUTPUT]: Browser tests verifying tab-free Customize sidebar controls (thread organization, footer usage display, presets, uniform height), Level 2 custom lanes drill-in, and live preview updates.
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
  it("opens a standalone mobile editor without a preview or a save step", async () => {
    setup();
    await page.viewport(390, 844);
    await using screen = await renderSection();
    const entry = screen.getByRole("button", { name: "Customize sidebar" });
    await userEvent.click(entry);
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByTestId("sidebar-appearance-preview")).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("radio", { name: "Projects", exact: true }));
    await userEvent.click(dialog.getByRole("radio", { name: "Custom", exact: true }));
    await userEvent.click(dialog.getByRole("button", { name: "Add Environment to second line" }));
    await expect.element(dialog.getByRole("button", { name: "Done" })).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Back" }));
    await expect
      .element(dialog.getByRole("radio", { name: "Custom", exact: true }))
      .toHaveAttribute("aria-checked", "true");
    await userEvent.click(dialog.getByRole("button", { name: "Back" }));
    await expect.element(entry.getByText("Projects · Custom")).toBeVisible();
  });
  it("applies built-in row presets and keeps preset selection when uniform card height toggles", async () => {
    setup();
    await page.viewport(1280, 900);
    await using screen = await renderSection();

    const minimalBtn = screen.getByRole("radio", { name: "Minimal", exact: true });
    const compactBtn = screen.getByRole("radio", { name: "Compact", exact: true });
    const heightSwitch = screen.getByRole("radio", { name: "Keep empty rows" });

    await expect.element(minimalBtn).toHaveAttribute("aria-checked", "true");
    await userEvent.click(compactBtn);
    await expect.element(compactBtn).toHaveAttribute("aria-checked", "true");

    let layout = resolveSidebarRowLayout(getClientSettings().sidebarRowLayout);
    expect(detectSidebarRowPreset(layout)).toBe("compact");
    expect(isUniformCardHeight(layout)).toBe(false);
    const compactSetAt = getClientSettings().sidebarRowLayoutSetAt;
    expect(compactSetAt).not.toBe("");

    await userEvent.click(heightSwitch);
    await expect.element(heightSwitch).toHaveAttribute("aria-checked", "true");
    await expect.element(compactBtn).toHaveAttribute("aria-checked", "true");

    layout = resolveSidebarRowLayout(getClientSettings().sidebarRowLayout);
    expect(detectSidebarRowPreset(layout)).toBe("compact");
    expect(isUniformCardHeight(layout)).toBe(true);
  });

  it("selects a Working preview row and renders its template like the rest of the inbox", async () => {
    setup();
    await page.viewport(1280, 900);
    await using screen = await renderSection();
    await userEvent.click(screen.getByRole("radio", { name: "Dev", exact: true }));
    const preview = screen.getByTestId("sidebar-appearance-preview");
    const working = preview.getByText("Optimize large diff virtual scroll");
    await userEvent.click(working);
    const selected = preview.element().querySelectorAll('[aria-pressed="true"]');
    expect(selected).toHaveLength(1);
    expect(selected[0]?.textContent).toContain("perf/diff-scroll");
  });

  it("drills into Level 2 custom lanes without changing the preview frame, supports keyboard and pointer editing, and steps back", async () => {
    setup();
    await page.viewport(1280, 900);
    await using screen = await renderSection();

    const preview = screen.getByTestId("sidebar-appearance-preview");
    await expect.element(preview).not.toHaveAttribute("data-zoomed");

    await userEvent.click(screen.getByRole("radio", { name: "Custom" }));

    await expect.element(preview).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Back" })).toBeVisible();

    // Pointer drag reorders a chip directly inside the embedded Level 2 lanes.
    await userEvent.dragAndDrop(
      screen.getByRole("button", { name: "Move Spacer" }).first(),
      screen.getByRole("button", { name: "Move Thread title" }),
      { steps: 10 },
    );

    const topKeys = resolveSidebarRowLayout(getClientSettings().sidebarRowLayout).top.map(
      (token) => token.key,
    );
    expect(topKeys).toEqual(["projectIcon", "spacer-0", "title", "time"]);

    // Reset restores default lanes while staying in Level 2, and Back returns to Level 1 overview.
    const beforeResetSetAt = getClientSettings().sidebarRowLayoutSetAt;
    await userEvent.click(screen.getByRole("button", { name: "Reset", exact: true }));
    expect(
      detectSidebarRowPreset(resolveSidebarRowLayout(getClientSettings().sidebarRowLayout)),
    ).toBe("minimal");
    expect(getClientSettings().sidebarRowLayoutSetAt > beforeResetSetAt).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await expect.element(preview).not.toHaveAttribute("data-zoomed");
  });

  it("applies folder details without a second switch and remembers each template", async () => {
    setup({ boringSidebarEnabled: true });
    await page.viewport(976, 560);
    await using screen = await renderSection();
    const radio = (name: string) => screen.getByRole("radio", { name, exact: true });
    await expect
      .element(screen.getByRole("switch", { name: "Two-line folder rows" }))
      .not.toBeInTheDocument();
    await userEvent.click(radio("Custom"));
    await userEvent.click(screen.getByRole("button", { name: "Add Environment to second line" }));
    await expect
      .element(screen.getByTestId("sidebar-appearance-preview").getByText("Studio Mac").first())
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await expect.element(radio("Custom")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(radio("Inbox · One list"));
    await expect.element(radio("Minimal")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(radio("Standard"));
    await userEvent.click(radio("Inbox · Working group"));
    await expect.element(radio("Standard")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(radio("Projects"));
    await expect.element(radio("Custom")).toHaveAttribute("aria-checked", "true");
  });

  it("switches thread organization and footer usage display via keyboard radio groups and updates the live preview footer", async () => {
    setup();
    await page.viewport(1280, 900);
    await using screen = await renderSection();

    // Confetti on settle lives in Interface settings, not inside Customize sidebar.
    await expect
      .element(screen.getByRole("switch", { name: "Confetti on settle" }))
      .not.toBeInTheDocument();

    // Thread organization uses roving radio-group keyboard navigation and keeps the same settings visible.
    const inboxRadio = screen.getByRole("radio", { name: "Inbox · Working group", exact: true });
    const projectsRadio = screen.getByRole("radio", { name: "Projects", exact: true });
    await expect.element(inboxRadio).toHaveAttribute("aria-checked", "true");
    await expect.element(inboxRadio).toHaveAttribute("tabindex", "0");
    await expect.element(projectsRadio).toHaveAttribute("tabindex", "-1");
    await expect
      .element(screen.getByRole("switch", { name: "Working section" }))
      .not.toBeInTheDocument();

    inboxRadio.element().focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(projectsRadio).toHaveAttribute("aria-checked", "true");
    expect(getClientSettings().boringSidebarEnabled).toBe(true);
    await expect
      .element(screen.getByRole("switch", { name: "Two-line folder rows" }))
      .not.toBeInTheDocument();

    // Footer usage display switches the actual preview footer from agent rings to the Usage icon button via arrow key.
    const previewFooter = screen.getByTestId("sidebar-preview-footer");
    const buttonRadio = screen.getByRole("radio", { name: "Button", exact: true });
    const ringsRadio = screen.getByRole("radio", { name: "Rings", exact: true });
    await expect.element(ringsRadio).toHaveAttribute("aria-checked", "true");
    await expect.element(ringsRadio).toHaveAttribute("tabindex", "0");
    await expect.element(buttonRadio).toHaveAttribute("tabindex", "-1");
    expect(previewFooter.element().querySelectorAll("[data-sidebar-agent-ring]").length).toBe(3);
    expect(previewFooter.element().querySelector("[data-preview-usage-button]")).toBeNull();

    ringsRadio.element().focus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(buttonRadio).toHaveAttribute("aria-checked", "true");
    expect(getClientSettings().sidebarUsageStyle).toBe("button");
    expect(previewFooter.element().querySelectorAll("[data-sidebar-agent-ring]").length).toBe(0);
    expect(previewFooter.element().querySelector("[data-preview-usage-button]")).not.toBeNull();
  });
});
