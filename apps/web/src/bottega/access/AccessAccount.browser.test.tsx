/**
 * [INPUT]: Desktop window focus and the results of browser sign-in attempts.
 * [OUTPUT]: Checks that a user can retry sign-in and still connect the computer, how the remote control reading follows each operation, and that a full account offers to switch to this computer.
 * [POS]: Browser regression tests for the Sharing & access account step.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import * as Cause from "effect/Cause";
import { expect, it, vi } from "vite-plus/test";

import { useLayoutEffect } from "react";

import { act, fakeTimers, render } from "../../../test/render";
import { toastManager } from "~/components/ui/toast";
import { SharingAccountProvider, SharingSignIn, useSharingAccount } from "./AccessAccount";

const account = vi.hoisted(() => ({
  redirect: vi.fn<() => Promise<void>>(),
  openSignIn: vi.fn(),
  connect:
    vi.fn<(desired?: unknown, options?: { onAccountFull?: () => void }) => Promise<boolean>>(),
  signedIn: false,
  managedTunnelActive: false,
  listedTunnelActive: false,
  linkPending: false,
  linked: true,
  linkRevoked: false,
  userId: null as string | null,
  cloudUserId: "account-1" as string | null,
  events: [] as Array<string>,
  getToken: vi.fn<() => Promise<string | null>>(),
  clerkSignOut: vi.fn<() => Promise<void>>(),
  turnOff: vi.fn(),
  sync: vi.fn(),
  setPrefs: vi.fn<() => Promise<boolean>>(),
  refreshDiscovery: vi.fn(),
  refreshLink: vi.fn(),
  refreshUsage: vi.fn(),
  // What the account's listing says about its computers, and the relay's limit refusal.
  usage: { used: 0 as number | null, limit: 1 as number | null },
  environments: [] as Array<unknown>,
  tunnelLimit: null as number | null,
  // What the host's link state reads, when a test needs more than "linked".
  linkStateData: null as Record<string, unknown> | null,
  switchLink: vi.fn(),
  cancelSwitch: vi.fn(),
}));

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ getToken: account.getToken, isLoaded: true, isSignedIn: account.signedIn }),
  useClerk: () => ({ openSignIn: account.openSignIn, signOut: account.clerkSignOut }),
  useUser: () => ({ user: account.userId === null ? null : { id: account.userId } }),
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
  // The switch row's toasts load the app runtime, which reads the relay address.
  resolveCloudPublicConfig: () => ({ relayUrl: null }),
}));
vi.mock("~/cloud/managedRelayState", () => ({
  useManagedTunnelUsage: () => account.usage,
  useManagedRelayEnvironments: () => ({ data: account.environments }),
  refreshManagedTunnelUsage: account.refreshUsage,
}));
vi.mock("~/cloud/useCloudLinkController", () => ({
  useCloudLinkController: (environmentId: EnvironmentId | null) => ({
    managedTunnelActive: account.managedTunnelActive,
    listedTunnelActive: account.listedTunnelActive,
    publishAgentActivity: true,
    holdWebhooksWhileOffline: false,
    linked: account.linked,
    linkRevoked: account.linkRevoked,
    operationError: null,
    linkState: {
      data: account.linkStateData ?? { linked: true, cloudUserId: account.cloudUserId },
      error: null,
      isPending: account.linkPending,
      refresh: account.refreshLink,
      target: environmentId === null ? null : { environmentId },
    },
    reconcileCloudState: account.connect,
    setCloudPreferences: account.setPrefs,
    tunnelLimit: account.tunnelLimit,
  }),
}));
vi.mock("~/cloud/linkEnvironmentAtoms", () => ({
  turnOffRemoteControl: account.turnOff,
  syncRemoteControl: account.sync,
  switchRemoteControl: account.switchLink,
  cancelRemoteControlSwitchCommand: account.cancelSwitch,
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: unknown) => command,
}));
vi.mock("~/state/relay", () => ({
  relayEnvironmentDiscovery: { refreshAfterMutation: account.refreshDiscovery },
}));
vi.mock("~/cloud/useT3ConnectTurnOn", () => ({ useT3ConnectTurnOn: () => ({ kind: "here" }) }));
vi.mock("~/components/clerk/T3ConnectAccountPages", () => ({
  useT3ConnectAccountPage: () => ({ open: null, portals: null }),
}));
vi.mock("~/state/session", () => ({ useEnvironmentScope: () => true }));

function setup() {
  account.signedIn = false;
  // The computer that signs in here is not a member of any account yet.
  account.linked = false;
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
  account.listedTunnelActive = false;
  account.linkPending = false;
  account.linked = true;
  account.linkRevoked = false;
  account.userId = null;
  account.cloudUserId = "account-1";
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
  account.usage = { used: 0, limit: 1 };
  account.environments = [];
  account.tunnelLimit = null;
  account.linkStateData = null;
  account.switchLink.mockReset();
  account.cancelSwitch.mockReset();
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

it("turnOffRemoteControl answers after the host sync while the discovery refresh is still pending", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  // The discovery refresh never settles: an asleep computer of the account would hold it for
  // seconds. The turn-off must not wait for it.
  account.refreshDiscovery.mockImplementation(() => {
    account.events.push("refresh-discovery");
    return new Promise(() => {});
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const result = await view().turnOffRemoteControl();

  expect(result).toEqual({ ok: true });
  expect(account.turnOff).toHaveBeenCalledWith({
    clerkToken: "clerk-token",
    environmentId: EnvironmentId.make("desktop"),
  });
  // The awaited ordering is the contract: the relay confirms first, the host closes second.
  // Everything after is started, not awaited — the promise above resolved with the discovery
  // refresh still in flight.
  expect(account.events.slice(0, 2)).toEqual(["relay", "sync"]);
  expect(account.events).toContain("refresh-discovery");
  expect(account.events).toContain("refresh-usage");
  expect(view().busy).toBe(false);
  account.signedIn = false;
});

it("remoteControlPending names the requested operation and holds off until the link state confirms", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  // The computer starts on; turning it off is the operation under test.
  account.managedTunnelActive = true;
  let finishRelay: (result: unknown) => void = () => {};
  account.turnOff.mockImplementation(async () => {
    account.events.push("relay");
    return await new Promise((resolve) => {
      finishRelay = resolve;
    });
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  expect(view().remoteControlPending).toBeNull();
  let outcome!: Promise<
    { readonly ok: true } | { readonly ok: false; readonly reason: string | null }
  >;
  await act(async () => {
    outcome = view().turnOffRemoteControl();
    await Promise.resolve();
  });
  expect(view().remoteControlPending).toBe("off");
  finishRelay({ _tag: "Success", value: { ok: true } });
  await act(() => outcome);
  // The operation is over but the link state still reads on: the off reading is the requested
  // operation, not the stale state, so the switch cannot flip back on in between.
  expect(view().remoteControlPending).toBe("off");
  expect(view().remoteControlOn).toBe(false);

  // A post-operation link-state read reports the computer inactive: the reading is confirmed
  // and the pending operation steps aside.
  account.managedTunnelActive = false;
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(false);
  account.signedIn = false;
});

it("remoteControlPending is not cleared while the mutation is still running", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = true;
  let finishRelay: (result: unknown) => void = () => {};
  account.turnOff.mockImplementation(async () => {
    account.events.push("relay");
    return await new Promise((resolve) => {
      finishRelay = resolve;
    });
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  let outcome!: Promise<
    { readonly ok: true } | { readonly ok: false; readonly reason: string | null }
  >;
  await act(async () => {
    outcome = view().turnOffRemoteControl();
    await Promise.resolve();
  });
  // The link state already reads inactive — the confirmation holds — but the relay request is
  // still in flight, so the mutation is not over and the reading cannot leave yet.
  account.managedTunnelActive = false;
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBe("off");
  expect(view().remoteControlBusy).toBe(true);

  finishRelay({ _tag: "Success", value: { ok: true } });
  await act(() => outcome);
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlBusy).toBe(false);
  account.signedIn = false;
});

it("a turn-on right after the off confirmation runs the link", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOffRemoteControl());
  // The off reading confirms: the link state reads inactive, the mutation is over.
  account.managedTunnelActive = false;
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();

  await act(() => view().turnOnRemoteControl());
  expect(account.connect).toHaveBeenCalledWith(
    { managedTunnel: true, publish: true },
    { awaitRelayListing: false, onAccountFull: expect.any(Function) },
  );
  expect(view().remoteControlOn).toBe(true);
  account.signedIn = false;
});

it("turnOffRemoteControl keeps the off reading while the link-state refresh is still pending", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = true;
  // The re-read the turn-off started has not come back: isPending is the local server's read
  // still in flight, so nothing the link state says is newer than the operation.
  account.linkPending = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const result = await act(() => view().turnOffRemoteControl());

  expect(result).toEqual({ ok: true });
  expect(view().remoteControlOn).toBe(false);
  expect(view().remoteControlPending).toBe("off");
  // The row reads busy from this: the switch is disabled until the confirmation lands.
  expect(view().remoteControlBusy).toBe(true);
  account.signedIn = false;
});

it("turnOnRemoteControl reads on once the link is written, before the listing arrives", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = false;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());

  // The link is written and the mutation is over, but the relay listing has not caught up
  // (managedTunnelActive still reads off): the requested operation carries the switch instead
  // of flickering back to off.
  expect(account.connect).toHaveBeenCalledWith(
    { managedTunnel: true, publish: true },
    { awaitRelayListing: false, onAccountFull: expect.any(Function) },
  );
  expect(view().busy).toBe(false);
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlPending).toBe("on");

  // The listing catches up and the link state agrees: the reading is confirmed, so the
  // pending operation steps aside without the reading moving.
  account.listedTunnelActive = true;
  account.managedTunnelActive = true;
  await act(() => _screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(true);
  account.signedIn = false;
});

it("turnOnRemoteControl drops the on reading when the link fails", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = false;
  account.connect.mockResolvedValue(false);
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());

  expect(view().remoteControlOn).toBe(false);
  expect(view().remoteControlPending).toBeNull();
  account.signedIn = false;
});

it("a relay failure stops before the host sync and returns its reason", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.turnOff.mockImplementation(async () => {
    account.events.push("relay");
    return {
      _tag: "Failure",
      cause: Cause.fail(
        new ManagedRelay.ManagedRelayRequestFailedError({
          action: "turn off relay environment remote control",
          transportFailed: true,
          cause: new Error("socket closed"),
        }),
      ),
    };
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const result = await act(() => view().turnOffRemoteControl());

  expect(result).toEqual({
    ok: false,
    reason: "Could not reach Bottega Connect. Check your network.",
  });
  expect(account.sync).not.toHaveBeenCalled();
  // The error surfaces as a toast next to the switch, not as a host-error notice with a
  // Retry button on the account card.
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

it("a failed host sync after the relay turn-off still refreshes and reads as not done", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.sync.mockImplementation(async () => {
    account.events.push("sync");
    return { _tag: "Failure" };
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const result = await act(() => view().turnOffRemoteControl());

  // The relay is off, but this computer may still serve same-network devices — the turn-off
  // reads as not done (the toast says so), the screens still refresh, and the card stays clean.
  expect(result).toEqual({ ok: false, reason: null });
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
  account.listedTunnelActive = false;
  account.linkPending = false;
  account.linked = true;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await view().retryLink();

  expect(account.connect).not.toHaveBeenCalled();
  account.signedIn = false;
});

it.each([
  ["the account that signs in", "account-1", false],
  ["another account", "account-2", false],
  ["another account, with remote control on", "account-2", true],
])(
  "a computer that belongs to %s sends nothing at sign-in and keeps its state",
  async (_owner, signedInUser, remoteControlOn) => {
    resetRemoteControlAccount();
    // The computer has a live link to account-1.
    account.userId = signedInUser;
    account.managedTunnelActive = remoteControlOn;
    account.signedIn = false;
    const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
    await using stack = new AsyncDisposableStack();
    stack.defer(() => {
      account.signedIn = false;
      account.userId = null;
    });
    const screen = stack.use(await render(remoteControlGuide(capture)));
    const view = viewOf(capture);

    await act(() => view().activate(true));
    account.signedIn = true;
    await act(() => screen.rerender(remoteControlGuide(capture)));

    // Nothing is reserved and nothing linked: a member keeps the state its user left, and a
    // computer of another account is not moved to the one that signed in. The sign-in itself
    // is complete, without an error and without a switch that waits.
    expect(account.connect).not.toHaveBeenCalled();
    expect(account.turnOff).not.toHaveBeenCalled();
    expect(view().signedIn).toBe(true);
    expect(view().userId).toBe(signedInUser);
    expect(view().remoteControlOn).toBe(remoteControlOn);
    expect(view().remoteControlPending).toBeNull();
    expect(view().busy).toBe(false);
    expect(view().error).toBeNull();
  },
);

it("retryLink links a signed-in computer that is not a member yet", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.linked = false;
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await view().retryLink();

  // The retry finishes the sign-in, so the relay decides about remote control as it does there.
  expect(account.connect).toHaveBeenCalledWith(
    { managedTunnel: true, publish: true },
    { awaitRelayListing: false, atSignIn: expect.any(Function) },
  );
  account.signedIn = false;
});

type SignInOptions = { readonly atSignIn?: (remoteControl: "on" | "off") => void };

/** Signs in with the intent to join the account, with the link still running. */
async function signInWithLinkRunning() {
  resetRemoteControlAccount();
  account.signedIn = false;
  // The computer joins: it has no link yet.
  account.linked = false;
  const link = Promise.withResolvers<boolean>();
  let atSignIn: NonNullable<SignInOptions["atSignIn"]> = () => {};
  account.connect.mockImplementation(((_desired: unknown, options?: SignInOptions) => {
    atSignIn = options?.atSignIn ?? atSignIn;
    return link.promise;
  }) as never);
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using stack = new AsyncDisposableStack();
  stack.defer(() => {
    account.signedIn = false;
  });
  const screen = stack.use(await render(remoteControlGuide(capture)));
  const view = viewOf(capture);
  await act(() => view().activate(true));
  account.signedIn = true;
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(account.connect).toHaveBeenCalledOnce();
  const mounted = stack.move();
  return {
    view,
    link,
    report: (remoteControl: "on" | "off") => act(() => atSignIn(remoteControl)),
    [Symbol.asyncDispose]: () => mounted.disposeAsync(),
  };
}

