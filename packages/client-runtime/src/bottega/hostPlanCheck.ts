/**
 * [INPUT]: What the check needs of the world, as ports: a clock, the sign-in of now, the request that tells this computer's server to ask the relay about the account's plan now, and whether such a request may be sent.
 * [OUTPUT]: createHostPlanCheck: at most one request in 10 seconds. `request()` is for a change (the plan moved, a purchase link was made, the buyer came back): inside the 10 seconds it is sent once when they end, and never where the relay does not bill. `requestForScreen()` is for a screen that opened or came back: inside the 10 seconds it is not sent at all, and billing does not gate it. A request that waits belongs to the sign-in that asked for it and is dropped when that sign-in ends. A request that fails is not repeated: the server asks again by itself.
 * [POS]: Bottega Connect billing: how a client tells its own computer that the plan may have changed, so a paused computer comes back sooner than its own timer. The plan store (connectPlanStore.ts) decides the moments.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-timers -- The screens drive this check, outside an Effect runtime.

/** The server reads its plan at most this often for a client, so a client asks no more often. */
export const HOST_PLAN_CHECK_INTERVAL_MS = 10_000;

export interface HostPlanCheckPorts {
  readonly now: () => number;
  /** The sign-in of now, or null: the same value for as long as that sign-in lasts. */
  readonly session: () => unknown;
  /** Tells this computer's server to ask the relay now. */
  readonly send: () => Promise<unknown>;
  /** False where nothing may be sent for a change: the relay does not bill, or the server knows no plans. */
  readonly allowed: () => boolean;
  /**
   * False where a screen's check may not be sent. Billing does not gate it: a screen asks
   * only when the computer is paused or the plan has ended, and a paused computer comes
   * back sooner when it asks now, also where the relay stopped billing.
   */
  readonly allowedForScreen: () => boolean;
}

export interface HostPlanCheck {
  /** Something changed that the server has to hear of: sent now, or once when the 10 seconds end. */
  readonly request: () => void;
  /** A screen opened or came back: sent now, and not at all inside the 10 seconds. */
  readonly requestForScreen: () => void;
  /** The sign-in changed: a request that waits is not sent for the next sign-in. */
  readonly sessionChanged: () => void;
}

export function createHostPlanCheck(ports: HostPlanCheckPorts): HostPlanCheck {
  let sentAt: number | null = null;
  let waiting: { readonly timer: ReturnType<typeof setTimeout>; readonly session: unknown } | null =
    null;

  const send = (allowed: () => boolean) => {
    // Billing can go off while a request waits for its turn.
    if (!allowed()) return;
    sentAt = ports.now();
    // No answer is no failure to show: the server asks again by itself.
    void ports.send().catch(() => undefined);
  };

  const remaining = () =>
    sentAt === null ? 0 : sentAt + HOST_PLAN_CHECK_INTERVAL_MS - ports.now();

  const drop = () => {
    if (waiting !== null) clearTimeout(waiting.timer);
    waiting = null;
  };

  return {
    request: () => {
      if (!ports.allowed() || waiting !== null) return;
      const wait = remaining();
      if (wait <= 0) return send(ports.allowed);
      const session = ports.session();
      // The plan can change right after a check: this request is the one that hears of it.
      const timer = setTimeout(() => {
        waiting = null;
        if (ports.session() === session) send(ports.allowed);
      }, wait);
      waiting = { timer, session };
    },
    requestForScreen: () => {
      // A check that was just sent, or one that waits, already covers what the screen shows.
      if (waiting === null && remaining() <= 0) send(ports.allowedForScreen);
    },
    // The 10 seconds stay: the limit is the client's, not the account's.
    sessionChanged: drop,
  };
}
