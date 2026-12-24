/**
 * [INPUT]: What a switch needs of the world, as ports: the link and withdraw requests of switchLink.ts, the account's listing, a clock, and the place where its state is shown.
 * [OUTPUT]: createRemoteControlSwitch: the one driver of a switch of remote control to this computer, from the request to an outcome that the relay or the account's listing established; and PendingRemoteControlSwitch, the state it shows.
 * [POS]: Bottega Connect "switch to this computer": the client's part after the user chose a computer. It runs outside every screen, so leaving Settings neither stops the wait nor moves its deadline. remoteControlSwitchStore.ts connects it to the app.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/bottega";

import type { CloudLinkTarget } from "~/cloud/linkEnvironment";

// The computer confirms a moment after its tunnel connects. The listing is asked this often.
const SWITCH_LOOK_INTERVAL_MS = 3_000;
// How long this client waits for the confirmation before it withdraws the swap.
const SWITCH_DEADLINE_MS = 120_000;
// How long after the deadline the row stays busy for an outcome that nothing establishes.
const SWITCH_UNSETTLED_AFTER_MS = 60_000;
// A switch that left the row asks the relay again at every so many looks.
const BACKGROUND_ASK_EVERY = 5;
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
   * "linking" while the link request runs; "waiting" for the computer's confirmation;
   * "withdrawing" until the relay answers the cancel; "settling" when the relay no longer
   * holds the swap and the listing says how it ended.
   */
  readonly phase: "starting" | "linking" | "waiting" | "withdrawing" | "settling";
  readonly giveUp: SwitchGiveUp | null;
}

export type RemoteControlSwitchEnd =
  /** The account's listing shows this computer with its tunnel. */
  | { readonly kind: "switched" }
  /** Nothing reached the relay, or the relay refused to start. */
  | { readonly kind: "failed"; readonly cause: unknown }
  /** The relay withdrew the swap: the other computer stays on. */
  | { readonly kind: "withdrawn"; readonly giveUp: SwitchGiveUp }
  /** The relay no longer holds the swap, and the listing shows this computer without a tunnel. */
  | { readonly kind: "ended" }
  /** Neither the relay nor the listing said how it ended in time. The row is free; the switch is still watched. */
  | { readonly kind: "unconfirmed" };

export interface RemoteControlSwitchPorts {
  readonly now: () => number;
  /** Shows the switch that keeps the row busy, or null when none does. */
  readonly show: (pending: PendingRemoteControlSwitch | null) => void;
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
  /** `quiet`: the row was freed before this outcome, and the user was told then. */
  readonly ended: (
    pending: PendingRemoteControlSwitch,
    end: RemoteControlSwitchEnd,
    options: { readonly quiet: boolean },
  ) => void;
}

/** One switch from its start to its outcome. `shown` while it keeps the row busy. */
interface Switch {
  pending: PendingRemoteControlSwitch;
  shown: boolean;
  /** A withdraw request is in flight. */
  asking: boolean;
  looks: number;
  /** A newer attempt for the same two computers is asking the relay; this one sends nothing meanwhile. */
  silent: boolean;
}

