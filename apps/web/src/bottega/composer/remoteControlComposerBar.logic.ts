/**
 * [INPUT]: The thread environment's availability and connection phase, the time its remote control lifted, and the account plan's ended kind.
 * [OUTPUT]: resolveRemoteControlComposerBar — which bar replaces the composer (off, paused, connecting) — and nextComposerLiftClock, the render-time lift tracking of the 60-second connecting window.
 * [POS]: Bottega Connect: the pure decision behind RemoteControlComposerBar, kept free of React so every row is tested in a table.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentListAvailability } from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentConnectionPresentation } from "@t3tools/client-runtime/connection";

/** The computer is back but not connected yet: the bar reads "Connecting" for this long. */
export const CONNECTING_COMPOSER_BAR_GRACE_MS = 60_000;

export type RemoteControlComposerBarKind = "off" | "paused" | "connecting";

const offOrPaused = (value: EnvironmentListAvailability | undefined) =>
  value === "remoteControlOff" || value === "remoteControlPaused";

/**
 * Which bar stands in the composer's place, or null when the composer shows. Off and paused
 * always win. "connecting" holds for the grace after the lift; then the ordinary banner
 * takes over.
 */
export function resolveRemoteControlComposerBar(input: {
  readonly availability: EnvironmentListAvailability | undefined;
  /** The environment connection's phase; "connected" ends every bar. */
  readonly connected: boolean;
  /** When the availability last left off/paused (epoch ms); null while it is off or paused, or never seen. */
  readonly offLiftedAt: number | null;
  readonly now: number;
}): RemoteControlComposerBarKind | null {
  if (input.availability === "remoteControlOff") return "off";
  if (input.availability === "remoteControlPaused") return "paused";
  if (input.connected) return null;
  if (
    input.offLiftedAt !== null &&
    input.now - input.offLiftedAt < CONNECTING_COMPOSER_BAR_GRACE_MS
  ) {
    return "connecting";
  }
  return null;
}

/** The lift clock of one environment: the availability it last saw, and when it left off/paused. */
export interface ComposerLiftClock {
  readonly environmentId: string | null;
  readonly availability: EnvironmentListAvailability | undefined;
  readonly offLiftedAt: number | null;
}

/**
 * The next lift clock, decided during render so no frame shows the composer it replaces.
 * The clock belongs to one environment: a thread switch starts it fresh. A listing still
 * loading is transparent; a connected computer clears the clock.
 */
export function nextComposerLiftClock(input: {
  readonly clock: ComposerLiftClock;
  readonly environmentId: string | null;
  readonly availability: EnvironmentListAvailability | undefined;
  readonly connected: boolean;
  readonly now: number;
}): ComposerLiftClock {
  if (input.environmentId !== input.clock.environmentId) {
    return {
      environmentId: input.environmentId,
      availability: input.availability,
      offLiftedAt: null,
    };
  }
  // Connected ends the lift for good, also when the online computer has no entry in the
  // availability map: a failure after this is an ordinary one and starts no clock.
  if (input.connected) {
    if (input.clock.offLiftedAt === null && input.clock.availability === input.availability) {
      return input.clock;
    }
    return { ...input.clock, availability: input.availability, offLiftedAt: null };
  }
  if (input.availability === undefined) return input.clock;
  if (offOrPaused(input.availability)) {
    if (input.clock.offLiftedAt === null && input.clock.availability === input.availability) {
      return input.clock;
    }
    return { ...input.clock, availability: input.availability, offLiftedAt: null };
  }
  if (offOrPaused(input.clock.availability) && input.clock.offLiftedAt === null) {
    return { ...input.clock, availability: input.availability, offLiftedAt: input.now };
  }
  if (input.clock.availability === input.availability) return input.clock;
  return { ...input.clock, availability: input.availability };
}

/**
 * True while the recovery relisting watch runs for a displayed thread: any bar shows, or only a
 * new listing brings the computer's connection back. That is so after a retryable refusal, and
 * after remote control was off: such a connection stays blocked when the computer needs longer
 * than the connecting bar lasts. A chat that is not displayed asks nothing.
 */
export function remoteControlRecoveryRelistingActive(input: {
  readonly displayed: boolean;
  readonly bar: RemoteControlComposerBarKind | null;
  /** The account lists the computer. */
  readonly relayManaged: boolean;
  readonly connection: Pick<
    EnvironmentConnectionPresentation,
    "retryableHostRefusal" | "failureCause"
  > | null;
}): boolean {
  const waitsForListing =
    input.relayManaged &&
    (input.connection?.retryableHostRefusal === true ||
      input.connection?.failureCause === "tunnel_not_enabled");
  return input.displayed && (input.bar !== null || waitsForListing);
}
