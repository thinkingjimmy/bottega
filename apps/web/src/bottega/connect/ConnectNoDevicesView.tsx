/**
 * [INPUT]: Signed-in account email, QR link URL, and host state.
 * [OUTPUT]: Stage 2 (Signed-in, 0 other devices): the Account Card, then the three-step guide for this computer, or one QR card when this app has no computer of the account to share.
 * [POS]: Intermediate Connect stage with zero settings and no waiting spinner; auto-advances on first device.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_WEBSITE_URL } from "@t3tools/shared/bottega/brand";
import { T, useGT } from "gt-react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import { QRCodeSvg } from "~/components/ui/qr-code";
import { ConnectAccountCard } from "./ConnectAccountCard";
import { ConnectGuide } from "./ConnectGuide";

export function ConnectNoDevicesView({
  host,
  controllerOnly,
}: {
  readonly host: SharingHost;
  readonly controllerOnly: boolean;
}) {
  const gt = useGT();
  const account = useSharingAccount();
  const email =
    !host.account.id || host.account.viewerMatches
      ? (account.email ?? host.account.label ?? account.name)
      : (host.account.label ?? account.email ?? account.name);

  // bottega: the guide starts at "this computer is ready", so it needs a computer that this
  // account can switch. Hosted web has no primary environment, and a computer of another
  // account is not the viewer's to share.
  const showGuide =
    host.environmentId !== null &&
    account.signedIn &&
    (host.account.id === null || host.account.viewerMatches);

  return (
    <>
      <ConnectAccountCard host={host} controllerOnly={controllerOnly} />

      {showGuide ? (
        <ConnectGuide email={email} controllerOnly={controllerOnly} />
      ) : (
        <div className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center">
          <div className="flex size-[116px] shrink-0 items-center justify-center rounded-xl border border-border/70 bg-white p-2.5">
            <QRCodeSvg value={BOTTEGA_WEBSITE_URL} size={96} />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5">
            <h2 className="text-base font-semibold text-foreground">
              <T>Open Bottega on another device and sign in with the same account</T>
            </h2>
            <div className="space-y-1 text-sm leading-relaxed text-muted-foreground">
              <p>
                <T>On your phone: scan the code to open Bottega, then sign in.</T>
              </p>
              <p>
                {email
                  ? gt`On another computer: open Bottega and sign in with ${{ email }}. It will appear here automatically.`
                  : gt`On another computer: open Bottega and sign in with the same account. It will appear here automatically.`}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
