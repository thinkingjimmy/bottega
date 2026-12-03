/**
 * [INPUT]: A sidebar App row with its actions menu, pinned and unpinned.
 * [OUTPUT]: Checks that the pin control sends the pin command with the inverted state, either way.
 * [POS]: Browser coverage for the sidebar pin wiring of useAppSidebarToggle.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, type AppSummary } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AppActionsMenu, AppSidebarMenuItem, useAppSidebarToggle } from "./appNavigation";

const runAppCommand = vi.hoisted(() => vi.fn());
vi.mock("./appRpc", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    runAppCommand,
    pinApp: { permissionAtom: () => Atom.make(true) },
    appList: vi.fn(),
  };
});

const environmentId = EnvironmentId.make("environment-1");

const app = (pinned: boolean): AppSummary => ({
  projectId: ProjectId.make("project-1"),
  appId: "ledger",
  projectName: "Demo",
  name: "Ledger",
  description: "",
  icon: "notebook-pen",
  pinned,
  builtIn: false,
});

function PinHarness({ pinned }: { pinned: boolean }) {
  const toggle = useAppSidebarToggle(app(pinned), environmentId);
  return (
    <AppActionsMenu name="Ledger">
      <AppSidebarMenuItem
        added={toggle.added}
        available={toggle.available}
        toggle={toggle.toggle}
      />
    </AppActionsMenu>
  );
}

it("adds an unpinned App to the sidebar and removes a pinned one", async () => {
  await using screen = await render(<PinHarness pinned={false} />);

  await userEvent.click(screen.getByRole("button", { name: "App options for Ledger" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Add to sidebar" }));

  expect(runAppCommand).toHaveBeenCalledTimes(1);
  const [, command, args] = runAppCommand.mock.calls[0]!;
  expect(command).toEqual(expect.objectContaining({ permissionAtom: expect.any(Function) }));
  expect(args.input).toMatchObject({
    projectId: "project-1",
    appId: "ledger",
    pinned: true,
  });

  await screen.rerender(<PinHarness pinned={true} />);
  runAppCommand.mockClear();

  await userEvent.click(screen.getByRole("button", { name: "App options for Ledger" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Remove from sidebar" }));

  expect(runAppCommand).toHaveBeenCalledTimes(1);
  expect(runAppCommand.mock.calls[0]![2].input).toMatchObject({ pinned: false });
});