it("a computer that joins at sign-in with remote control off reads off and not busy once the link is written", async () => {
  await using signIn = await signInWithLinkRunning();

  // The relay's answer is not known yet: the switch waits, and does not claim "on".
  expect(signIn.view().remoteControlOn).toBe(false);
  expect(signIn.view().remoteControlBusy).toBe(true);

  await signIn.report("off");
  await act(async () => {
    signIn.link.resolve(true);
    await signIn.link.promise;
  });

  expect(signIn.view().remoteControlOn).toBe(false);
  expect(signIn.view().remoteControlPending).toBeNull();
  expect(signIn.view().remoteControlBusy).toBe(false);
  expect(signIn.view().busy).toBe(false);
});

it("the first computer reads on from the reservation, and off again when the install is cancelled", async () => {
  await using signIn = await signInWithLinkRunning();

  // The turn-on is reserved: the switch reads on while the tunnel program installs.
  await signIn.report("on");
  expect(signIn.view().remoteControlOn).toBe(true);
  expect(signIn.view().remoteControlBusy).toBe(true);

  // The user cancels the install: the computer joins without it, and the reading follows.
  await signIn.report("off");
  await act(async () => {
    signIn.link.resolve(true);
    await signIn.link.promise;
  });

  expect(signIn.view().remoteControlOn).toBe(false);
  expect(signIn.view().remoteControlBusy).toBe(false);
});

