/**
 * [INPUT]: Two computers, a foreground and background interruption and a real toast provider.
 * [OUTPUT]: Browser checks for quiet recovery, device-wide offline and one sign-in action.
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
  phase: "connected",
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
        phase: state.phase,
        error: state.phase === "connected" ? null : "Lost connection",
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

describe("EnvironmentConnectionToastCoordinator", () => {
  it("stays silent through an 18 second interruption, a confirmed outage and recovery", async () => {
    const clock = vi.spyOn(Date, "now");
    try {
      const start = 100_000;
      await using screen = await render(view());
      for (const seconds of [0, 18, 31, 40]) {
        clock.mockReturnValue(start + seconds * 1000);
        state.phase = seconds === 18 || seconds === 40 ? "connected" : "reconnecting";
        await screen.rerender(view());
        await expect
          .element(
            page.getByText(/Mac mini|MacBook Pro|Reconnecting|offline|Restoring|Reconnected/),
          )
          .not.toBeInTheDocument();
      }
    } finally {
      clock.mockRestore();
    }
  });

  it("shows one local notice, closes it on recovery and gives a single reload action", async () => {
    state.networkStatus = "offline";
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
