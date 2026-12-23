/**
 * [INPUT]: The browser import wizard with local profile fixtures and keyboard input.
 * [OUTPUT]: Coverage for independent source and destination choices when profiles change.
 * [POS]: Browser tests for the import dialog in Settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { BrowserImportWizard } from "~/components/settings/BrowserImportWizard";

const source = {
  id: "chrome",
  name: "Chrome",
  profiles: [
    { directory: "Default", name: "Personal", cookieCount: 12 },
    { directory: "Profile 1", name: "Work", cookieCount: 1 },
    { directory: "Profile 2", name: "Guest" },
  ],
} as const;

function wizard(
  targetProfiles: ReadonlyArray<{ id: string; name: string }>,
  canCreateProfile = true,
) {
  return (
    <BrowserImportWizard
      source={source}
      destinationEnvironmentName="Laptop"
      targetProfiles={targetProfiles}
      canCreateProfile={canCreateProfile}
      onImport={async () => {
        throw new Error("Unexpected import");
      }}
      onClose={() => {}}
      onRefreshSource={async () => source}
      onOpenFullDiskAccessSettings={() => {}}
    />
  );
}

it("keeps the chosen source and requires a new destination when the selected profile disappears", async () => {
  const defaults = [{ id: "default", name: "Default" }];
  await using screen = await render(wizard([...defaults, { id: "work", name: "Chrome" }]));
  const target = page.getByRole("combobox");
  await expect.element(target.getByText("Chrome 2", { exact: true })).toBeVisible();

  await userEvent.click(page.getByRole("radio", { name: /Personal/ }));
  await userEvent.keyboard("{ArrowDown}");
  const submit = page.getByRole("button", { name: "Import 1 cookie", exact: true });
  await expect.element(submit).toBeEnabled();
  await userEvent.click(target);
  await userEvent.click(page.getByRole("option", { name: /Chrome.*Existing profile/ }));
  await expect.element(target).toHaveFocus();
  await expect.element(target.getByText("Existing profile")).toBeVisible();

  await screen.rerender(wizard(defaults));
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(submit).toBeDisabled();
  await userEvent.click(target);
  await userEvent.click(page.getByRole("option", { name: /Default/ }));
  await expect.element(page.getByRole("radio", { name: /Work/ })).toBeChecked();
  await expect.element(submit).toBeEnabled();
});

it("distinguishes an unknown count and requires a valid choice at the profile limit", async () => {
  const profiles = [{ id: "default", name: "Default" }];
  await using screen = await render(wizard(profiles));
  await userEvent.click(page.getByRole("radio", { name: /Guest/ }));
  const submit = page.getByRole("button", { name: "Import", exact: true });
  await expect.element(submit).toBeEnabled();

  await screen.rerender(wizard(profiles, false));
  await expect.element(submit).toBeDisabled();
  const target = page.getByRole("combobox");
  await userEvent.click(target);
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("option", { name: /Default/ })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(target.getByText("Default")).toBeVisible();
  await expect.element(submit).toBeEnabled();
});