it("the switch stays on while the install prompt is open longer than the confirmation deadline", async () => {
  await using signIn = await signInWithLinkRunning();
  using _timers = fakeTimers();

  // The turn-on is reserved and the install prompt opens. The user leaves it open for 25 s.
  await signIn.report("on");
  await act(() => void vi.advanceTimersByTime(25_000));
  expect(signIn.view().remoteControlOn).toBe(true);
  expect(signIn.view().remoteControlPending).toBe("on");

  // The install finishes and the link is written. The listing has not caught up yet.
  await act(async () => {
    signIn.link.resolve(true);
    await signIn.link.promise;
  });
  expect(signIn.view().remoteControlOn).toBe(true);

  // The deadline counts from the finished link: a listing that never arrives frees the switch
  // 20 s after it, not before.
  await act(() => void vi.advanceTimersByTime(19_000));
  expect(signIn.view().remoteControlPending).toBe("on");
  await act(() => void vi.advanceTimersByTime(2_000));
  expect(signIn.view().remoteControlPending).toBeNull();
});

const SWAP_ID = "rcs_0123456789abcdef0123";

/** The account's listing: two other computers are on, and the account allows two. */
function fullAccount() {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.usage = { used: 2, limit: 2 };
  const computer = (environmentId: string, on: boolean) => ({
    environmentId,
    endpoint: { providerKind: on ? "cloudflare_tunnel" : "manual" },
  });
  account.environments = [computer("studio", true), computer("office", true)];
}

