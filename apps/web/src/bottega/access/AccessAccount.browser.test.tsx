/**
 * [INPUT]: Desktop window focus and the results of browser sign-in attempts.
 * [OUTPUT]: Checks that a user can retry sign-in and still connect the computer, how the remote control reading follows each operation, that a full account offers to switch to this computer and reads that switch the same after Settings was left and reopened, that a computer which its plan paused reads paused and is turned off on the computer itself when the relay cannot be told, that a turn-off is done only when the computer's own state reads off, and that a turn-on which the relay refuses for an ended plan is an answer for the sign-in that asked, not an error, and that an upgrade to Pro turns this computer on when the plan reads a paid Pro with a newer version.
 * [POS]: Browser regression tests for the Sharing & access account step.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ConnectPlan } from "@t3tools/client-runtime/bottega/connect-plan";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ManagedRelay, managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";

import { useLayoutEffect } from "react";

import { act, fakeTimers, render } from "../../../test/render";
import { toastManager } from "~/components/ui/toast";
import { AppAtomRegistryProvider, appAtomRegistry } from "~/rpc/atomRegistry";
import { SharingAccountProvider, SharingSignIn, useSharingAccount } from "./AccessAccount";
import { pendingRemoteControlSwitchAtom } from "./remoteControlSwitchStore";
import { ConnectPlanStoreContext } from "~/bottega/connect/useConnectPlan";
import {
  clearUpgradeTurnOnIntent,
  readUpgradeTurnOnGeneration,
  writeUpgradeTurnOnIntent,
} from "~/bottega/connect/upgradeTurnOn.logic";

const account = vi.hoisted(() => ({
  redirect: vi.fn<() => Promise<void>>(),
  openSignIn: vi.fn(),
  connect:
    vi.fn<
      (
        desired?: unknown,
        options?: { onAccountFull?: () => void; onPlanEnded?: () => void },
      ) => Promise<boolean>
    >(),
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
  // bottega: the queue coordinates relay removal and local sign-out.
  unlinkLocal: vi.fn(),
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
  switchLink: vi.fn<(input: { onPrepared: (requestId: string) => void }) => Promise<unknown>>(),
  withdrawSwitch: vi.fn(),
  refreshListing: vi.fn(),
  // What this client may do for the computer; "here" turns it on from this screen.
  turnOnKind: "here" as "here" | "on-host",
  // The computer's own withdrawal of a paused choice.
  withdrawPaused: vi.fn<() => Promise<boolean>>(),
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
  // The listing as a pending switch reads it, outside any screen.
  accountEnvironmentsListing: {
    refresh: account.refreshListing,
    read: () => ({ data: account.environments, error: null, isPending: false }),
    subscribe: () => () => {},
  },
}));
vi.mock("~/cloud/cloudLinkState", () => ({ refreshCloudLinkState: account.refreshLink }));
vi.mock("@t3tools/client-runtime/state/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@t3tools/client-runtime/state/runtime")>()),
  // Commands are plain functions in this file, as for useAtomCommand below.
  runAtomCommand: (_registry: unknown, command: (input: unknown) => unknown, input: unknown) =>
    command(input),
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
// bottega: exercise the local callback after the original login has been journaled.
vi.mock("~/bottega/connect/connectRevocations", () => ({
  signOutAccount: async (_messages: unknown, end: () => Promise<void>, target?: EnvironmentId) => {
    account.events.push("submitted:" + target);
    try {
      await end();
      return true;
    } catch {
      return false;
    }
  },
}));
vi.mock("~/cloud/linkEnvironmentAtoms", () => ({
  unlinkEnvironment: account.unlinkLocal,
  turnOffRemoteControl: account.turnOff,
  syncRemoteControl: account.sync,
  switchRemoteControl: account.switchLink,
  withdrawRemoteControlSwitch: account.withdrawSwitch,
}));
vi.mock("./pausedRemoteControl", () => ({
  withdrawPausedRemoteControl: account.withdrawPaused,
  resumePausedRemoteControl: vi.fn(),
  checkThisComputersPlan: vi.fn(async () => {}),
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: unknown) => command,
}));
vi.mock("~/state/relay", () => ({
  relayEnvironmentDiscovery: { refreshAfterMutation: account.refreshDiscovery },
}));
vi.mock("~/cloud/useT3ConnectTurnOn", () => ({
  useT3ConnectTurnOn: () => ({ kind: account.turnOnKind }),
}));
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
  account.unlinkLocal.mockReset().mockImplementation(async () => {
    account.events.push("unlink");
    return { _tag: "Success" };
  });
  account.connect.mockReset().mockResolvedValue(true);
  account.turnOff.mockReset().mockImplementation(async () => {
    account.events.push("relay");
    return { _tag: "Success", value: { ok: true } };
  });
  account.sync.mockReset().mockImplementation(async () => {
    account.events.push("sync");
    // The computer converged: its own state reads "off".
    return { _tag: "Success", value: { linked: true, managedTunnelActive: false } };
  });
  account.withdrawPaused.mockReset().mockResolvedValue(true);
  appAtomRegistry.set(managedRelaySessionAtom, null);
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
  account.withdrawSwitch.mockReset();
  account.refreshListing.mockReset().mockImplementation(() => {
    account.events.push("refresh-listing");
  });
  account.turnOnKind = "here";
  appAtomRegistry.set(pendingRemoteControlSwitchAtom, null);
}

function remoteControlGuide(capture: { current: ReturnType<typeof useSharingAccount> | null }) {
  return (
    // The app's registry, where a pending switch is kept while Settings is closed.
    <AppAtomRegistryProvider>
      <SharingAccountProvider environmentId={EnvironmentId.make("desktop")}>
        <RemoteControlProbe
          onRender={(value) => {
            capture.current = value;
          }}
        />
      </SharingAccountProvider>
    </AppAtomRegistryProvider>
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

  expect(result).toEqual({ ok: true, relayTurnedOff: true, hostOff: true });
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
    {
      awaitRelayListing: false,
      onAccountFull: expect.any(Function),
      onPlanEnded: expect.any(Function),
    },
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

  expect(result).toEqual({ ok: true, relayTurnedOff: true, hostOff: true });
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
    {
      awaitRelayListing: false,
      onAccountFull: expect.any(Function),
      onPlanEnded: expect.any(Function),
    },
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

it("a turn-on that the relay refuses for an ended plan is an answer for the sign-in that asked, not an error", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  const signIn = (accountId: string) =>
    ({ accountId, readClerkToken: () => Effect.succeed(null) }) as never;
  appAtomRegistry.set(managedRelaySessionAtom, signIn("account-1"));
  // The link controller hears the relay's `plan_expired`, calls back, and reports no error.
  account.connect.mockImplementation(async (_desired, options) => {
    options?.onPlanEnded?.();
    return false;
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());

  // The row says "still paused" and is free again: nothing waits, and nothing failed.
  expect(view()).toMatchObject({
    remoteControlRefusedByPlan: true,
    remoteControlOn: false,
    remoteControlPending: null,
    remoteControlBusy: false,
    error: null,
  });

  // Another account signs in on this computer: the refusal was not its own.
  await act(() => appAtomRegistry.set(managedRelaySessionAtom, signIn("account-2")));
  await screen.rerender(remoteControlGuide(capture));
  expect(view().remoteControlRefusedByPlan).toBe(false);
  appAtomRegistry.set(managedRelaySessionAtom, null);
  account.signedIn = false;
});

it("does not call a turn-off done while this computer's own state still reads on", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.managedTunnelActive = true;
  // The relay answers (its `ok: false` says the computer was off there already), and the
  // computer keeps its tunnel.
  account.turnOff.mockImplementation(async () => ({ _tag: "Success", value: { ok: false } }));
  account.sync.mockImplementation(async () => ({
    _tag: "Success",
    value: { linked: true, managedTunnelActive: true },
  }));
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  const result = await act(() => view().turnOffRemoteControl());

  expect(result).toEqual({ ok: false, reason: null, relayTurnedOff: true, hostOff: false });
  // The switch goes back to what the computer says.
  expect(view()).toMatchObject({ remoteControlOn: true, remoteControlPending: null });
  account.signedIn = false;
});

it("reads a computer that its plan paused as paused, and turns it off on the computer when the relay cannot be told", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  const paused = { linked: true, cloudUserId: "account-1", managedTunnelActive: false };
  account.linkStateData = { ...paused, remoteControl: "paused" };
  // The sign-in gives no token for the relay.
  account.getToken.mockResolvedValue(null);
  account.withdrawPaused.mockReset().mockImplementation(async () => {
    account.events.push("withdraw");
    account.linkStateData = { ...paused, remoteControl: "off" };
    return true;
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  // Paused is the computer's word: it is neither on nor off by the user's choice.
  expect(view()).toMatchObject({ remoteControlOn: false, remoteControlPaused: true });

  const result = await act(() => view().turnOffRemoteControl());

  // Off for the user, and not a turn-off that the relay confirmed.
  expect(result).toEqual({ ok: true, relayTurnedOff: false, hostOff: true });
  expect(account.events).toEqual(["withdraw"]);
  // The computer says "off" now: the reading is the ordinary off one, and nothing waits.
  await screen.rerender(remoteControlGuide(capture));
  expect(view()).toMatchObject({
    remoteControlOn: false,
    remoteControlPaused: false,
    remoteControlPending: null,
  });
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
  // bottega: only the queue may unlink the original login at the relay.
  expect(account.events).toEqual(["submitted:desktop", "unlink"]);
  expect(account.connect).not.toHaveBeenCalled();
  expect(account.unlinkLocal).toHaveBeenCalledWith({
    target: { environmentId: "desktop" },
    clerkToken: null,
  });
  expect(account.clerkSignOut).toHaveBeenCalledOnce();
  account.signedIn = false;
});

it("keeps the account available for retry after a failed local unlink", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.unlinkLocal.mockResolvedValueOnce({ _tag: "Failure" });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  expect(await viewOf(capture)().signOut()).toBe(false);
  expect(account.clerkSignOut).not.toHaveBeenCalled();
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
  // The result says that the relay did take remote control: a purchase that stops here names
  // this computer as off.
  expect(result).toEqual({ ok: false, reason: null, relayTurnedOff: true });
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

/** The relay records the swap and the link is made: the computer's confirmation is awaited. */
function relayLinksTheSwitch() {
  account.switchLink.mockImplementation(async ({ onPrepared }) => {
    onPrepared(SWAP_ID);
    return { _tag: "Success", value: { outcome: "linked" } };
  });
}

