/**
 * [INPUT]: ConnectAccountFullDialogView with a caller that opens and closes it.
 * [OUTPUT]: Browser test of the interaction: several computers are a radio list with nothing chosen, one computer compares the switch with the upgrade in columns or asks once, "Need more?" is a mailto link only where no upgrade can be offered, and a long list scrolls while the buttons stay in view.
 * [POS]: Component browser test for Bottega Connect's "switch to this computer" dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { EnvironmentId } from "@t3tools/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ConnectAccountFullDialogView } from "./ConnectAccountFullDialog";
import type { AccountFullChoice } from "./ConnectAccountFullDialog.logic";

const choice = (environmentId: string, name: string): AccountFullChoice => ({
  environmentId: EnvironmentId.make(environmentId),
  name,
  offline: false,
});

/** The caller's part: it opens the dialog, and closes it on either answer. */
function Caller({
  choices,
  onSwitch,
  upgrade = null,
  showNeedMore = false,
}: {
  readonly choices: ReadonlyArray<AccountFullChoice>;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
  readonly upgrade?: React.ReactNode;
  readonly showNeedMore?: boolean;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open again
      </button>
      <ConnectAccountFullDialogView
        open={open}
        limit={choices.length}
        choices={choices}
        upgrade={upgrade}
        showNeedMore={showNeedMore}
        onSwitch={(replacedEnvironmentId) => {
          setOpen(false);
          onSwitch(replacedEnvironmentId);
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

const upgradeButton = <button type="button">Upgrade · pay US$20 more</button>;

it("several computers are a radio list with nothing chosen, and Escape closes without a choice", async () => {
  const onSwitch = vi.fn();
  await using screen = await render(
    <Caller
      choices={[
        choice("studio", "Studio Mac"),
        choice("office", "Office PC"),
        choice("mini", "Mac mini"),
      ]}
      onSwitch={onSwitch}
    />,
  );
  const confirm = page.getByRole("button", { name: "Switch to this computer" });
  const dialog = page.getByRole("dialog");

  // Nothing is chosen for the user, and the focus is not on a button that switches.
  await expect.element(confirm).toBeDisabled();
  expect(document.activeElement instanceof HTMLButtonElement).toBe(false);
  await expect
    .element(dialog.getByText("Up to 3 computers can be on. The one you turn off stays signed in."))
    .toBeVisible();

  await page.getByRole("radio", { name: "Mac mini" }).click();
  await expect.element(confirm).toBeEnabled();
  await page.getByRole("button", { name: "Close" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(onSwitch).not.toHaveBeenCalled();

  await screen.getByRole("button", { name: "open again" }).click();
  await expect.element(confirm).toBeDisabled();
  await page.getByRole("radio", { name: "Office PC" }).click();
  await confirm.click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("office");
  await expect.element(dialog).not.toBeInTheDocument();
});

it("one computer with an upgrade offer compares the two ways in columns", async () => {
  const onSwitch = vi.fn();
  await using _screen = await render(
    <Caller
      choices={[choice("studio", "Studio Mac")]}
      onSwitch={onSwitch}
      upgrade={upgradeButton}
    />,
  );
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Basic can have 1 computer on")).toBeVisible();
  await expect.element(dialog.getByText("Use this computer instead")).toBeVisible();
  await expect.element(dialog.getByText("Keep both on")).toBeVisible();
  await expect
    .element(dialog.getByText("Studio Mac turns remote control off. It stays signed in."))
    .toBeVisible();
  await dialog.getByRole("button", { name: "Switch to this computer" }).click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("studio");
});

it("one computer without an upgrade asks once, with a mailto way to ask for more", async () => {
  const onSwitch = vi.fn();
  await using _screen = await render(
    <Caller choices={[choice("studio", "Studio Mac")]} onSwitch={onSwitch} showNeedMore />,
  );
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Switch to this computer?")).toBeVisible();
  const needMore = dialog.getByRole("link", { name: "Need more?" });
  await expect.element(needMore).toBeVisible();
  expect(needMore.element().getAttribute("href")).toBe("mailto:support@getbottega.app");
  await needMore.hover();
  await expect.element(page.getByText("support@getbottega.app")).toBeVisible();
});

it("a full Basic account with an upgrade offer does not ask for more", async () => {
  const onSwitch = vi.fn();
  await using _screen = await render(
    <Caller
      choices={[choice("studio", "Studio Mac")]}
      onSwitch={onSwitch}
      upgrade={upgradeButton}
    />,
  );
  await expect.element(page.getByRole("link", { name: "Need more?" })).not.toBeInTheDocument();
});

it("billing off does not ask for more either", async () => {
  const onSwitch = vi.fn();
  await using _screen = await render(
    <Caller choices={[choice("studio", "Studio Mac")]} onSwitch={onSwitch} />,
  );
  await expect.element(page.getByRole("link", { name: "Need more?" })).not.toBeInTheDocument();
});

it("a long list scrolls inside the dialog, and the buttons stay in view", async () => {
  await page.viewport(1280, 600);
  const onSwitch = vi.fn();
  const choices = Array.from({ length: 12 }, (_, index) =>
    choice(`computer-${index + 1}`, `Computer ${index + 1}`),
  );
  await using _screen = await render(<Caller choices={choices} onSwitch={onSwitch} />);
  const confirm = page.getByRole("button", { name: "Switch to this computer" });
  const list = page.getByRole("radiogroup").element().parentElement!;
  const inView = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  };

  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  expect(inView(confirm.element())).toBe(true);

  // The last computer is below the fold of the list. Choosing it scrolls the list, not the dialog.
  const last = page.getByRole("radio", { name: "Computer 12" });
  expect(inView(last.element())).toBe(false);
  await last.click();
  expect(list.scrollTop).toBeGreaterThan(0);
  expect(inView(confirm.element())).toBe(true);
  await confirm.click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("computer-12");
});
