/**
 * [INPUT]: The server secret store.
 * [OUTPUT]: The name of the paused mark, and publishesUnlessPaused: whether a computer that has agent activity publishing switched on publishes now.
 * [POS]: The one fact about a paused computer that cloud/config.ts and the agent activity publisher read. A file that imports nothing of Bottega's remote control, so those two can import it; bottega/remoteControl.ts holds the states.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";

/**
 * Set while the account's plan keeps remote control from this computer. The user's choice is
 * still "on", so the CLI's link wish stays and the computer asks for its tunnel again by
 * itself. While the mark is set the computer is paused, whatever else it stores.
 */
export const CLOUD_REMOTE_CONTROL_PAUSED = "cloud-remote-control-paused";

/**
 * A paused computer publishes no agent activity and does not say that it does: the relay
 * sends none to the account's phones, and no phone can open the computer. The stored
 * preference stays as the user set it.
 */
export const publishesUnlessPaused = (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
  enabled: boolean,
) =>
  enabled
    ? Effect.map(secrets.get(CLOUD_REMOTE_CONTROL_PAUSED), Option.isNone)
    : Effect.succeed(false);