/** The relay committed the swap: the account lists this computer with its tunnel. */
function accountListsThisComputer() {
  account.environments = [
    { environmentId: "desktop", endpoint: { providerKind: "cloudflare_tunnel" } },
  ];
}

const withdrawal = {
  environmentId: "desktop",
  requestId: SWAP_ID,
  freshClerkToken: expect.any(Function),
};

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

it.each([
  { name: "this client can turn the computer on", turnOnKind: "here", limitNotice: false },
  { name: "the computer is turned on elsewhere", turnOnKind: "on-host", limitNotice: true },
] as const)(
  "a turn-on that the relay refuses for the limit offers to switch, and the limit notice shows only where it cannot: $name",
  async ({ turnOnKind, limitNotice }) => {
    resetRemoteControlAccount();
    account.signedIn = true;
    account.turnOnKind = turnOnKind;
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

    // The user cancels the dialog. The account card must not tell them to sign a computer
    // out while the switch above still offers to take a computer's place.
    await act(() => view().dismissRemoteControlSwitchOffer());
    expect(view().outOfComputers).toBe(limitNotice);
    expect(view().error).toBe(limitNotice ? "Your account has reached its computer limit." : null);
    await act(() => view().turnOnRemoteControl());
    expect(view().remoteControlSwitchOffer).toEqual({ environmentId: "desktop", limit: 1 });
    account.signedIn = false;
  },
);