export function createRemoteControlSwitch(ports: RemoteControlSwitchPorts) {
  const switches = new Set<Switch>();
  let interval: ReturnType<typeof setInterval> | null = null;
  let stopListening: (() => void) | null = null;

  const update = (current: Switch, patch: Partial<PendingRemoteControlSwitch>) => {
    current.pending = { ...current.pending, ...patch };
    if (current.shown) ports.show(current.pending);
    return current.pending;
  };

  const forget = (current: Switch) => {
    switches.delete(current);
    if (switches.size > 0) return;
    if (interval !== null) clearInterval(interval);
    interval = null;
    stopListening?.();
    stopListening = null;
  };

  const end = (current: Switch, how: RemoteControlSwitchEnd) => {
    const quiet = !current.shown;
    forget(current);
    if (current.shown) ports.show(null);
    current.shown = false;
    ports.ended(current.pending, how, { quiet });
  };

  /**
   * One look at a swap that the relay recorded. `ask` sends requests; a look that the listing
   * triggered only reads. The listing is the truth about success in every phase after the
   * link; a failure needs an answer of the relay.
   */
  const look = async (current: Switch, ask: boolean) => {
    let pending = current.pending;
    if (!switches.has(current) || current.asking) return;
    if (pending.requestId === null || pending.deadlineAt === null) return;
    const { requestId, deadlineAt } = pending;
    const environmentId = pending.target.environmentId;
    const listed = ports.listedWithTunnel(environmentId);
    if (pending.phase !== "linking" && listed === true) return end(current, { kind: "switched" });

    if (pending.phase === "linking" || pending.phase === "waiting") {
      if (ports.now() < deadlineAt) {
        if (ask && pending.phase === "waiting") ports.refreshListing();
        return;
      }
      // The deadline holds while the link request is still running: its result is ignored.
      pending = update(current, {
        phase: "withdrawing",
        giveUp: pending.giveUp ?? { kind: "timed-out" },
      });
    }

    // Past the relay's own window the swap is over, whatever was not heard.
    if (ports.now() >= deadlineAt + RELAY_SWAP_WINDOW_MS) return end(current, { kind: "ended" });
    if (current.shown && ports.now() >= deadlineAt + SWITCH_UNSETTLED_AFTER_MS) {
      // Nothing established the outcome in time. The row is freed with what the listing last
      // said, another switch may start, and this one is watched on until it is known.
      current.shown = false;
      ports.show(null);
      ports.ended(pending, { kind: "unconfirmed" }, { quiet: false });
    }
    // The relay no longer holds the swap, and the listing shows the computer without a tunnel.
    if (pending.phase === "settling" && listed === false) return end(current, { kind: "ended" });
    if (!ask || current.silent) return;
    current.looks += 1;
    if (!current.shown && current.looks % BACKGROUND_ASK_EVERY !== 0) return;

    if (pending.phase === "withdrawing") {
      current.asking = true;
      const answer = await ports.withdraw({ environmentId, requestId }).finally(() => {
        current.asking = false;
      });
      if (!switches.has(current)) return;
      if (answer === "withdrawn") {
        return end(current, {
          kind: "withdrawn",
          giveUp: pending.giveUp ?? { kind: "timed-out" },
        });
      }
      // Confirmed meanwhile, or ended by the relay: the listing says which. Without an
      // answer the listing may still show that the computer confirmed.
      if (answer === "not-pending") update(current, { phase: "settling" });
      ports.refreshListing();
      return;
    }
    ports.refreshListing();
  };

  const watch = () => {
    stopListening ??= ports.subscribeListing(() => {
      for (const current of switches) void look(current, false);
    });
    interval ??= setInterval(() => {
      for (const current of switches) void look(current, true);
    }, SWITCH_LOOK_INTERVAL_MS);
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
      for (const other of switches) if (other.shown) return "ended";
      // The relay answers the same swap again for the same two computers. An earlier attempt
      // that left the row may still be cancelling that swap, so it is silent while this one
      // asks, and it is retired when this one gets its id.
      const earlier = [...switches].filter(
        (other) =>
          other.pending.target.environmentId === input.target.environmentId &&
          other.pending.replacedEnvironmentId === input.replacedEnvironmentId,
      );
      for (const other of earlier) other.silent = true;
      const current: Switch = {
        pending: { ...input, requestId: null, deadlineAt: null, phase: "starting", giveUp: null },
        shown: true,
        asking: false,
        looks: 0,
        silent: false,
      };
      switches.add(current);
      ports.show(current.pending);
      const linked = await ports.link({
        ...input,
        onPrepared: (requestId) => {
          // This attempt owns the swap now: a watcher of the same id would cancel what this
          // attempt is linking. A watcher of another id goes on.
          for (const other of earlier) {
            if (other.pending.requestId === requestId) forget(other);
            else other.silent = false;
          }
          // The deadline counts from here, also while the link request runs.
          update(current, {
            requestId,
            deadlineAt: ports.now() + SWITCH_DEADLINE_MS,
            phase: "linking",
          });
          watch();
        },
      });
      if (!switches.has(current)) return "ended";
      if (current.pending.requestId === null) {
        // The relay holds nothing for this switch, so an earlier attempt's swap is still its own.
        for (const other of earlier) other.silent = false;
        forget(current);
        ports.show(null);
        if (linked.outcome === "failed") {
          ports.ended(current.pending, { kind: "failed", cause: linked.cause }, { quiet: false });
        }
        return linked.outcome === "not-full" ? "not-full" : "ended";
      }
      // The deadline passed while the link ran: the withdrawal is on its way already.
      if (current.pending.phase !== "linking") return "ended";
      if (linked.outcome === "linked") {
        update(current, { phase: "waiting" });
      } else {
        // The relay recorded the swap and the link failed: the swap is withdrawn, and the
        // state stays until the relay answered.
        update(current, {
          phase: "withdrawing",
          giveUp: { kind: "link-failed", cause: linked.outcome === "failed" ? linked.cause : null },
        });
      }
      void look(current, true);
      return "started";
    },
  };
}
