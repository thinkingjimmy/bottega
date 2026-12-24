import { useAtomValue } from "@effect/atom-react";
import { useAuth } from "@clerk/react";
import { findErrorTraceId, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthRelayReadScope, AuthRelayWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import * as Schema from "effect/Schema";
import { useState } from "react";
import { useMessages, msg } from "gt-react";

// bottega: see tunnelLimitFromLinkFailure.
import { accountFullLimit } from "../bottega/connect/ConnectAccountFullDialog.logic";
// bottega: the relay's refusal of a link for an ended plan is an answer, not an error.
import { linkRefusedByEndedPlan } from "../bottega/access/remoteControlTurnOn.logic";
import { toastManager } from "../components/ui/toast";

import { stackedThreadToast } from "../components/ui/toastHelpers";
import { relayFailureReason } from "./relayFailureReason";
import { relayEnvironmentDiscovery } from "../state/relay";
import {
  readEnvironmentCanConfigureRelay,
  readEnvironmentScope,
  useEnvironmentCanConfigureRelay,
} from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { isCloudEnvironmentLinkError, type CloudLinkTarget } from "./linkEnvironment";
import { refreshManagedTunnelUsage } from "./managedRelayState";
import {
  linkEnvironment as linkEnvironmentAtom,
  // bottega: the link a computer makes when it joins the account at sign-in.
  linkEnvironmentAtSignIn as linkEnvironmentAtSignInAtom,
  unlinkEnvironment as unlinkEnvironmentAtom,
  updateEnvironmentPreferences as updateEnvironmentPreferencesAtom,
} from "./linkEnvironmentAtoms";
import { readCachedCloudLinkState, useCloudLinkState } from "./cloudLinkState";
import { resolveRelayClerkTokenOptions } from "./publicConfig";
import { cloudChangeReplacesLink, isManagedTunnelActive } from "./t3ConnectState";

export interface CloudLinkDesiredState {
  readonly managedTunnel: boolean;
  readonly publish: boolean;
  readonly holdWebhooksWhileOffline?: boolean;
}

const isManagedRelayRequestFailedError = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);
const isManagedRelayClientError = Schema.is(ManagedRelay.ManagedRelayClientError);

/** The account's tunnel cap when the relay refused a new tunnel for being at it. */
function tunnelLimitFromLinkFailure(cause: unknown): number | null {
  if (!isCloudEnvironmentLinkError(cause)) return null;
  const relayCause = cause.cause;
  if (!isManagedRelayRequestFailedError(relayCause)) return null;
  // bottega: a plan whose computers are all in use is a full account too.
  return accountFullLimit(relayCause.relayError);
}