it("a switch reads on and busy until the account lists this computer with its tunnel", async () => {
  fullAccount();
  relayLinksTheSwitch();
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  using _timers = fakeTimers();
  const view = viewOf(capture);

  await act(() => view().turnOnRemoteControl());
  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));

  expect(account.switchLink).toHaveBeenCalledExactlyOnceWith({
    target: { environmentId: "desktop" },
    replacedEnvironmentId: "office",
    freshClerkToken: expect.any(Function),
    onPrepared: expect.any(Function),
  });
  expect(account.connect).not.toHaveBeenCalled();
  expect(view().remoteControlSwitchOffer).toBeNull();
  expect(view().remoteControlPending).toBe("switch");
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlBusy).toBe(true);

  // The computer's confirmation is on the way. Each look reloads the account's listing and
  // nothing else, and nothing is decided while the listing shows this computer off.
  account.events.length = 0;
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(account.events).toEqual(["refresh-listing", "refresh-listing"]);
  expect(view().remoteControlPending).toBe("switch");

  // The listing shows this computer with its tunnel: the row is done at once, on and not
  // busy. The device list is asked again and not waited for: it still reads this computer off.
  accountListsThisComputer();
  account.events.length = 0;
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(account.events).toEqual(["refresh-link", "refresh-usage", "refresh-discovery"]);
  expect(appAtomRegistry.get(pendingRemoteControlSwitchAtom)).toBeNull();
  expect(account.managedTunnelActive).toBe(false);
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlBusy).toBe(false);
  // Nothing else waits either: twenty seconds later the row reads the same.
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlBusy).toBe(false);
  // A computer that is on is not offered a switch.
  await act(() => view().turnOnRemoteControl());
  expect(view().remoteControlSwitchOffer).toBeNull();
  expect(account.withdrawSwitch).not.toHaveBeenCalled();
  account.signedIn = false;
});

