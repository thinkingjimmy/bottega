/**
 * [INPUT]: What a switch needs of the world, as ports: the link and withdraw requests of switchLink.ts, the account's listing, a clock, and the place where its state is kept.
 * [OUTPUT]: createRemoteControlSwitch: the one driver of a switch of remote control to this computer, from the request to an outcome the relay established; and PendingRemoteControlSwitch, the state it keeps.
 * [POS]: Bottega Connect "switch to this computer": the client's part after the user chose a computer. It runs outside every screen, so leaving Settings neither stops the wait nor moves its deadline. remoteControlSwitchStore.ts connects it to the app.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/relay";

import type { CloudLinkTarget } from "~/cloud/linkEnvironment";

// The computer confirms a moment after its tunnel connects. The listing is asked this often.
const SWITCH_LOOK_INTERVAL_MS = 3_000;
// How long this client waits for the confirmation before it withdraws the swap.
const SWITCH_DEADLINE_MS = 120_000;
// The relay ends an unconfirmed swap itself after 15 minutes, with or without this client.
const RELAY_SWAP_WINDOW_MS = 15 * 60_000;

/** Why a swap is withdrawn: the computer was not ready in time, or its link could not be made. */
export type SwitchGiveUp =
  | { readonly kind: "timed-out" }
  | { readonly kind: "link-failed"; readonly cause: unknown };

export interface PendingRemoteControlSwitch {
  /** The computer that remote control switches to. */
  readonly target: CloudLinkTarget;
  readonly replacedEnvironmentId: EnvironmentId;
  /** Null until the relay recorded the swap. */
  readonly requestId: RelayRemoteControlSwapId | null;
  /** Absolute, from the moment the relay recorded the swap. */
  readonly deadlineAt: number | null;
  /**
   * "waiting" for the computer's confirmation; "withdrawing" until the relay answers the
   * cancel; "settling" when the relay no longer holds the swap and the listing says how it ended.
   */
  readonly phase: "starting" | "waiting" | "withdrawing" | "settling";
  readonly giveUp: SwitchGiveUp | null;
}

export type RemoteControlSwitchEnd =
  /** The account's listing shows this computer with its tunnel. */
  | { readonly kind: "switched" }
  /** Nothing reached the relay, or the relay refused to start. */
  | { readonly kind: "failed"; readonly cause: unknown }
  /** The relay withdrew the swap: the other computer stays on. */
  | { readonly kind: "withdrawn"; readonly giveUp: SwitchGiveUp }
  /** The relay had ended the swap itself, and this computer is not on. */
  | { readonly kind: "ended" };

export interface RemoteControlSwitchPorts {
  readonly now: () => number;
  readonly read: () => PendingRemoteControlSwitch | null;
  readonly write: (pending: PendingRemoteControlSwitch | null) => void;
  /** The connection helper, the relay's prepare, and the link. `onPrepared` hears the swap's id. */
  readonly link: (input: {
    readonly target: CloudLinkTarget;
    readonly replacedEnvironmentId: EnvironmentId;
    readonly onPrepared: (requestId: RelayRemoteControlSwapId) => void;
  }) => Promise<
    | { readonly outcome: "linked" | "not-full" | "install-cancelled" }
    | { readonly outcome: "failed"; readonly cause: unknown }
  >;
  /** Asks the relay to end the swap, with a fresh token. "unanswered": the relay did not say. */
  readonly withdraw: (input: {
    readonly environmentId: EnvironmentId;
    readonly requestId: RelayRemoteControlSwapId;
  }) => Promise<"withdrawn" | "not-pending" | "unanswered">;
  /** Reloads the account's listing, and nothing else. */
  readonly refreshListing: () => void;
  /** Whether the listing shows the computer with a tunnel. Null while it loads or when it failed. */
  readonly listedWithTunnel: (environmentId: EnvironmentId) => boolean | null;
  /** Keeps the listing loaded and reports each change of it. */
  readonly subscribeListing: (listener: () => void) => () => void;
  readonly ended: (pending: PendingRemoteControlSwitch, end: RemoteControlSwitchEnd) => void;
}

