/**
 * [INPUT]: The settings sidebar, grouped navigation, and browser input events.
 * [OUTPUT]: Checks for keyboard search, tab order, and accessible group names.
 * [POS]: Browser coverage for the settings sidebar navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { SettingsSidebarNav } from "./SettingsSidebarNav";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { settingsNavGroups, type SettingsSearchItem } from "./settingsSearch";

const THEME_ITEM: SettingsSearchItem = { id: "theme", title: "Theme", to: "/settings/appearance" };
const settingsSearch = vi.hoisted((): { items: ReadonlyArray<SettingsSearchItem> } => ({
  items: [],
}));

function setup(items: ReadonlyArray<SettingsSearchItem> = [THEME_ITEM]) {
  settingsSearch.items = items;
}

vi.mock("./useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => settingsSearch.items,
  useHasSecretProvidersEnvironment: () => false,
  useHasMcpGatewayEnvironment: () => false,
}));
vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));

it("ignores composing keys in the search", async () => {
  setup();
  await using screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
  const search = page.getByRole("combobox", { name: "Search settings" });
  await search.fill("theme");
  await expect.element(page.getByRole("option", { name: /Theme/ })).toBeVisible();

  for (const composition of [
    { key: "Enter", isComposing: true, keyCode: 13 },
    { key: "Enter", isComposing: false, keyCode: 229 },
    { key: "Escape", isComposing: true, keyCode: 27 },
    { key: "Escape", isComposing: false, keyCode: 229 },
    { key: "ArrowDown", isComposing: true, keyCode: 40 },
    { key: "ArrowUp", isComposing: true, keyCode: 38 },
  ]) {
    const event = new KeyboardEvent("keydown", { ...composition, bubbles: true, cancelable: true });
    await act(() => search.element().dispatchEvent(event));
    expect(event.defaultPrevented, JSON.stringify(composition)).toBe(false);
    expect(screen.router?.state.location.pathname).toBe("/settings/general");
    await expect.element(search).toHaveValue("theme");
  }

  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/settings/appearance"),
  );
});

function renderNav() {
  return render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
}

async function tabFromSearch(count: number) {
  await userEvent.click(page.getByRole("combobox", { name: "Search settings" }));
  const stops: string[] = [];
  for (let step = 0; step < count; step += 1) {
    await userEvent.tab();
    const stop = document.activeElement?.getAttribute("data-settings-section");
    if (!stop) break;
    stops.push(stop);
  }
  return stops;
}

it("moves Tab through every settings section", async () => {
  setup();
  await page.viewport(1280, 800);
  await using _screen = await renderNav();

  // bottega: The top sidebar Account Card precedes the lower settings nav groups when unified Connect is active.
  const expected = [
    ...(isHidden("environments-page") ? ["/settings/access"] : []),
    ...settingsNavGroups(false, false).flatMap((group) => group.paths),
  ];
  expect(await tabFromSearch(expected.length)).toEqual(expected);
});