it("a pending switch survives leaving Settings: the row is busy again and the deadline has not moved", async () => {
  fullAccount();
  relayLinksTheSwitch();
  account.withdrawSwitch.mockResolvedValue({ _tag: "Success", value: "withdrawn" });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using first = await render(remoteControlGuide(capture));
  using _timers = fakeTimers();
  using toastAdd = vi.spyOn(toastManager, "add");
  const view = viewOf(capture);

  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));
  expect(view().remoteControlPending).toBe("switch");

  // A minute in, the user changes a preference. That mutation is not part of the switch.
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  await act(() => view().updatePreferences({ publish: false }));
  expect(view().remoteControlPending).toBe("switch");

  // The user leaves Settings for half a minute and comes back.
  await first.unmount();
  capture.current = null;
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  await using _second = await render(remoteControlGuide(capture));
  expect(view().remoteControlPending).toBe("switch");
  expect(view().remoteControlOn).toBe(true);
  expect(view().remoteControlBusy).toBe(true);

  // Two minutes after the switch started, not after Settings reopened or the preference
  // changed, the swap is withdrawn at the relay.
  await act(() => vi.advanceTimersByTimeAsync(27_000));
  expect(account.withdrawSwitch).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(account.withdrawSwitch).toHaveBeenCalledExactlyOnceWith(withdrawal);
  await vi.waitFor(() => expect(toastAdd).toHaveBeenCalledOnce());
  expect(toastAdd).toHaveBeenCalledWith({
    type: "error",
    title: "Could not switch to this computer",
    description: "This computer was not ready in time, so the other computer stays on.",
  });
  // The computer drops its tunnel at once instead of waiting for the relay's notice.
  expect(account.sync).toHaveBeenCalledOnce();
  await act(() => _second.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(false);
  expect(view().remoteControlBusy).toBe(false);
  account.signedIn = false;
});