it("turning remote control on while the account is full offers to switch and sends nothing", async () => {
  fullAccount();
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());
  expect(view().remoteControlSwitchOffer).toEqual({ environmentId: "desktop", limit: 2 });
  // The switch is not busy and still reads off: the user has not decided yet.
  expect(view().remoteControlBusy).toBe(false);
  expect(view().remoteControlOn).toBe(false);

  // Cancel changes nothing.
  await act(() => view().dismissRemoteControlSwitchOffer());
  expect(view().remoteControlSwitchOffer).toBeNull();
  expect(account.connect).not.toHaveBeenCalled();
  expect(account.switchLink).not.toHaveBeenCalled();
  account.signedIn = false;
});

it("a turn-on that the relay refuses for the limit offers to switch", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  // The listing is not loaded, so only the relay's refusal says that the account is full.
  account.usage = { used: null, limit: null };
  account.connect.mockImplementation(async (_desired, options) => {
    account.tunnelLimit = 1;
    options?.onAccountFull?.();
    return false;
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());

  expect(view().remoteControlSwitchOffer).toEqual({ environmentId: "desktop", limit: 1 });
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(false);
  expect(view().outOfComputers).toBe(true);

  // The switch takes a place of the account for this computer, so the refusal's notice ends
  // although no other link attempt replaced it.
  account.switchLink.mockResolvedValue({
    _tag: "Success",
    value: { outcome: "switching", requestId: SWAP_ID },
  });
  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));
  expect(view().remoteControlPending).toBe("switch");
  expect(view().outOfComputers).toBe(false);
  expect(view().error).toBeNull();
  account.signedIn = false;
});

