/**
 * [INPUT]: Linked account state, host status, error/offline state, and sign-out/retry handlers.
 * [OUTPUT]: Shared Account Card for Stages 2 & 3 with integrated calm monochrome disconnect recovery strip.
 * [POS]: Top card of signed-in Connect views; zero amber/orange warning boxes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useState } from "react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import { toastManager } from "~/components/ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

export function ConnectAccountCard({
  host,
  controllerOnly,
}: {
  readonly host: SharingHost;
  readonly controllerOnly: boolean;
}) {
  const gt = useGT();
  const account = useSharingAccount();
  const linked = host.account;
  const hosted = host.environmentId === null;
  const searchTarget = useSettingsSearchTarget<HTMLElement>("connect-account");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  const label = linked.label ?? account.name ?? account.email ?? gt`Bottega account`;
  const initial = ([...label][0] ?? "B").toUpperCase();
  const avatar = !linked.id || linked.viewerMatches ? account.avatar : null;
  const showAvatar = avatar !== null && failedAvatarUrl !== avatar;
  const errorText = linked.error ?? account.error;
  const traceId = host.environment?.connection.traceId ?? null;
  const offlineOrError =
    Boolean(errorText) ||
    (!hosted &&
      !linked.active &&
      !controllerOnly &&
      !linked.loading &&
      Boolean(account.hostDenial));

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

  const diagnosticSummary = [errorText, traceId ? gt`Diagnostic ID ${{ id: traceId }}` : null]
    .filter(Boolean)
    .join(" · ");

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
          {offlineOrError ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-foreground">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-warning ring-2 ring-warning/25"
              />
              <span className="font-medium">
                {account.outOfComputers
                  ? gt`Account computer limit reached`
                  : gt`Can't reach the account service right now`}
              </span>
            </p>
          ) : (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{statusLine}</p>
          )}
        </div>

        {linked.canSignOut ? (
          <button
            type="button"
            disabled={linked.busy}
            onClick={() =>
              setConfirmation({
                title: gt`Sign out of your Bottega account?`,
                description: gt`Other devices will no longer connect to this computer until you sign in again.`,
                action: gt`Sign out`,
                run: linked.signOut,
              })
            }
            className="h-7 shrink-0 cursor-pointer rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <T>Sign out</T>
          </button>
        ) : null}
      </div>

      {offlineOrError ? (
        <div className="flex flex-col gap-2 border-t border-border/70 bg-muted/35 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs leading-relaxed text-muted-foreground">
              <span>
                {account.hostDenial ??
                  gt`Other devices can't see this computer for now. It will reconnect once your network is back.`}
              </span>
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
            <button
              type="button"
              disabled={account.busy}
              onClick={() => void account.retryLink()}
              className="h-7 shrink-0 cursor-pointer rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <T>Retry</T>
            </button>
          </div>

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
