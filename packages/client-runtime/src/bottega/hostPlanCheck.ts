/**
 * [INPUT]: What the check needs of the world, as ports: a clock, the request that tells this computer's server to ask the relay about the account's plan now, and whether such a request may be sent.
 * [OUTPUT]: createHostPlanCheck: `request()` sends that request at most once in 10 seconds. A request inside the 10 seconds is sent when they end, once. A request that fails is not repeated: the server asks again by itself.
 * [POS]: Bottega Connect billing: how a client tells its own computer that the plan may have changed, so a paused computer comes back sooner than its own timer. The plan store (connectPlanStore.ts) decides the moments.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-timers -- The screens drive this check, outside an Effect runtime.

/** The server reads its plan at most this often for a client, so a client asks no more often. */
export const HOST_PLAN_CHECK_INTERVAL_MS = 10_000;

export interface HostPlanCheckPorts {
  readonly now: () => number;
  /** Tells this computer's server to ask the relay now. */
  readonly send: () => Promise<unknown>;
  /** False where nothing may be sent: the relay does not bill. */
  readonly allowed: () => boolean;
}

export interface HostPlanCheck {
  readonly request: () => void;
}

export function createHostPlanCheck(ports: HostPlanCheckPorts): HostPlanCheck {
  let sentAt: number | null = null;
  let waiting: ReturnType<typeof setTimeout> | null = null;

  const send = () => {
    // Billing can go off while a request waits for its turn.
    if (!ports.allowed()) return;
    sentAt = ports.now();
    // No answer is no failure to show: the server asks again by itself.
    void ports.send().catch(() => undefined);
  };

  return {
    request: () => {
      if (!ports.allowed() || waiting !== null) return;
      const wait = sentAt === null ? 0 : sentAt + HOST_PLAN_CHECK_INTERVAL_MS - ports.now();
      if (wait <= 0) return send();
      // The plan can change right after a check: this request is the one that hears of it.
      waiting = setTimeout(() => {
        waiting = null;
        send();
      }, wait);
    },
  };
}