it("a switch reads on and busy until the account lists this computer as on", async () => {
  fullAccount();
  account.switchLink.mockResolvedValue({
    _tag: "Success",
    value: { outcome: "switching", requestId: SWAP_ID },
  });
  using _timers = fakeTimers();
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());
  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));

  expect(account.switchLink).toHaveBeenCalledExactlyOnceWith({
    target: { environmentId: "desktop" },
    replacedEnvironmentId: "office",
    freshClerkToken: expect.any(Function),
  });
  expect(account.connect).not.toHaveBeenCalled();
  expect(view().remoteControlSwitchOffer).toBeNull();
  expect(view().remoteControlPending).toBe("switch");
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlBusy).toBe(true);

  // The computer has its tunnel, and its confirmation is on the way: the account's listing
  // is asked again every few seconds, and nothing is decided while it shows this computer off.
  account.managedTunnelActive = false;
  account.linkStateData = { linked: true, cloudUserId: "account-1", managedTunnelActive: true };
  await act(() => screen.rerender(remoteControlGuide(capture)));
  account.events.length = 0;
  await act(() => void vi.advanceTimersByTime(3_000));
  expect(account.events).toEqual(["refresh-link", "refresh-usage"]);
  expect(view().remoteControlPending).toBe("switch");

  // The relay committed the swap: the account lists this computer as on. The device list is
  // read again once, and the reading is confirmed when it agrees.
  account.environments = [
    { environmentId: "desktop", endpoint: { providerKind: "cloudflare_tunnel" } },
  ];
  await act(() => screen.rerender(remoteControlGuide(capture)));
  account.events.length = 0;
  await act(() => void vi.advanceTimersByTime(3_000));
  expect(account.events).toEqual(["refresh-discovery"]);
  account.managedTunnelActive = true;
  account.listedTunnelActive = true;
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlBusy).toBe(false);
  expect(account.cancelSwitch).not.toHaveBeenCalled();
  account.signedIn = false;
});