export function createRemoteControlSwitch(ports: RemoteControlSwitchPorts) {
  let interval: ReturnType<typeof setInterval> | null = null;
  let stopListening: (() => void) | null = null;
  let looking = false;

  const end = (pending: PendingRemoteControlSwitch, how: RemoteControlSwitchEnd) => {
    if (interval !== null) clearInterval(interval);
    interval = null;
    stopListening?.();
    stopListening = null;
    ports.write(null);
    ports.ended(pending, how);
  };

  /**
   * One look at a swap the relay recorded. The one way it ends as switched is the listing; the
   * one way it ends otherwise is an answer of the relay. `ask` reloads the listing for the next look.
   */
  const look = async (ask: boolean) => {
    let pending = ports.read();
    if (looking || pending === null || pending.requestId === null || pending.deadlineAt === null) {
      return;
    }
    const { requestId, deadlineAt } = pending;
    const environmentId = pending.target.environmentId;
    const listed = ports.listedWithTunnel(environmentId);
    if (pending.phase === "waiting") {
      if (listed === true) return end(pending, { kind: "switched" });
      if (ports.now() < deadlineAt) {
        if (ask) ports.refreshListing();
        return;
      }
      pending = { ...pending, phase: "withdrawing", giveUp: { kind: "timed-out" } };
      ports.write(pending);
    }
    if (pending.phase === "withdrawing") {
      // The listing changes on its own; only a look that asks sends the cancel again.
      if (!ask) return;
      looking = true;
      const answer = await ports.withdraw({ environmentId, requestId }).finally(() => {
        looking = false;
      });
      if (answer === "withdrawn") {
        return end(pending, { kind: "withdrawn", giveUp: pending.giveUp ?? { kind: "timed-out" } });
      }
      if (answer === "unanswered") {
        // The swap may still be live, so the state stays and the next look asks again. Past
        // the relay's own window there is nothing left to withdraw.
        if (ports.now() >= deadlineAt + RELAY_SWAP_WINDOW_MS) end(pending, { kind: "ended" });
        return;
      }
      // Confirmed meanwhile, or ended by the relay: the listing says which.
      ports.write({ ...pending, phase: "settling" });
      ports.refreshListing();
      return;
    }
    if (pending.phase === "settling") {
      if (listed === true) return end(pending, { kind: "switched" });
      if (listed === false) return end(pending, { kind: "ended" });
      if (ask) ports.refreshListing();
    }
  };

  const watch = () => {
    stopListening = ports.subscribeListing(() => void look(false));
    interval = setInterval(() => void look(true), SWITCH_LOOK_INTERVAL_MS);
    void look(true);
  };

  return {
    /**
     * Starts the switch. "not-full": the account has room, so the caller turns remote control
     * on the ordinary way. "started": the wait for an outcome runs. "ended": it is over already.
     */
    async start(input: {
      readonly target: CloudLinkTarget;
      readonly replacedEnvironmentId: EnvironmentId;
    }): Promise<"started" | "not-full" | "ended"> {
      if (ports.read() !== null) return "ended";
      const starting: PendingRemoteControlSwitch = {
        ...input,
        requestId: null,
        deadlineAt: null,
        phase: "starting",
        giveUp: null,
      };
      ports.write(starting);
      const linked = await ports.link({
        ...input,
        onPrepared: (requestId) =>
          ports.write({ ...starting, requestId, deadlineAt: ports.now() + SWITCH_DEADLINE_MS }),
      });
      const pending = ports.read() ?? starting;
      if (linked.outcome === "linked") {
        ports.write({ ...pending, phase: "waiting" });
        watch();
        return "started";
      }
      if (pending.requestId === null) {
        // The relay holds nothing for this switch.
        ports.write(null);
        if (linked.outcome === "failed")
          ports.ended(pending, { kind: "failed", cause: linked.cause });
        return linked.outcome === "not-full" ? "not-full" : "ended";
      }
      // The relay recorded the swap and the link failed: the swap is withdrawn, and the state
      // stays until the relay answered.
      ports.write({
        ...pending,
        phase: "withdrawing",
        giveUp: { kind: "link-failed", cause: linked.outcome === "failed" ? linked.cause : null },
      });
      watch();
      return "started";
    },
  };
}