it("a withdrawal that the relay does not answer keeps the row busy until it does", async () => {
  fullAccount();
  relayLinksTheSwitch();
  // The token could not be read, or the request failed: the other computer may still go off.
  account.withdrawSwitch
    .mockResolvedValueOnce({ _tag: "Failure", cause: Cause.fail(new Error("offline")) })
    .mockResolvedValue({ _tag: "Success", value: "withdrawn" });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  using _timers = fakeTimers();
  using toastAdd = vi.spyOn(toastManager, "add");
  const view = viewOf(capture);

  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(account.withdrawSwitch).toHaveBeenCalledOnce();
  expect(view().remoteControlPending).toBe("switch");
  expect(view().remoteControlBusy).toBe(true);
  expect(toastAdd).not.toHaveBeenCalled();

  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(account.withdrawSwitch).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(toastAdd).toHaveBeenCalledOnce());
  await act(() => screen.rerender(remoteControlGuide(capture)));
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlBusy).toBe(false);
  account.signedIn = false;
});

it("a switch whose outcome nothing establishes frees the row after a minute and says so once", async () => {
  fullAccount();
  relayLinksTheSwitch();
  // Bottega Connect cannot be reached: the cancel gets no answer.
  account.withdrawSwitch.mockResolvedValue({
    _tag: "Failure",
    cause: Cause.fail(new Error("offline")),
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using screen = await render(remoteControlGuide(capture));
  using _timers = fakeTimers();
  using toastAdd = vi.spyOn(toastManager, "add");
  const view = viewOf(capture);

  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));
  await act(() => vi.advanceTimersByTimeAsync(177_000));
  expect(view().remoteControlBusy).toBe(true);
  expect(toastAdd).not.toHaveBeenCalled();

  await act(() => vi.advanceTimersByTimeAsync(3_000));
  await vi.waitFor(() => expect(toastAdd).toHaveBeenCalledOnce());
  expect(toastAdd).toHaveBeenCalledWith({
    type: "error",
    title: "Could not confirm the switch to this computer",
    description: "Bottega Connect did not answer. This screen updates when it does.",
  });
  await act(() => screen.rerender(remoteControlGuide(capture)));
  // The row reads what the listing last said, and the user can act again.
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlBusy).toBe(false);
  expect(view().remoteControlOn).toBe(false);

  // Bottega Connect answers later: the swap is withdrawn, quietly.
  account.withdrawSwitch.mockResolvedValue({ _tag: "Success", value: "withdrawn" });
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  await vi.waitFor(() => expect(account.sync).toHaveBeenCalledOnce());
  expect(toastAdd).toHaveBeenCalledOnce();
  account.signedIn = false;
});

it("a switch that the relay does not start shows one toast with the reason and reads off again", async () => {
  fullAccount();
  account.switchLink.mockResolvedValue({
    _tag: "Failure",
    cause: Cause.fail(
      new ManagedRelay.ManagedRelayRequestFailedError({
        action: "prepare relay environment remote control swap",
        transportFailed: true,
        cause: new Error("socket closed"),
      }),
    ),
  });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  using toastAdd = vi.spyOn(toastManager, "add");
  const view = viewOf(capture);

  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));

  await vi.waitFor(() => expect(toastAdd).toHaveBeenCalledOnce());
  expect(toastAdd).toHaveBeenCalledWith({
    type: "error",
    title: "Could not switch to this computer",
    description: "Could not reach Bottega Connect. Check your network.",
  });
  expect(view().remoteControlPending).toBeNull();
  expect(view().remoteControlOn).toBe(false);
  expect(view().remoteControlBusy).toBe(false);
  // The relay recorded nothing, so there is nothing to withdraw.
  expect(account.withdrawSwitch).not.toHaveBeenCalled();
  account.signedIn = false;
});

