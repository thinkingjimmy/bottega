/**
 * [INPUT]: Desktop window focus and the results of browser sign-in attempts.
 * [OUTPUT]: Checks that a user can retry sign-in and still connect the computer.
 * [POS]: Browser regression tests for the Sharing & access account step.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { useLayoutEffect } from "react";

import { act, render } from "../../../test/render";
import { SharingAccountProvider, SharingSignIn, useSharingAccount } from "./AccessAccount";

const account = vi.hoisted(() => ({
  redirect: vi.fn<() => Promise<void>>(),
  openSignIn: vi.fn(),
  connect: vi.fn<() => Promise<boolean>>(),
  signedIn: false,
  managedTunnelActive: false,
  linked: true,
  linkRevoked: false,
  events: [] as Array<string>,
  getToken: vi.fn<() => Promise<string | null>>(),
  clerkSignOut: vi.fn<() => Promise<void>>(),
  turnOff: vi.fn(),
  sync: vi.fn(),
  setPrefs: vi.fn<() => Promise<boolean>>(),
  refreshDiscovery: vi.fn(),
  refreshLink: vi.fn(),
  refreshUsage: vi.fn(),
}));

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ getToken: account.getToken, isLoaded: true, isSignedIn: account.signedIn }),
  useClerk: () => ({ openSignIn: account.openSignIn, signOut: account.clerkSignOut }),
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
vi.mock("~/cloud/publicConfig", () => ({
  hasCloudPublicConfig: () => true,
  resolveRelayClerkTokenOptions: () => ({}),
}));
vi.mock("~/cloud/managedRelayState", () => ({
  useManagedTunnelUsage: () => ({ used: 0, limit: 1 }),
  refreshManagedTunnelUsage: account.refreshUsage,
}));
vi.mock("~/cloud/useCloudLinkController", () => ({
  useCloudLinkController: (environmentId: EnvironmentId | null) => ({
    managedTunnelActive: account.managedTunnelActive,
    publishAgentActivity: true,
    holdWebhooksWhileOffline: false,
    linked: account.linked,
    linkRevoked: account.linkRevoked,
    operationError: null,
    linkState: {
      data: { linked: true, cloudUserId: "account-1" },
      error: null,
      isPending: false,
      refresh: account.refreshLink,
      target: environmentId === null ? null : { environmentId },
    },
    reconcileCloudState: account.connect,
    setCloudPreferences: account.setPrefs,
    tunnelLimit: null,
  }),
}));
vi.mock("~/cloud/linkEnvironmentAtoms", () => ({
  turnOffRemoteControl: account.turnOff,
  syncRemoteControl: account.sync,
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: unknown) => command,
}));
vi.mock("~/state/relay", () => ({
  relayEnvironmentDiscovery: { refresh: account.refreshDiscovery },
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

// bottega: the remote control actions share the sign-in account context.
function RemoteControlProbe({
  onRender,
}: {
  onRender: (value: ReturnType<typeof useSharingAccount>) => void;
}) {
  const value = useSharingAccount();
  useLayoutEffect(() => {
    onRender(value);
  });
  return null;
}

function resetRemoteControlAccount() {
  account.events.length = 0;
  account.managedTunnelActive = false;
  account.linked = true;
  account.linkRevoked = false;
  account.getToken.mockReset().mockResolvedValue("clerk-token");
  account.clerkSignOut.mockReset().mockResolvedValue(undefined);
  account.connect.mockReset().mockResolvedValue(true);
  account.turnOff.mockReset().mockImplementation(async () => {
    account.events.push("relay");
    return { _tag: "Success", value: { ok: true } };
  });
  account.sync.mockReset().mockImplementation(async () => {
    account.events.push("sync");
    return { _tag: "Success", value: null };
  });
  account.refreshDiscovery.mockReset().mockImplementation(async () => {
    account.events.push("refresh-discovery");
    return { _tag: "Success" };
  });
  account.refreshLink.mockReset().mockImplementation(() => {
    account.events.push("refresh-link");
  });
  account.refreshUsage.mockReset().mockImplementation(() => {
    account.events.push("refresh-usage");
  });
  account.setPrefs.mockReset().mockResolvedValue(true);
}

function remoteControlGuide(capture: { current: ReturnType<typeof useSharingAccount> | null }) {
  return (
    <SharingAccountProvider environmentId={EnvironmentId.make("desktop")}>
      <RemoteControlProbe
        onRender={(value) => {
          capture.current = value;
        }}
      />
    </SharingAccountProvider>
  );
}

function viewOf(capture: { current: ReturnType<typeof useSharingAccount> | null }) {
  return () => {
    if (capture.current === null) throw new Error("account not rendered");
    return capture.current;
  };
}

it("turnOffRemoteControl calls the relay, then the host sync, then refreshes", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const ok = await view().turnOffRemoteControl();

  expect(ok).toBe(true);
  expect(account.turnOff).toHaveBeenCalledWith({
    clerkToken: "clerk-token",
    environmentId: EnvironmentId.make("desktop"),
  });
  // The ordering is the contract: the relay confirms first, the host closes second, and the
  // screens refresh once the state is settled.
  expect(account.events).toEqual([
    "relay",
    "sync",
    "refresh-link",
    "refresh-discovery",
    "refresh-usage",
  ]);
  account.signedIn = false;
});

it("remoteControlPending names the requested operation while it runs and clears after", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  let finishRelay: (result: unknown) => void = () => {};
  account.turnOff.mockImplementation(async () => {
    account.events.push("relay");
    return await new Promise((resolve) => {
      finishRelay = resolve;
    });
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  expect(view().remoteControlPending).toBeNull();
  let outcome!: Promise<boolean>;
  await act(async () => {
    outcome = view().turnOffRemoteControl();
    await Promise.resolve();
  });
  expect(view().remoteControlPending).toBe("off");
  finishRelay({ _tag: "Success", value: { ok: true } });
  await act(() => outcome);
  expect(view().remoteControlPending).toBeNull();
  account.signedIn = false;
});

it("a relay failure stops before the host sync and leaves the account card clean", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.turnOff.mockImplementation(async () => {
    account.events.push("relay");
    return { _tag: "Failure" };
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const ok = await act(() => view().turnOffRemoteControl());

  expect(ok).toBe(false);
  expect(account.sync).not.toHaveBeenCalled();
  // The error surfaces as a toast next to the confirmation, not as a host-error notice with a
  // Retry button on the account card behind the dialog.
  expect(view().error).toBeNull();
  account.signedIn = false;
});

it("updatePreferences writes the preference directly in the off state and does not unlink", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await view().updatePreferences({ publish: false });

  // The preference goes straight to the host; the reconcile path, which would unlink, never runs.
  expect(account.setPrefs).toHaveBeenCalledWith({
    target: { environmentId: EnvironmentId.make("desktop") },
    publishAgentActivity: false,
  });
  expect(account.connect).not.toHaveBeenCalled();
  account.signedIn = false;
});

it("signOut from the off-member state still unlinks", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const signedOut = await view().signOut();

  expect(signedOut).toBe(true);
  expect(account.connect).toHaveBeenCalledWith({ managedTunnel: false, publish: false });
  expect(account.clerkSignOut).toHaveBeenCalledOnce();
  account.signedIn = false;
});

it("a failed host sync after the relay turn-off still refreshes and returns false", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.sync.mockImplementation(async () => {
    account.events.push("sync");
    return { _tag: "Failure" };
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const ok = await act(() => view().turnOffRemoteControl());

  // The relay is off, but this computer may still serve same-network devices — the turn-off
  // reads as not done (the toast says so), the screens still refresh, and the card stays clean.
  expect(ok).toBe(false);
  expect(account.events).toEqual([
    "relay",
    "sync",
    "refresh-link",
    "refresh-discovery",
    "refresh-usage",
  ]);
  expect(view().error).toBeNull();
  account.signedIn = false;
});

it("retryLink does not link again for an off member", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = false;
  account.linked = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await view().retryLink();

  expect(account.connect).not.toHaveBeenCalled();
  account.signedIn = false;
});

it("retryLink links a signed-in computer that is not a member yet", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.linked = false;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await view().retryLink();

  expect(account.connect).toHaveBeenCalledWith({ managedTunnel: true, publish: true });
  account.signedIn = false;
});
