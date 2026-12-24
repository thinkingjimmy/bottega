/**
 * [INPUT]: A computer's own Connect API (`/api/connect/plan/check`, `/remote-control/turn-off-paused`, `/remote-control/turn-on`), this client's session on it, and the toast manager.
 * [OUTPUT]: thisComputerKnowsPlans (its server reports its remote control state, so it takes these requests), and the three requests a client makes to a computer that its account's plan paused: checkThisComputersPlan (ask the relay now), withdrawPausedRemoteControl (the user's turn-off where the relay cannot be told), and resumePausedRemoteControl (the user's turn-on: the computer asks for its tunnel and says whether it is still paused). Each one reads the computer's link state again when it has an answer.
 * [POS]: Bottega Connect plans: the client's requests to a paused computer. The computer keeps the truth about "paused" (apps/server/src/bottega/remoteControl.ts); AccessAccount.tsx, useRemoteControlTurnOn.ts and the plan store decide when each request is sent.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { executeConnectedEnvironmentHttpRequest } from "@t3tools/client-runtime/state/environmentHttpAuth";
import {
  createRuntimeCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthRelayWriteScope } from "@t3tools/contracts/auth";
import * as Effect from "effect/Effect";
import { getMessages, msg } from "gt-react";

import { readCachedCloudLinkState, refreshCloudLinkState } from "~/cloud/cloudLinkState";
import type { CloudLinkTarget } from "~/cloud/linkEnvironment";
import { refreshManagedTunnelUsage } from "~/cloud/managedRelayState";
import { toastManager } from "~/components/ui/toast";
import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { relayEnvironmentDiscovery } from "~/state/relay";
import { readEnvironmentScope } from "~/state/session";
import { hostKnowsPlans } from "./remoteControlState";
import { resumeAnswerAsLink, type RemoteControlTurnOnLink } from "./remoteControlTurnOn.logic";

// The computer waits up to 10 seconds for the relay before it answers a check or a turn-off.
const HOST_ANSWER_TIMEOUT_MS = 30_000;
// A turn-on waits for the new tunnel, which the computer gives up to 2 minutes.
const RESUME_TIMEOUT_MS = 150_000;

type HostRequest<A, E, R> = Omit<
  Parameters<typeof executeConnectedEnvironmentHttpRequest<"connect", A, E, R>>[0],
  "group" | "timeoutMs"
>;

/** Runs on the computer with this client's own credentials for it. */
const hostRequest = <A, E, R>(
  target: CloudLinkTarget,
  timeoutMs: number,
  input: HostRequest<A, E, R>,
) =>
  Effect.flatMap(EnvironmentRegistry.EnvironmentRegistry, (registry) =>
    registry.run(
      target.environmentId,
      executeConnectedEnvironmentHttpRequest({ ...input, group: "connect", timeoutMs }),
    ),
  );

const checkPlan = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connect:check-plan",
  execute: ({ target }: { readonly target: CloudLinkTarget }) =>
    hostRequest(target, HOST_ANSWER_TIMEOUT_MS, {
      method: "POST",
      url: (urls) => urls.checkPlan(),
      request: ({ client, headers }) => client.checkPlan({ headers }),
    }),
});

const turnOffPaused = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connect:turn-off-paused-remote-control",
  execute: ({ target }: { readonly target: CloudLinkTarget }) =>
    hostRequest(target, HOST_ANSWER_TIMEOUT_MS, {
      method: "POST",
      url: (urls) => urls.turnOffPausedRemoteControl(),
      request: ({ client, headers }) => client.turnOffPausedRemoteControl({ headers }),
    }),
});

const turnOnPaused = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connect:turn-on-paused-remote-control",
  execute: ({ target }: { readonly target: CloudLinkTarget }) =>
    hostRequest(target, RESUME_TIMEOUT_MS, {
      method: "POST",
      url: (urls) => urls.turnOnRemoteControl(),
      request: ({ client, headers }) => client.turnOnRemoteControl({ headers }),
    }),
});

const quietly = { reportFailure: false } as const;

/**
 * True when this computer's server, as its link state was last read, reports its remote
 * control state. Only such a server knows the plan check: an older one is sent nothing.
 */
export function thisComputerKnowsPlans(): boolean {
  const environmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  return environmentId !== null && hostKnowsPlans(readCachedCloudLinkState({ environmentId }));
}

/**
 * Tells this computer's server to ask the relay about the account's plan now. A paused
 * computer asks for its tunnel. Nothing is sent where the app has no computer of its own, or
 * may not change its Connect state. A failure is silent: the server asks again by itself.
 */
export async function checkThisComputersPlan(): Promise<void> {
  const environmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  if (environmentId === null || !readEnvironmentScope(environmentId, AuthRelayWriteScope)) return;
  const target = { environmentId };
  const result = await runAtomCommand(appAtomRegistry, checkPlan, { target }, quietly);
  if (result._tag === "Success") refreshCloudLinkState(target);
}

/**
 * Withdraws the user's choice on a computer that its plan paused, without the relay. True
 * when the computer reads "off" afterwards.
 */
export async function withdrawPausedRemoteControl(target: CloudLinkTarget): Promise<boolean> {
  const result = await runAtomCommand(appAtomRegistry, turnOffPaused, { target }, quietly);
  refreshCloudLinkState(target);
  return result._tag === "Success" && (result.value.remoteControl ?? "off") === "off";
}

/**
 * The user's turn-on of a paused computer. The computer makes no link: it asks for its
 * tunnel now. "linked": the tunnel is back. "paused": the plan still refuses it, which is an
 * answer and no failure. Any other end is told in a toast.
 */
export async function resumePausedRemoteControl(
  target: CloudLinkTarget,
): Promise<RemoteControlTurnOnLink> {
  const result = await runAtomCommand(appAtomRegistry, turnOnPaused, { target }, quietly);
  refreshCloudLinkState(target);
  const link = resumeAnswerAsLink(result._tag === "Success" ? result.value : null);
  if (link === "linked") {
    // The account's listing and its count of computers follow the tunnel that came back.
    void runAtomCommand(
      appAtomRegistry,
      relayEnvironmentDiscovery.refreshAfterMutation,
      undefined,
      quietly,
    );
    refreshManagedTunnelUsage();
  } else if (link === "failed" && !isAtomCommandInterrupted(result)) {
    const m = await getMessages();
    const reason =
      result._tag === "Failure" ? thrownErrorMessage(squashAtomCommandFailure(result), m) : null;
    toastManager.add({
      type: "error",
      title: m(msg("Could not turn on remote control.")),
      ...(reason ? { description: reason } : {}),
    });
  }
  return link;
}