it("a place that was freed meanwhile turns remote control on the ordinary way", async () => {
  fullAccount();
  account.switchLink.mockResolvedValue({ _tag: "Success", value: { outcome: "not-full" } });
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  await using _screen = await render(remoteControlGuide(capture));
  const view = viewOf(capture);

  await act(() => view().switchRemoteControlHere(EnvironmentId.make("office")));

  expect(account.connect).toHaveBeenCalledWith(
    { managedTunnel: true, publish: true },
    {
      awaitRelayListing: false,
      onAccountFull: expect.any(Function),
      onPlanEnded: expect.any(Function),
    },
  );
  expect(view().remoteControlPending).toBe("on");
  account.signedIn = false;
});

it("an upgrade to Pro turns this computer on when the plan reads a paid Pro with a newer version, once", async () => {
  resetRemoteControlAccount();
  account.signedIn = true;
  account.userId = "account-1";
  const signIn = { accountId: "account-1", readClerkToken: () => Effect.succeed(null) } as never;
  appAtomRegistry.set(managedRelaySessionAtom, signIn);
  // The computer is off; the user started the upgrade seeing Basic v7. The cached numbers
  // read full in both ways (the listing's usage and the plan's own count): the automatic
  // turn-on must still ask the relay, which decides the capacity itself.
  account.usage = { used: 1, limit: 1 };
  account.linkStateData = {
    linked: true,
    cloudUserId: "account-1",
    managedTunnelActive: false,
    remoteControl: "off",
  };
  const planOf = (plan: "basic" | "pro", version: number): ConnectPlan => ({
    billing: "on",
    status: "paid",
    plan,
    limit: plan === "pro" ? 3 : 1,
    trialEndsAt: null,
    validUntil: "2027-12-20T10:00:00.000Z",
    expiredAt: null,
    version,
    computersOn: plan === "basic" ? ["env-other" as never] : [],
    offers: [],
  });
  const state: { plan: ConnectPlan } = { plan: planOf("basic", 7) };
  const listeners = new Set<() => void>();
  const testStore = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getState: () => ({ accountId: "account-1", plan: state.plan, purchases: [], purchase: null }),
    refresh: async () => state.plan,
    remoteControlChanged: () => {},
  } as never;
  clearUpgradeTurnOnIntent();
  writeUpgradeTurnOnIntent(
    {
      session: signIn,
      environmentId: EnvironmentId.make("desktop"),
      planVersion: 7,
      // oxlint-disable-next-line t3code/no-wall-clock-in-tests -- The consumption compares it with the real clock, inside the payment window.
      at: Date.now(),
    },
    readUpgradeTurnOnGeneration(),
  );
  const capture: { current: ReturnType<typeof useSharingAccount> | null } = { current: null };
  const tree = (
    <AppAtomRegistryProvider>
      <ConnectPlanStoreContext value={testStore}>
        <SharingAccountProvider environmentId={EnvironmentId.make("desktop")}>
          <RemoteControlProbe
            onRender={(value) => {
              capture.current = value;
            }}
          />
        </SharingAccountProvider>
      </ConnectPlanStoreContext>
    </AppAtomRegistryProvider>
  );
  await using _screen = await render(tree);
  await act(async () => {});
  expect(account.connect).not.toHaveBeenCalled();

  // The payment is recorded: the plan moves to Pro v8, and the computer turns itself on.
  state.plan = planOf("pro", 8);
  await act(async () => {
    for (const listener of listeners) listener();
  });
  await vi.waitFor(() => {
    expect(account.connect).toHaveBeenCalledTimes(1);
  });

  // The answer the turn-on caused notifies again; the intent was used once. And no dialog:
  // an automatic turn-on opens neither the switch offer nor a refusal line.
  await act(async () => {
    for (const listener of listeners) listener();
  });
  expect(account.connect).toHaveBeenCalledTimes(1);
  expect(capture.current?.remoteControlSwitchOffer).toBeNull();
  clearUpgradeTurnOnIntent();
  appAtomRegistry.set(managedRelaySessionAtom, null);
  account.signedIn = false;
  account.userId = null;
});
