/**
 * [INPUT]: createRemoteControlSwitch, the link and withdraw commands, the account's session and listing, the host's link state, the plan store, and the toast manager.
 * [OUTPUT]: pendingRemoteControlSwitchAtom, which every screen reads, and startRemoteControlSwitch, which starts the app's one switch.
 * [POS]: Bottega Connect "switch to this computer": the app-wide state of a pending switch, kept outside Settings like other long-lived Connect state, and the ports that connect the driver to the relay, the host and the user.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import { getMessages, msg } from "gt-react";

import { refreshCloudLinkState } from "~/cloud/cloudLinkState";
import {
  switchRemoteControl,
  syncRemoteControl,
  withdrawRemoteControlSwitch,
} from "~/cloud/linkEnvironmentAtoms";
import { connectPlanStore } from "~/bottega/connect/connectPlanStore";
import { accountEnvironmentsListing, refreshManagedTunnelUsage } from "~/cloud/managedRelayState";
import { relayFailureReason } from "~/cloud/relayFailureReason";
import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { relayEnvironmentDiscovery } from "~/state/relay";
import {
  createRemoteControlSwitch,
  type PendingRemoteControlSwitch,
  type RemoteControlSwitchEnd,
} from "./remoteControlSwitch";

export const pendingRemoteControlSwitchAtom = Atom.make<PendingRemoteControlSwitch | null>(
  null,
).pipe(Atom.keepAlive, Atom.withLabel("bottega:remote-control-switch"));

const quietly = { reportFailure: false } as const;

/**
 * The replaced computers of successful switches whose off the listing does not show yet,
 * each with the moment of its success and the sign-in the switch was made in. The overlay
 * belongs to that sign-in and ends with the first discovery listing newer than the success.
 */
export const switchReplacedOffIdsAtom = Atom.make<
  ReadonlyMap<EnvironmentId, { readonly at: number; readonly session: unknown }>
>(new Map()).pipe(Atom.keepAlive, Atom.withLabel("bottega:remote-control-switch-replaced-off"));

/** The account session's current token, read from the session and not from a screen. */
const freshClerkToken = async () => {
  const session = appAtomRegistry.get(managedRelaySessionAtom);
  return session === null ? null : await Effect.runPromise(session.readClerkToken());
};

/** Every reading that a switch changes is read again; the user hears once why a switch did not happen. */
const reportEnd = async (
  pending: PendingRemoteControlSwitch,
  end: RemoteControlSwitchEnd,
  { quiet }: { readonly quiet: boolean },
) => {
  const { target } = pending;
  // The computer drops its tunnel now instead of when the relay's notice reaches it.
  if (end.kind === "withdrawn") {
    await runAtomCommand(appAtomRegistry, syncRemoteControl, { target }, quietly);
  }
  refreshCloudLinkState(target);
  refreshManagedTunnelUsage();
  // The plan lists the computers that are on; a switch changed them.
  connectPlanStore.remoteControlChanged();
  // Started and not waited for: the row reads the account's listing.
  void runAtomCommand(
    appAtomRegistry,
    relayEnvironmentDiscovery.refreshAfterMutation,
    undefined,
    quietly,
  );
  if (end.kind === "switched") {
    // A successful switch's replaced computer reads off until the first listing that the
    // discovery makes after this moment; a failed one's overlay ends with the pending switch.
    const current = appAtomRegistry.get(switchReplacedOffIdsAtom);
    const next = new Map(current);
    next.set(pending.replacedEnvironmentId, {
      at: Date.now(),
      session: appAtomRegistry.get(managedRelaySessionAtom),
    });
    void appAtomRegistry.set(switchReplacedOffIdsAtom, next);
  }
  if (quiet || end.kind === "switched") return;

  const m = await getMessages();
  if (end.kind === "unconfirmed") {
    toastManager.add({
      type: "error",
      title: m(msg("Could not confirm the switch to this computer")),
      description: m(msg("Bottega Connect did not answer. This screen updates when it does.")),
    });
    return;
  }
  const becauseOf = (cause: unknown) =>
    relayFailureReason(cause, m) ??
    thrownErrorMessage(cause, m) ??
    m(msg("The other computer stays on. Try again."));
  const giveUp = end.kind === "withdrawn" ? end.giveUp : null;
  toastManager.add({
    type: "error",
    title: m(msg("Could not switch to this computer")),
    description:
      end.kind === "failed"
        ? becauseOf(end.cause)
        : giveUp?.kind === "link-failed"
          ? becauseOf(giveUp.cause)
          : giveUp?.kind === "timed-out"
            ? m(msg("This computer was not ready in time, so the other computer stays on."))
            : m(
                msg(
                  "The switch ended before this computer was ready. The other computer stays on.",
                ),
              ),
  });
};

const remoteControlSwitch = createRemoteControlSwitch({
  now: () => Date.now(),
  show: (pending) => appAtomRegistry.set(pendingRemoteControlSwitchAtom, pending),
  link: async (input) => {
    const result = await runAtomCommand(
      appAtomRegistry,
      switchRemoteControl,
      { ...input, freshClerkToken },
      quietly,
    );
    if (result._tag === "Success") return { outcome: result.value.outcome };
    return {
      outcome: "failed",
      cause: isAtomCommandInterrupted(result) ? null : squashAtomCommandFailure(result),
    };
  },
  withdraw: async (input) => {
    const result = await runAtomCommand(
      appAtomRegistry,
      withdrawRemoteControlSwitch,
      { ...input, freshClerkToken },
      quietly,
    );
    return result._tag === "Success" ? result.value : "unanswered";
  },
  refreshListing: () => accountEnvironmentsListing.refresh(),
  listedWithTunnel: (environmentId) => {
    const listing = accountEnvironmentsListing.read();
    if (listing === null || listing.isPending || listing.data === null) return null;
    if (listing.error !== null) return null;
    return listing.data.some(
      (environment) =>
        environment.environmentId === environmentId &&
        environment.endpoint.providerKind === "cloudflare_tunnel",
    );
  },
  subscribeListing: (listener) => accountEnvironmentsListing.subscribe(listener),
  ended: (pending, end, options) => void reportEnd(pending, end, options),
});

export const startRemoteControlSwitch = remoteControlSwitch.start;
