/**
 * [INPUT]: ConnectRemoteControlRow and ConnectAccountFullDialogView, wired the way the account wires them.
 * [OUTPUT]: Browser test of the interaction: the switch of a full account opens the dialog, a choice and one click hand the chosen computer to the account, and Cancel hands it nothing.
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
import { ConnectRemoteControlRow } from "./ConnectRemoteControlRow";

const choice = (environmentId: string, name: string, offline = false): AccountFullChoice => ({
  environmentId: EnvironmentId.make(environmentId),
  name,
  offline,
});

/**
 * This computer's switch on a full account. The account answers a turn-on with an offer and
 * a switch with a busy row; this stand-in does the same and records what it is handed.
 */
function FullAccount({
  choices,
  onTurnOn,
  onSwitch,
}: {
  readonly choices: ReadonlyArray<AccountFullChoice>;
  readonly onTurnOn: () => void;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
}) {
  const [offered, setOffered] = useState(false);
  const [switching, setSwitching] = useState(false);
  return (
    <>
      <ConnectRemoteControlRow
        state={switching ? "on" : "off"}
        busy={switching}
        pending={switching ? "switch" : null}
        unavailableReason={null}
        onTurnOn={() => {
          onTurnOn();
          setOffered(true);
        }}
        onTurnOff={async () => ({ ok: true })}
      />
      <ConnectAccountFullDialogView
        open={offered}
        limit={choices.length}
        choices={choices}
        onSwitch={(replacedEnvironmentId) => {
          setOffered(false);
          setSwitching(true);
          onSwitch(replacedEnvironmentId);
        }}
        onCancel={() => setOffered(false)}
      />
    </>
  );
}

it("a full account's switch asks which computer to turn off, and Cancel changes nothing", async () => {
  const onTurnOn = vi.fn();
  const onSwitch = vi.fn();
  await using screen = await render(
    <FullAccount
      choices={[
        choice("studio", "Studio Mac"),
        choice("office", "Office PC", true),
        choice("mini", "Mac mini"),
      ]}
      onTurnOn={onTurnOn}
      onSwitch={onSwitch}
    />,
  );
  const remoteControl = screen.getByRole("switch", { name: "Remote control" });
  const title = page.getByText("Remote control is already on for 3 computers");
  const confirm = page.getByRole("button", { name: "Switch to this computer" });

  // The switch of a full account is not disabled.
  await remoteControl.click();
  expect(onTurnOn).toHaveBeenCalledOnce();
  await expect.element(title).toBeVisible();
  await expect
    .element(page.getByText(/Your account can have 3 computers with remote control on\./))
    .toBeVisible();
  // The computer the relay cannot reach says so, and it can still be chosen.
  await expect
    .element(page.getByRole("radiogroup", { name: "Computer to turn off" }).getByText("Offline"))
    .toBeVisible();
  // With several computers on, none is chosen for the user.
  await expect.element(confirm).toBeDisabled();

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.element(title).not.toBeInTheDocument();
  expect(onSwitch).not.toHaveBeenCalled();
  await expect.element(remoteControl).not.toBeChecked();
  await expect.element(remoteControl).toBeEnabled();

  // A choice made before Cancel is not kept: each opening starts without one.
  await remoteControl.click();
  await page.getByRole("radio", { name: "Mac mini" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await remoteControl.click();
  await expect.element(confirm).toBeDisabled();

  await page.getByRole("radio", { name: "Office PC" }).click();
  await confirm.click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("office");
  // The dialog closes, and the row is busy with the switch.
  await expect.element(title).not.toBeInTheDocument();
  await expect.element(screen.getByText("Switching to this computer…")).toBeVisible();
  await expect.element(remoteControl).toBeChecked();
  await expect.element(remoteControl).toBeDisabled();
});

it("with one computer on, it is chosen already and one click switches", async () => {
  const onSwitch = vi.fn();
  await using screen = await render(
    <FullAccount
      choices={[choice("studio", "Studio Mac")]}
      onTurnOn={vi.fn()}
      onSwitch={onSwitch}
    />,
  );

  await screen.getByRole("switch", { name: "Remote control" }).click();
  await expect.element(page.getByText("Remote control is already on for 1 computer")).toBeVisible();
  await expect.element(page.getByRole("radio", { name: "Studio Mac" })).toBeChecked();
  await page.getByRole("button", { name: "Switch to this computer" }).click();
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("studio");
});