export function useCloudLinkController(environmentId: EnvironmentId | null) {
  const m = useMessages();
  const { getToken, isSignedIn } = useAuth();
  // bottega: the post-mutation refresh runs serial behind any in-flight one, so it cannot
  // join a listing fetch that started before the mutation and come back pre-mutation.
  const refreshRelayEnvironments = useAtomCommand(relayEnvironmentDiscovery.refreshAfterMutation, {
    reportFailure: false,
  });
  const linkEnvironment = useAtomCommand(linkEnvironmentAtom, {
    reportFailure: false,
  });
  // bottega: the sign-in link asks the relay first whether this computer turns remote control on.
  const linkEnvironmentAtSignIn = useAtomCommand(linkEnvironmentAtSignInAtom, {
    reportFailure: false,
  });
  const unlinkEnvironment = useAtomCommand(unlinkEnvironmentAtom, {
    reportFailure: false,
  });
  const updateEnvironmentPreferences = useAtomCommand(updateEnvironmentPreferencesAtom, {
    reportFailure: false,
  });
  const cloudLinkState = useCloudLinkState(environmentId);
  const relayEnvironments = useAtomValue(relayEnvironmentDiscovery.stateValueAtom).environments;
  const relayProviderKind = environmentId
    ? relayEnvironments.get(environmentId)?.environment.endpoint.providerKind
    : undefined;
  const [operationError, setOperationError] = useState<string | null>(null);
  const [tunnelLimit, setTunnelLimit] = useState<number | null>(null);

  const reportUpdateFailure = (cause: unknown, reason?: string) => {
    const message =
      thrownErrorMessage(cause, m) ?? m(msg("Could not update Bottega Connect access."));
    const traceId = findErrorTraceId(cause);
    console.error("[t3-connect] Could not update Bottega Connect", { message, traceId, cause });
    setOperationError(traceId ? m(msg`${{ message }} Trace ID: ${{ traceId }}`) : message);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Could not update Bottega Connect")),
        description: reason ?? relayFailureReason(cause, m) ?? message,
        ...(traceId
          ? {
              actionProps: {
                children: m(msg("Copy trace ID")),
                onClick: () => void navigator.clipboard?.writeText(traceId),
              },
              actionVariant: "outline",
            }
          : {}),
        data: { hideCopyButton: true },
      }),
    );
  };

  const linkData = cloudLinkState.data;
  const linkRevoked = linkData?.linkRevoked ?? false;
  const managedTunnelActive = linkData ? isManagedTunnelActive(linkData, relayProviderKind) : false;
  const managedTunnelOutOfSync =
    linkData !== null && !managedTunnelActive && isManagedTunnelActive(linkData, undefined);
  const publishAgentActivity = cloudLinkState.data?.publishAgentActivity ?? false;
  const holdWebhooksWhileOffline = cloudLinkState.data?.holdWebhooksWhileOffline ?? false;
  const linked = !linkRevoked && (cloudLinkState.data?.linked ?? false);
  const canConfigureRelay = useEnvironmentCanConfigureRelay(environmentId);
  const needsRelayConfiguration = (desired: CloudLinkDesiredState) =>
    !canConfigureRelay &&
    linkData !== null &&
    cloudChangeReplacesLink(linkData, relayProviderKind, desired);

  const reconcileCloudState = async (
    desired: CloudLinkDesiredState,
    // bottega: a turn-on answers when the link is written; the listing catches up on its own.
    // With `atSignIn` the relay decides whether the link turns remote control on, and the
    // callback hears the reading as soon as it is known.
    options?: {
      readonly awaitRelayListing?: boolean;
      readonly atSignIn?: (remoteControl: "on" | "off") => void;
      // bottega: hears that the relay refused the link because the account is full.
      readonly onAccountFull?: () => void;
      // bottega: hears that the relay refused the link because the account's plan has ended.
      readonly onPlanEnded?: () => void;
    },
  ): Promise<boolean> => {
    setOperationError(null);
    setTunnelLimit(null);
    const target = cloudLinkState.target;
    if (!target) {
      reportUpdateFailure(new Error(m(msg("Choose an environment first."))));
      return false;
    }
    const environmentId = target.environmentId;
    const canManageLink = () => {
      if (
        !readEnvironmentScope(environmentId, AuthRelayReadScope) ||
        !readEnvironmentScope(environmentId, AuthRelayWriteScope)
      ) {
        reportUpdateFailure(
          new Error(
            m(msg("This connection needs permission to view and manage Bottega Connect settings.")),
          ),
        );
        return false;
      }
      return true;
    };
    const readLinkState = () => {
      const state = readCachedCloudLinkState(target);
      if (state === null) {
        reportUpdateFailure(
          new Error(m(msg("Wait until the current Bottega Connect settings can be read."))),
        );
      }
      return state;
    };
    if (!canManageLink()) return false;
    const wantsLink = desired.managedTunnel || desired.publish;
    if (wantsLink && readLinkState() === null) return false;
    const tokenResult = await settlePromise(() => getToken(resolveRelayClerkTokenOptions()));
    if (!canManageLink()) return false;

    // A failed mutation may have partially applied, so refresh server state on every exit.
    if (!wantsLink) {
      // Unlink needs no relay token; failed token reads must still allow it.
      const unlinkResult = await unlinkEnvironment({
        target,
        clerkToken: tokenResult._tag === "Success" ? (tokenResult.value ?? null) : null,
      });
      refreshManagedTunnelUsage();
      if (unlinkResult._tag === "Failure") {
        if (!isAtomCommandInterrupted(unlinkResult)) {
          const cause = squashAtomCommandFailure(unlinkResult);
          // Only the relay delete fails with a relay error, and it runs after the local unlink.
          const relayKeptLink =
            isCloudEnvironmentLinkError(cause) && isManagedRelayClientError(cause.cause);
          reportUpdateFailure(
            cause,
            relayKeptLink
              ? m(
                  msg(
                    "Disconnected here, but Bottega Connect still lists it. Remove it in Account.",
                  ),
                )
              : undefined,
          );
        }
        cloudLinkState.refresh();
        await refreshRelayEnvironments();
        return false;
      }
    } else {
      const currentLinkState = readLinkState();
      if (currentLinkState === null) return false;
      // bottega: a sign-in joins only a computer without a live link. This state is read after
      // the token wait, so a link that a refresh found meanwhile (an off member, say) is seen
      // here: nothing is reserved, linked, or written for it.
      if (options?.atSignIn && currentLinkState.linked && currentLinkState.linkRevoked !== true) {
        return true;
      }
      if (tokenResult._tag === "Failure") {
        reportUpdateFailure(squashAtomCommandFailure(tokenResult));
        return false;
      }
      const clerkToken = tokenResult.value;
      if (!clerkToken) {
        reportUpdateFailure(new Error(m(msg("Sign in to Bottega Connect before enabling this."))));
        return false;
      }
      if (cloudChangeReplacesLink(currentLinkState, relayProviderKind, desired)) {
        if (!readEnvironmentCanConfigureRelay(environmentId)) {
          reportUpdateFailure(
            new Error(
              m(
                msg(
                  "This connection needs the relay configuration permission to configure Bottega Connect.",
                ),
              ),
            ),
          );
          return false;
        }
        // bottega: a sign-in link turns remote control on only when the relay reserved it.
        const linkResult = options?.atSignIn
          ? await linkEnvironmentAtSignIn({
              target,
              clerkToken,
              freshClerkToken: () => getToken(resolveRelayClerkTokenOptions()),
              onRemoteControl: options.atSignIn,
            })
          : await linkEnvironment({
              target,
              clerkToken,
              mode: desired.managedTunnel ? "managed" : "publish_only",
            });
        // Any link attempt can change the account's tunnel count.
        refreshManagedTunnelUsage();
        if (linkResult._tag === "Failure") {
          if (!isAtomCommandInterrupted(linkResult)) {
            const cause = squashAtomCommandFailure(linkResult);
            // The caller shows an upgrade prompt instead of an error.
            const limit = tunnelLimitFromLinkFailure(cause);
            // bottega: the caller says an ended plan where the user asked; it gets no error toast.
            if (limit === null && options?.onPlanEnded && linkRefusedByEndedPlan(cause)) {
              options.onPlanEnded();
            } else if (limit === null) reportUpdateFailure(cause);
            else {
              setTunnelLimit(limit);
              // bottega: the caller offers to switch remote control to this computer.
              options?.onAccountFull?.();
            }
          }
          cloudLinkState.refresh();
          return false;
        }
      }
      if (!canManageLink() || readLinkState() === null) {
        cloudLinkState.refresh();
        return false;
      }
      const prefResult = await updateEnvironmentPreferences({
        target,
        publishAgentActivity: desired.publish,
        ...(desired.holdWebhooksWhileOffline === undefined
          ? {}
          : { holdWebhooksWhileOffline: desired.holdWebhooksWhileOffline }),
      });
      if (prefResult._tag === "Failure") {
        if (!isAtomCommandInterrupted(prefResult)) {
          reportUpdateFailure(squashAtomCommandFailure(prefResult));
        }
        cloudLinkState.refresh();
        return false;
      }
    }

    cloudLinkState.refresh();
    // bottega: one post-mutation refresh, built once: with awaitRelayListing false the caller
    // does not pay the listing's wait; its failure is reported either way.
    const refreshed = refreshRelayEnvironments().then((refreshResult) => {
      if (refreshResult._tag === "Failure" && !isAtomCommandInterrupted(refreshResult)) {
        reportUpdateFailure(squashAtomCommandFailure(refreshResult));
        return false;
      }
      return true;
    });
    if (options?.awaitRelayListing === false) {
      void refreshed;
      return true;
    }
    return refreshed;
  };

  // bottega: A preference write that never touches the link, for a computer whose remote
  // control is off: the reconcile path would unlink it.
  const setCloudPreferences = async (input: {
    readonly target: CloudLinkTarget;
    readonly publishAgentActivity: boolean;
    readonly holdWebhooksWhileOffline?: boolean;
  }) => {
    const prefResult = await updateEnvironmentPreferences(input);
    if (prefResult._tag === "Failure") {
      if (!isAtomCommandInterrupted(prefResult)) {
        reportUpdateFailure(squashAtomCommandFailure(prefResult));
      }
      cloudLinkState.refresh();
      return false;
    }
    cloudLinkState.refresh();
    return true;
  };

  return {
    isSignedIn,
    linkState: cloudLinkState,
    // bottega: true only when the relay listing itself contains this environment's tunnel —
    // the turn-on confirmation, which a missing listing must not satisfy.
    listedTunnelActive: relayProviderKind === "cloudflare_tunnel",
    linked,
    linkRevoked,
    managedTunnelActive,
    managedTunnelOutOfSync,
    publishAgentActivity,
    holdWebhooksWhileOffline,
    operationError,
    tunnelLimit,
    needsRelayConfiguration,
    reconcileCloudState,
    setCloudPreferences,
  };
}
