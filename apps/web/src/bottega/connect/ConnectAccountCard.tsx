/**
 * [INPUT]: Linked account state, client sign-in status, host status, relay discovery status, sign-in/sign-out/retry handlers, and the account's plan while the relay bills.
 * [OUTPUT]: Shared Account Card for Stages 2 & 3 with integrated calm monochrome recovery strips for sign-out split-brain, Clerk load/availability failures, account mismatches, inactive/unlinked hosts, and discovery errors. Its second line and one button say the plan (trial, paid, ended, a payment being confirmed).
 * [POS]: Top card of signed-in Connect views; zero amber/orange warning boxes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isRelayOnlyConnection } from "@t3tools/client-runtime/bottega/connect-compatibility";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import * as Option from "effect/Option";
import { msg, T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon } from "lucide-react";
import { useState } from "react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import { retryClerkLoad } from "~/components/clerk/clerkLoadFailure";
import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { configuredHostedAppUrl, isHostedStaticApp } from "~/hostedPairing";
import { useEnvironments, useRelayEnvironmentDiscovery } from "~/state/environments";
import { relayEnvironmentDiscovery } from "~/state/relay";
import { useAtomCommand } from "~/state/use-atom-command";
import { ConnectAccountPlanButton, ConnectAccountPlanLine } from "./ConnectAccountPlan";
import { resolveConnectAccountCardNotice } from "./connectDevices.logic";
import { useSignInExpired } from "./signInExpiry";

export function ConnectAccountCard({
  host,
  controllerOnly,
}: {
  readonly host: SharingHost;
  readonly controllerOnly: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const account = useSharingAccount();
  const discovery = useRelayEnvironmentDiscovery();
  const refreshRelayEnvironments = useAtomCommand(relayEnvironmentDiscovery.refresh, {
    reportFailure: false,
  });
  const linked = host.account;
  const hosted = host.environmentId === null;
  const searchTarget = useSettingsSearchTarget<HTMLElement>("connect-account");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  const label = linked.label ?? account.name ?? account.email ?? gt`Bottega account`;
  const initial = ([...label][0] ?? "B").toUpperCase();
  const showsViewerAccount = !linked.id || linked.viewerMatches;
  const avatar = showsViewerAccount ? account.avatar : null;
  const showAvatar = avatar !== null && failedAvatarUrl !== avatar;
  const errorText = linked.error ?? account.error;
  const traceId = host.environment?.connection.traceId ?? null;
  const discoveryErrorObj = Option.getOrNull(discovery.error);
  const discoveryError = discoveryErrorObj
    ? (thrownErrorMessage(discoveryErrorObj, m) ?? discoveryErrorObj.message)
    : null;
  const discoveryTraceId = discoveryErrorObj?.traceId ?? null;

  const notice = resolveConnectAccountCardNotice({
    hosted,
    controllerOnly,
    signInStatus: account.signInStatus,
    viewerSignedIn: account.signedIn,
    viewerUserIdKnown: account.userId !== null,
    hostLinked: linked.id !== null,
    // A computer that the account's plan paused is still on by the user's choice: the hint
    // that it has to be turned on at its own keyboard is not for it.
    hostActive: linked.active || account.remoteControlPaused === true,
    hostLoading: linked.loading,
    viewerMatchesHost: linked.viewerMatches,
    hostDenial: account.hostDenial,
    outOfComputers: account.outOfComputers,
    hostError: errorText,
    discoveryOffline: discovery.offline,
    discoveryError,
    discoveryRefreshing: discovery.refreshing,
  });

  const { copyToClipboard } = useCopyToClipboard({
    target: {
      target: "diagnostic details",
      unavailableMessage: msg("Clipboard is unavailable."),
      failureMessage: msg("Could not copy diagnostic details."),
    },
    onCopy: () => {
      toastManager.add({ type: "success", title: gt`Copied` });
    },
  });

  const statusLine = hosted
    ? gt`Bottega account · Ready to connect your computers`
    : controllerOnly
      ? gt`Bottega account · Only controlling other computers`
      : gt`Bottega account · This computer is ready to connect`;

  const signInExpired = useSignInExpired();
  const noticeHeadline = (() => {
    switch (notice) {
      case "sign-in-failed":
        return gt`Account sign-in did not load`;
      case "sign-in-unavailable":
        return gt`Account sign-in is unavailable here`;
      case "session-signed-out":
        return signInExpired ? gt`Your sign-in expired` : gt`Signed out on this computer`;
      case "account-mismatch":
        return gt`Signed in to a different account`;
      case "host-unlinked":
        return gt`This computer is not connected to your account`;
      case "out-of-computers":
        return gt`Account computer limit reached`;
      case "host-error":
        return gt`Can't reach the account service right now`;
      case "discovery-error":
        return gt`Can't load your other devices right now`;
      case null:
        return null;
    }
  })();

  const viewerLabel = account.name ?? account.email;
  const hostedStatic = isHostedStaticApp();
  const noticeDescription = (() => {
    switch (notice) {
      case "sign-in-failed":
        return gt`Check your connection, then try again to see and connect to your other computers.`;
      case "sign-in-unavailable":
        return hostedStatic
          ? gt`Account sign-in is unavailable here.`
          : gt`Open Bottega on this computer or in the web app to sign in and connect to your other computers.`;
      case "session-signed-out":
        return linked.active
          ? gt`Other devices can still reach this computer, but this app needs to sign in again to connect to your other computers.`
          : gt`Sign in again on this computer to connect to your other devices.`;
      case "account-mismatch":
        return linked.label && viewerLabel
          ? gt`This computer is connected to ${{ linkedAccount: linked.label }}, while this app is signed in as ${{ viewerAccount: viewerLabel }}.`
          : gt`This computer is connected to a different account than the one signed in here.`;
      case "host-unlinked":
        return gt`Other devices can't reach this computer right now. Reconnect it to use this computer from your other devices.`;
      case "out-of-computers":
        return (
          account.hostDenial ??
          gt`Your account has reached its computer limit. Sign out an unused computer to add this one.`
        );
      case "host-error":
        return (
          account.hostDenial ??
          gt`Other devices can't see this computer for now. It will reconnect once your network is back.`
        );
      case "discovery-error":
        return discovery.offline
          ? gt`You appear to be offline. Check your connection and try again.`
          : gt`Other computers on your account may not appear until the device list refreshes.`;
      case null:
        return null;
    }
  })();

  const { environments } = useEnvironments();
  const independent = environments
    .filter(
      (env) =>
        env.environmentId !== host.environmentId &&
        !isRelayOnlyConnection(env.entry, env.relayManaged),
    )
    .map((env) => env.label);
  const hostOnlyDisconnect = linked.id !== null && !linked.viewerMatches;
  const activeErrorText = notice === "discovery-error" ? discoveryError : errorText;
  const activeTraceId = notice === "discovery-error" ? discoveryTraceId : traceId;
  const showDiagnosticToggle =
    notice === "host-error" || notice === "out-of-computers" || notice === "discovery-error";
  const showInlineMutationError =
    Boolean(errorText) && notice !== "host-error" && notice !== "out-of-computers";
  const diagnosticSummary = showDiagnosticToggle
    ? [activeErrorText, activeTraceId ? gt`Diagnostic ID ${{ id: activeTraceId }}` : null]
        .filter(Boolean)
        .join(" · ")
    : "";

  const openHostDisconnectOrSignOutConfirmation = () => {
    setConfirmation({
      title: hostOnlyDisconnect
        ? gt`Disconnect this computer from its current account?`
        : gt`Sign out of your Bottega account?`,
      description: hostOnlyDisconnect
        ? gt`Other devices on that account will no longer connect to this computer.`
        : independent.length
          ? gt`You can still connect to ${{ computers: independent.join(", ") }} independently.`
          : gt`Other devices will no longer connect to this computer until you sign in again.`,
      action: hostOnlyDisconnect ? gt`Disconnect` : gt`Sign out`,
      run: async () => {
        const complete = await linked.signOut();
        // The alert and the retry control are on the card behind this dialog.
        if (!complete) setConfirmation(null);
        return complete;
      },
    });
  };

  const openSwitchClientAccountConfirmation = () => {
    setConfirmation({
      title: gt`Switch the account signed in to this app?`,
      description: gt`This signs this app out so you can sign in to the matching account. This computer's current account connection stays active.`,
      action: gt`Switch account`,
      destructive: false,
      run: account.signOutClient,
    });
  };

  const recoveryAction = (() => {
    switch (notice) {
      case "sign-in-failed":
        return (
          <Button size="sm" variant="default" onClick={retryClerkLoad}>
            <T>Try again</T>
          </Button>
        );
      case "sign-in-unavailable":
        return hostedStatic ? null : (
          <Button
            size="sm"
            variant="outline"
            render={<a href={configuredHostedAppUrl()} target="_blank" rel="noopener noreferrer" />}
          >
            <T>Open web app</T>
            <ExternalLinkIcon aria-hidden="true" />
          </Button>
        );
      case "session-signed-out":
        return (
          <Button
            size="sm"
            variant="default"
            disabled={account.busy}
            onClick={() => account.activate(!controllerOnly && !account.hostDenial)}
          >
            <T>Sign in</T>
          </Button>
        );
      case "account-mismatch":
        return (
          <Button
            size="sm"
            variant="default"
            disabled={account.busy}
            onClick={openSwitchClientAccountConfirmation}
          >
            <T>Switch account</T>
          </Button>
        );
      case "host-unlinked":
        return !account.hostDenial ? (
          <Button
            size="sm"
            variant="default"
            disabled={account.busy}
            onClick={() => void account.retryLink()}
          >
            <T>Reconnect</T>
          </Button>
        ) : null;
      case "out-of-computers":
      case "host-error":
        return (
          <Button
            size="sm"
            variant="outline"
            disabled={account.busy}
            onClick={() => void account.retryLink()}
          >
            <T>Retry</T>
          </Button>
        );
      case "discovery-error":
        return (
          <Button
            size="sm"
            variant="outline"
            disabled={discovery.refreshing}
            onClick={() => void refreshRelayEnvironments()}
          >
            <T>Retry</T>
          </Button>
        );
      case null:
        return null;
    }
  })();

  return (
    <section
      id="connect-account"
      ref={searchTarget}
      tabIndex={-1}
      className="overflow-hidden rounded-xl border border-border bg-card outline-none"
    >
      <div className="flex items-center gap-3 px-3.5 py-3">
        {showAvatar ? (
          <img
            src={avatar}
            alt=""
            className="size-[34px] shrink-0 rounded-full object-cover"
            onError={() => setFailedAvatarUrl(avatar)}
          />
        ) : (
          <span
            aria-hidden="true"
            className="grid size-[34px] shrink-0 place-items-center rounded-full bg-foreground text-sm font-bold text-background"
          >
            {initial}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{label}</p>
          {noticeHeadline ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-foreground">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-warning ring-2 ring-warning/25"
              />
              <span className="font-medium">{noticeHeadline}</span>
            </p>
          ) : null}
          {/* The plan of the signed-in account, or the status line while the relay does not
              bill. Under a notice only what the buyer must know about a payment stays. */}
          <ConnectAccountPlanLine
            fallback={noticeHeadline ? null : statusLine}
            viewerAccount={showsViewerAccount}
          />
        </div>

        {/* The card can name the account of this computer instead of the viewer's: the
            viewer's plan, payment and purchase button do not stand beside another account's
            name. */}
        {showsViewerAccount ? <ConnectAccountPlanButton /> : null}

        {linked.canSignOut ? (
          <Button
            size="sm"
            variant="outline"
            disabled={linked.busy}
            onClick={openHostDisconnectOrSignOutConfirmation}
          >
            {hostOnlyDisconnect ? <T>Disconnect computer</T> : <T>Sign out</T>}
          </Button>
        ) : null}
      </div>

      {notice && noticeDescription ? (
        <div className="flex flex-col gap-2 border-t border-border/70 bg-muted/35 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs leading-relaxed text-muted-foreground">
              <span>{noticeDescription}</span>
              {diagnosticSummary ? (
                <button
                  type="button"
                  onClick={() => setDetailsOpen((open) => !open)}
                  className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium text-foreground/80 hover:bg-muted hover:text-foreground"
                >
                  <span>{detailsOpen ? gt`Hide details` : gt`Details`}</span>
                  {detailsOpen ? (
                    <ChevronUpIcon className="size-3" aria-hidden="true" />
                  ) : (
                    <ChevronDownIcon className="size-3" aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </div>
            {recoveryAction}
          </div>

          {showInlineMutationError && errorText ? (
            <p role="alert" className="text-xs text-destructive">
              {errorText}
            </p>
          ) : null}

          {detailsOpen && diagnosticSummary ? (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/70 px-2.5 py-2 font-mono text-2xs text-muted-foreground">
              <span className="min-w-0 break-all">{diagnosticSummary}</span>
              <button
                type="button"
                onClick={() => copyToClipboard(diagnosticSummary)}
                className="shrink-0 cursor-pointer font-sans text-2xs font-medium text-foreground hover:underline"
              >
                <T>Copy</T>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </section>
  );
}
