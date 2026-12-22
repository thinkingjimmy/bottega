/**
 * [INPUT]: What a turn-off needs of the world, as ports: the account's token for the relay, the relay's turn-off with what it answered, and for this computer its own state, its sync and the withdrawal of a paused computer's choice.
 * [OUTPUT]: runRemoteControlTurnOff: the one turn-off of a computer's remote control, and its result as two separate facts: `relayTurnedOff` (the relay confirmed that the computer is off there: it turned it off now, or it was off already) and `hostOff` (this computer's own state reads "off"). The relay is asked first; this computer then converges now. A computer that its plan paused is turned off also when the relay cannot be told, or when the computer does not hear it: its choice is withdrawn on the computer itself, which is no confirmation of the relay.
 * [POS]: Bottega Connect remote control: the sequence behind every turn-off of AccessAccount.tsx. The switch of this computer reads `ok`, which is `hostOff`. A purchase that turns computers off reads `relayTurnedOff`: a computer that is off only by its own word still counts in the plan.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RemoteControlState } from "./remoteControlState";

export interface RemoteControlTurnOffFacts {
  /**
   * True when the relay answered: it turned the computer off now, or the computer was off
   * there already ("not linked" is the relay's word that it is off). False when the relay
   * was not asked. Absent when its answer was lost: it may have committed before that.
   */
  readonly relayTurnedOff?: boolean;
  /**
   * This computer only: true only when its own state reads "off" after the turn-off. Absent
   * when the computer was not asked or gave no answer.
   */
  readonly hostOff?: boolean;
}

/**
 * `ok` is what the switch says. For this computer it is `hostOff`: a computer that still
 * reads on or paused is not turned off, whatever the relay did. For another computer it is
 * `relayTurnedOff`: that computer hears the relay by itself.
 */
export type RemoteControlTurnOffResult =
  | ({ readonly ok: true } & RemoteControlTurnOffFacts)
  | ({ readonly ok: false; readonly reason: string | null } & RemoteControlTurnOffFacts);

/** Whether the relay said anything to a turn-off. Its answer is its word that the computer is off there. */
export type RelayTurnOffAnswer =
  | { readonly answered: true }
  | { readonly answered: false; readonly reason: string | null };

export interface RemoteControlTurnOffPorts {
  /** The account's token for the relay. Null when the sign-in gives none. */
  readonly relayToken: () => Promise<string | null>;
  readonly turnOffAtRelay: (clerkToken: string) => Promise<RelayTurnOffAnswer>;
  /** This computer's own part. Null for another computer: it hears the relay by itself. */
  readonly thisComputer: {
    /** The computer says that the account's plan paused it. */
    readonly paused: boolean;
    /** The computer reads its state from the relay now. Null when it gave no answer. */
    readonly sync: () => Promise<RemoteControlState | null>;
    /** Withdraws the choice of a paused computer on the computer. True when it reads "off". */
    readonly withdrawPaused: () => Promise<boolean>;
  } | null;
}

export async function runRemoteControlTurnOff(
  ports: RemoteControlTurnOffPorts,
): Promise<RemoteControlTurnOffResult> {
  const here = ports.thisComputer;
  const result = (
    facts: RemoteControlTurnOffFacts,
    reason: string | null,
  ): RemoteControlTurnOffResult => {
    const ok = here === null ? facts.relayTurnedOff === true : facts.hostOff === true;
    return ok ? { ok, ...facts } : { ok, reason, ...facts };
  };
  /**
   * The relay does not take the turn-off. The user's choice still wins over the plan on a
   * paused computer: it withdraws the choice itself, and would come back by itself otherwise.
   */
  const withoutRelay = async (facts: RemoteControlTurnOffFacts, reason: string | null) =>
    here?.paused === true
      ? result({ ...facts, hostOff: await here.withdrawPaused() }, reason)
      : result(facts, reason);

  const clerkToken = await ports.relayToken();
  // Without a token the relay was not asked.
  if (clerkToken === null) return withoutRelay({ relayTurnedOff: false }, null);
  const relay = await ports.turnOffAtRelay(clerkToken);
  if (!relay.answered) return withoutRelay({}, relay.reason);

  if (here === null) return result({ relayTurnedOff: true }, null);
  // The relay may be off already, but until the computer syncs it can still serve
  // same-network devices: only the computer's own "off" finishes the turn-off.
  const state = await here.sync();
  // A paused computer that did not hear the relay would come back by itself.
  if (state === "paused" || (state === null && here.paused)) {
    return result({ relayTurnedOff: true, hostOff: await here.withdrawPaused() }, null);
  }
  // No answer says nothing about the computer: `hostOff` stays unknown, and the turn-off is not done.
  return result(
    state === null ? { relayTurnedOff: true } : { relayTurnedOff: true, hostOff: state === "off" },
    null,
  );
}
