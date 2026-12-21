/**
 * [INPUT]: ConnectAccountFullDialogView with a caller that opens and closes it.
 * [OUTPUT]: Browser test of the interaction: a choice and one click hand the chosen computer to the caller, Cancel hands it nothing, each opening starts without an earlier choice, and a long list scrolls while both buttons stay in view.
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
}: {
  readonly choices: ReadonlyArray<AccountFullChoice>;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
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
        onSwitch={(replacedEnvironmentId) => {
          setOpen(false);
          onSwitch(replacedEnvironmentId);
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

it("hands over the computer the user chose, nothing on Cancel, and keeps no choice between openings", async () => {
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
  const dialog = page.getByRole("alertdialog");

  // With several computers on, none is chosen for the user.
  await expect.element(confirm).toBeDisabled();
  await page.getByRole("radio", { name: "Mac mini" }).click();
  await expect.element(confirm).toBeEnabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(onSwitch).not.toHaveBeenCalled();

  await screen.getByRole("button", { name: "open again" }).click();
  await expect.element(confirm).toBeDisabled();
  await page.getByRole("radio", { name: "Office PC" }).click();
  await confirm.click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("office");
  await expect.element(dialog).not.toBeInTheDocument();
});

it("a long list scrolls inside the dialog, and both buttons stay in view", async () => {
  await page.viewport(1280, 600);
  const onSwitch = vi.fn();
  const choices = Array.from({ length: 12 }, (_, index) =>
    choice(`computer-${index + 1}`, `Computer ${index + 1}`),
  );
  await using _screen = await render(<Caller choices={choices} onSwitch={onSwitch} />);
  const confirm = page.getByRole("button", { name: "Switch to this computer" });
  const cancel = page.getByRole("button", { name: "Cancel" });
  const list = page.getByRole("radiogroup").element().parentElement!;
  const inView = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  };

  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  expect(inView(confirm.element())).toBe(true);
  expect(inView(cancel.element())).toBe(true);

  // The last computer is below the fold of the list. Choosing it scrolls the list, not the dialog.
  const last = page.getByRole("radio", { name: "Computer 12" });
  expect(inView(last.element())).toBe(false);
  await last.click();
  expect(list.scrollTop).toBeGreaterThan(0);
  expect(inView(confirm.element())).toBe(true);
  await confirm.click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("computer-12");
});