it.each([
  {
    name: "the link fails",
    switchResult: () => ({
      _tag: "Failure",
      cause: Cause.fail(
        new ManagedRelay.ManagedRelayRequestFailedError({
          action: "prepare relay environment remote control swap",
          transportFailed: true,
          cause: new Error("socket closed"),
        }),
      ),
    }),
    afterLink: null,
    reason: "Could not reach Bottega Connect. Check your network.",
  },
  {
    // The relay refused the confirmation, and the computer turned its tunnel off again.
    name: "the computer loses its tunnel before the confirmation",
    switchResult: () => ({ _tag: "Success", value: { outcome: "switching", requestId: SWAP_ID } }),
    afterLink: { managedTunnelActive: false, wait: 3_000 },
    reason: "This computer could not be reached, so the other computer stays on.",
  },
  {
    // Nothing is heard for two minutes: the client withdraws the swap at the relay.
    name: "the confirmation does not come in time",
    switchResult: () => ({ _tag: "Success", value: { outcome: "switching", requestId: SWAP_ID } }),
    afterLink: { managedTunnelActive: true, wait: 120_000 },
    reason: "This computer was not ready in time, so the other computer stays on.",
  },
])(
  "a switch that ends without success shows one toast and reads off again: $name",
  async ({ switchResult, afterLink, reason }) => {
    fullAccount();
    account.switchLink.mockResolvedValue(switchResult());
    account.cancelSwitch.mockResolvedValue({ _tag: "Success", value: true });
    using toastAdd = vi.spyOn(toastManager, "add");
    using _timers = fakeTimers();
    const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
    await using screen = await render(remoteControlGuide(capture));
    const view = viewOf(capture);

    await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));
    if (afterLink !== null) {
      expect(view().remoteControlPending).toBe("switch");
      account.linkStateData = {
        linked: true,
        cloudUserId: "account-1",
        managedTunnelActive: afterLink.managedTunnelActive,
      };
      await act(() => screen.rerender(remoteControlGuide(capture)));
      await act(() => vi.advanceTimersByTimeAsync(afterLink.wait));
    }

    expect(view().remoteControlPending).toBeNull();
    expect(view().remoteControlOn).toBe(false);
    expect(view().remoteControlBusy).toBe(false);
    expect(toastAdd).toHaveBeenCalledExactlyOnceWith({
      type: "error",
      title: "Could not switch to this computer",
      description: reason,
    });
    if (afterLink?.wait === 120_000) {
      expect(account.cancelSwitch).toHaveBeenCalledExactlyOnceWith({
        clerkToken: "clerk-token",
        environmentId: "desktop",
        requestId: SWAP_ID,
      });
      // The computer drops its tunnel at once instead of waiting for the relay's notice.
      expect(account.sync).toHaveBeenCalledOnce();
    } else {
      expect(account.cancelSwitch).not.toHaveBeenCalled();
    }
    account.signedIn = false;
  },
);

it("a place that was freed meanwhile turns remote control on the ordinary way", async () => {
  fullAccount();
  account.switchLink.mockResolvedValue({ _tag: "Success", value: { outcome: "not-full" } });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));

  expect(account.connect).toHaveBeenCalledWith(
    { managedTunnel: true, publish: true },
    { awaitRelayListing: false, onAccountFull: expect.any(Function) },
  );
  expect(view().remoteControlPending).toBe("on");
  account.signedIn = false;
});
