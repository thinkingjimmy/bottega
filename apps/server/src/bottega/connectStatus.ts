/**
 * [INPUT]: The server secret store, the link facts `bottega connect status` reads, and the plan of bottega/connectPlanAccount.ts.
 * [OUTPUT]: What `bottega connect status` shows of this computer's remote control and of its account's plan: readRemoteControlStatus (the state, whether Connect is wanted, whether a tunnel can be checked, and the plan), its two lines (remoteControlStatusLines), and the note of a paused computer (pausedStatusNote).
 * [POS]: The Bottega part of `bottega connect status`, kept out of the inherited cli/connect.ts. The line "Remote control" comes only from what this computer stores, and the line "Plan" only from the plan.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentRemoteControlState } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import type { CliDesiredLinkMode } from "../cloud/CliState.ts";
import { type ConnectPlanStatus, readPlanForStatus } from "./connectPlanAccount.ts";
import { isRemoteControlPaused, remoteControlSetting } from "./remoteControl.ts";

export interface RemoteControlStatus {
  /** "paused": the account's plan keeps other devices from this computer; it comes back by itself. */
  readonly remoteControl: EnvironmentRemoteControlState;
  /** `null` when the relay has no plan to show. */
  readonly plan: ConnectPlanStatus | null;
}

/**
 * What `bottega connect status` goes by. A link made in an app saves the tunnel config and
 * no CLI wish, and a paused computer keeps the user's choice without a tunnel config: both
 * are `desired`. Only a managed link that is not paused has a tunnel to check.
 */
export const readRemoteControlStatus = Effect.fn("connectStatus.read")(function* (link: {
  readonly cliDesired: boolean;
  readonly cliMode: CliDesiredLinkMode;
  readonly managedTunnel: boolean;
  readonly revoked: boolean;
}) {
  const paused = yield* isRemoteControlPaused(yield* ServerSecretStore.ServerSecretStore);
  const desired = link.cliDesired || link.managedTunnel || paused;
  return {
    desired,
    checksReachability: desired && link.cliMode === "managed" && !paused,
    remoteControl: paused ? ("paused" as const) : remoteControlSetting(link),
    plan: yield* readPlanForStatus,
  };
});

export const remoteControlStatusLines = (status: RemoteControlStatus): ReadonlyArray<string> => [
  `  Remote control: ${status.remoteControl}`,
  ...(status.plan === null ? [] : [`  Plan: ${status.plan.summary}`]),
];

/**
 * What a paused computer says in place of its reachability: it has no tunnel to check, and
 * the plan is what keeps it off. `null` for a computer that is not paused.
 */
export const pausedStatusNote = (
  remoteControl: EnvironmentRemoteControlState,
  buyCommand: string,
): ReadonlyArray<string> | null =>
  remoteControl === "paused"
    ? [
        "",
        `Remote control is paused: the plan of your Bottega account has ended, or it has no place for this computer. It turns on again by itself when the plan allows it. Buy a plan with \`${buyCommand}\`.`,
      ]
    : null;
