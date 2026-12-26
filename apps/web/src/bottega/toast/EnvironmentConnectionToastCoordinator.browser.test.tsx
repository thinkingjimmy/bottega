/**
 * [INPUT]: Two computers, local network and account state, and the toast provider.
 * [OUTPUT]: Browser checks for a single local notice and its sign-in recovery action.
 * [POS]: Integration coverage for the root connection coordinator.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { ToastProvider } from "~/components/ui/toast";
import { render } from "../../../test/render";
import { EnvironmentConnectionToastCoordinator } from "./EnvironmentConnectionToastCoordinator";

const state = vi.hoisted(() => ({
  networkStatus: "online",
  signInMissing: false,
  reload: vi.fn(),
}));
vi.mock("~/components/clerk/clerkLoadFailure", () => ({ retryClerkLoad: state.reload }));
vi.mock("~/state/environments", () => ({
  useEnvironments: () => ({
    isReady: true,
    networkStatus: state.networkStatus,
    environments: ["Mac mini", "MacBook Pro"].map((label) => ({
      label,
      entry: { enabled: true },
      connection: {
        signInMissing: state.signInMissing,
      },
    })),
  }),
}));

const view = () => (
  <ToastProvider>
    <EnvironmentConnectionToastCoordinator />
  </ToastProvider>
);

function setup() {
  state.networkStatus = "offline";
  state.signInMissing = false;
  state.reload.mockClear();
}

describe("EnvironmentConnectionToastCoordinator", () => {
  it("shows one local notice, closes it on recovery and gives a single reload action", async () => {
    setup();
    await using screen = await render(view());
    await expect.element(page.getByText("This device is offline")).toBeVisible();
    state.networkStatus = "online";
    state.signInMissing = true;
    await screen.rerender(view());
    await expect.element(page.getByText("This device is offline")).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: "Reload" }));
    expect(state.reload).toHaveBeenCalledTimes(1);
    state.signInMissing = false;
    await screen.rerender(view());
    await expect.element(page.getByRole("button", { name: "Reload" })).not.toBeInTheDocument();
  });
});
