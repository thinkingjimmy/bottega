/**
 * [INPUT]: Desktop window focus and the results of browser sign-in attempts.
 * [OUTPUT]: Checks that a user can retry sign-in and still connect the computer.
 * [POS]: Browser regression tests for the Sharing & access account step.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { SharingAccountProvider, SharingSignIn } from "./AccessAccount";

const account = vi.hoisted(() => ({
  redirect: vi.fn<() => Promise<void>>(),
  openSignIn: vi.fn(),
  connect: vi.fn<() => Promise<boolean>>(),
  signedIn: false,
}));

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: account.signedIn }),
  useClerk: () => ({ openSignIn: account.openSignIn }),
  useUser: () => ({ user: null }),
}));
vi.mock("@clerk/react/legacy", () => ({
  useSignIn: () => ({
    signIn: { authenticateWithRedirect: account.redirect },
    setActive: vi.fn(),
  }),
  useSignUp: () => ({ signUp: {} }),
}));
vi.mock("~/env", () => ({ isElectron: true }));
vi.mock("~/cloud/publicConfig", () => ({ hasCloudPublicConfig: () => true }));
vi.mock("~/cloud/managedRelayState", () => ({
  useManagedTunnelUsage: () => ({ used: 0, limit: 1 }),
}));
vi.mock("~/cloud/useCloudLinkController", () => ({
  useCloudLinkController: () => ({
    managedTunnelActive: false,
    linkState: { data: {}, isPending: false },
    reconcileCloudState: account.connect,
    tunnelLimit: null,
  }),
}));
vi.mock("~/cloud/useT3ConnectTurnOn", () => ({ useT3ConnectTurnOn: () => ({ kind: "here" }) }));
vi.mock("~/components/clerk/T3ConnectAccountPages", () => ({
  useT3ConnectAccountPage: () => ({ open: null, portals: null }),
}));
vi.mock("~/state/session", () => ({ useEnvironmentScope: () => true }));

function setup() {
  account.signedIn = false;
  account.openSignIn.mockReset();
  account.connect.mockReset().mockResolvedValue(true);
  const abandoned = Promise.withResolvers<void>();
  const retry = Promise.withResolvers<void>();
  account.redirect
    .mockReset()
    .mockReturnValueOnce(abandoned.promise)
    .mockReturnValueOnce(retry.promise);
  return { abandoned, retry };
}

function guide() {
  return (
    <SharingAccountProvider environmentId={EnvironmentId.make("desktop")}>
      <SharingSignIn linkHost showProviders />
    </SharingAccountProvider>
  );
}

function returnToApp() {
  return act(() => {
    window.dispatchEvent(new Event("focus"));
  });
}

it.each(["Google", "Apple", "email"])(
  "can return from an unfinished Google sign-in and connect with %s",
  async (method) => {
    const { abandoned, retry } = setup();
    await using screen = await render(guide());

    const google = screen.getByRole("button", { name: "Continue with Google" });
    await google.click();
    await expect.element(google).toBeDisabled();
    // Closing the external tab returns focus without delivering a sign-in result.
    await returnToApp();
    const next = screen.getByRole("button", { name: `Continue with ${method}` });
    await expect.element(next).toBeEnabled();
    await next.click();

    await act(() => abandoned.reject(new Error("OAuth callback timed out")));
    if (method === "email") {
      expect(account.openSignIn).toHaveBeenCalledOnce();
    } else {
      await expect.element(next).toBeDisabled();
      // Clerk can bring the app forward before the successful callback finishes.
      await returnToApp();
      await act(() => retry.resolve());
    }
    account.signedIn = true;
    await screen.rerender(guide());
    expect(account.connect).toHaveBeenCalledOnce();
  },
);

it("does not connect the computer after a sign-in times out away from Settings", async () => {
  const { abandoned } = setup();
  await using first = await render(guide());
  await first.getByRole("button", { name: "Continue with Google" }).click();
  await first.unmount();
  await act(() => abandoned.reject(new Error("OAuth callback timed out")));

  account.signedIn = true;
  await using _returned = await render(guide());
  expect(account.connect).not.toHaveBeenCalled();
});
