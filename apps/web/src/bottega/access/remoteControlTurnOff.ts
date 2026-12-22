/**
 * [INPUT]: What a turn-off needs of the world, as ports: the account's token for the relay, the relay's turn-off, and for this computer its own state, its sync and the withdrawal of a paused computer's choice.
 * [OUTPUT]: runRemoteControlTurnOff: the one turn-off of a computer's remote control. The relay first; this computer then converges now. A computer that its plan paused is turned off also when the relay cannot be told, or when the computer does not hear it: its choice is withdrawn on the computer itself.
 * [POS]: Bottega Connect remote control: the sequence behind every turn-off of AccessAccount.tsx (this computer, another computer, and the computers a purchase of Basic turns off).
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RemoteControlState } from "./remoteControlState";

export type RemoteControlTurnOffResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: string | null;
      /**
       * Whether the relay took remote control from the computer all the same. Absent when
       * the relay's request failed: it may have taken it before the answer was lost.
       */
      readonly relayTurnedOff?: boolean;
    };

export interface RemoteControlTurnOffPorts {
  /** The account's token for the relay. Null when the sign-in gives none. */
  readonly relayToken: () => Promise<string | null>;
  /** The relay's turn-off. `reason` is the line for the user, or null. */
  readonly turnOffAtRelay: (
    clerkToken: string,
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string | null }>;
  /** This computer's own part. Null for another computer: it hears the relay by itself. */
  readonly thisComputer: {
    /** The computer says that the account's plan paused it. */
    readonly paused: boolean;
    /** The computer reads its state from the relay now. Null when it gave no answer. */
    readonly sync: () => Promise<RemoteControlState | null>;
    /** Withdraws the choice of a paused computer on the computer. True when it is off. */
    readonly withdrawPaused: () => Promise<boolean>;
  } | null;
}

/**
 * `relayAnswered`: the relay took the turn-off, so the account's listing, its count of
 * computers and its plan are read again.
 */
export async function runRemoteControlTurnOff(ports: RemoteControlTurnOffPorts): Promise<{
  readonly result: RemoteControlTurnOffResult;
  readonly relayAnswered: boolean;
}> {
  const here = ports.thisComputer;
  // The user's choice wins over the plan: a paused computer is off when it says so itself.
  const withdrawn = async () => here?.paused === true && (await here.withdrawPaused());

  const clerkToken = await ports.relayToken();
  if (clerkToken === null) {
    if (await withdrawn()) return { result: { ok: true }, relayAnswered: false };
    // Without a token the relay was not asked.
    return { result: { ok: false, reason: null, relayTurnedOff: false }, relayAnswered: false };
  }
  const relay = await ports.turnOffAtRelay(clerkToken);
  if (!relay.ok) {
    if (await withdrawn()) return { result: { ok: true }, relayAnswered: false };
    return { result: { ok: false, reason: relay.reason }, relayAnswered: false };
  }
  if (here === null) return { result: { ok: true }, relayAnswered: true };

  // The relay is already off, but until the computer syncs it may still serve same-network
  // devices: the turn-off did not finish, so the user hears about it.
  const state = await here.sync();
  // A paused computer that did not hear the relay would come back by itself.
  const off =
    state === "paused" || (state === null && here.paused)
      ? await here.withdrawPaused()
      : state !== null;
  return {
    result: off ? { ok: true } : { ok: false, reason: null, relayTurnedOff: true },
    relayAnswered: true,
  };
}
