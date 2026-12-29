/**
 * [INPUT]: The phase of each saved connection, the address it uses, and when this computer woke up.
 * [OUTPUT]: How often a computer dropped out and came back in the last quarter of an hour, once that is often.
 * [POS]: Decides when Bottega may name the user's proxy. It keeps everything in memory on this computer.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

const TUNNEL_DOMAIN = "bottegarelay.com";
const WINDOW_MS = 15 * 60_000;
const DROPS_BEFORE_HINT = 3;
/** A stalled proxy is back within seconds. A longer gap is a computer that was off or asleep. */
const LONGEST_STALL_MS = 2 * 60_000;
/** A connection that sleep broke can report it only after the wake. */
const WAKE_MS = 60_000;

export const PROXY_HINT_PAUSE_MS = 7 * 24 * 60 * 60_000;

/** The rules that Clash, Surge and Shadowrocket all read. DIRECT is built into each of them. */
export const DIRECT_RULES = [TUNNEL_DOMAIN, "getbottega.app", "argotunnel.com", "cftunnel.com"]
  .map((domain) => `DOMAIN-SUFFIX,${domain},DIRECT`)
  .join("\n");

/** Whether an address is a tunnel of Bottega Connect. The rules help with no other route. */
export const isConnectTunnel = (httpBaseUrl: string): boolean =>
  new URL(httpBaseUrl).hostname.endsWith(`.${TUNNEL_DOMAIN}`);

interface Tracked {
  overTunnel: boolean;
  droppedAt: number | null;
  drops: ReadonlyArray<number>;
}

export function createUnsteadyConnectionTracker() {
  const tracked = new Map<EnvironmentId, Tracked>();
  let wokeAt = Number.NEGATIVE_INFINITY;
  return {
    systemWoke(now: number) {
      wokeAt = now;
    },
    /** The computer was removed. If it comes back, it starts again. */
    forget(environmentId: EnvironmentId) {
      tracked.delete(environmentId);
    },
    /** The number of drops, when this connection just came back from one too many. */
    observe(
      environmentId: EnvironmentId,
      phase: EnvironmentConnectionPhase,
      /** Null while the connection has no address. */
      overTunnel: boolean | null,
      now: number,
    ): number | null {
      const current = tracked.get(environmentId);
      if (phase === "connecting" || phase === "reconnecting") {
        if (current?.overTunnel && current.droppedAt === null) current.droppedAt = now;
        return null;
      }
      if (phase !== "connected") {
        // No network, switched off, or refused: this gap says nothing about a proxy.
        if (current) tracked.set(environmentId, { ...current, overTunnel: false, droppedAt: null });
        return null;
      }
      const droppedAt = current?.droppedAt ?? null;
      const recent = (current?.drops ?? []).filter((at) => now - at < WINDOW_MS);
      const stalled =
        droppedAt !== null && now - droppedAt < LONGEST_STALL_MS && droppedAt - wokeAt > WAKE_MS;
      const drops = stalled ? [...recent, droppedAt] : recent;
      tracked.set(environmentId, {
        // A connection that breaks can lose its address before its phase changes.
        overTunnel: overTunnel ?? current?.overTunnel ?? false,
        droppedAt: null,
        drops,
      });
      return stalled && drops.length >= DROPS_BEFORE_HINT ? drops.length : null;
    },
  };
}
