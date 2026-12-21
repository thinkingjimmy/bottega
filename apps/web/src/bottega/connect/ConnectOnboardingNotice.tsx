/**
 * [INPUT]: The account id (null when this computer is not the viewer's), this computer's settled remote control reading, the Connect peers, the computers that can be opened, and the Open action.
 * [OUTPUT]: The one-time hint above the device map: the first phone or tablet is connected, or this computer can use another computer (with its Open button). Each shows once for an account on this client, and only while it is true.
 * [POS]: Bottega Connect onboarding hint; it keeps the record of what it showed in this client's local storage.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { type ConnectDeviceItem } from "./connectDevices.logic";
import {
  CONNECT_ONBOARDING_HINTS_STORAGE_KEY,
  type ConnectOnboardingHint,
  connectOnboardingHintApplies,
  ConnectOnboardingHintsSchema,
  EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
  markConnectOnboardingHintShown,
  resolveConnectOnboardingHint,
} from "./connectOnboarding.logic";

interface NoticeProps {
  readonly remoteControl: "on" | "off" | null;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly openableComputerIds: ReadonlySet<string>;
  readonly onOpenComputer: (computer: ConnectDeviceItem) => void;
}

export function ConnectOnboardingNotice({
  accountId,
  ...props
}: NoticeProps & { readonly accountId: string | null }) {
  // The key gives each account its own hint: one that the last account saw or closed must
  // not stay for the next, and without an eligible account nothing is shown or recorded.
  return accountId === null ? null : (
    <AccountOnboardingNotice key={accountId} accountId={accountId} {...props} />
  );
}

function AccountOnboardingNotice({
  accountId,
  remoteControl,
  peers,
  openableComputerIds,
  onOpenComputer,
}: NoticeProps & { readonly accountId: string }) {
  const gt = useGT();
  const [shown, setShown] = useLocalStorage(
    CONNECT_ONBOARDING_HINTS_STORAGE_KEY,
    EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
    ConnectOnboardingHintsSchema,
  );
  const due = resolveConnectOnboardingHint({
    accountId,
    remoteControl,
    peers,
    openableComputerIds,
    shown,
  });

  // The hint this visit announced. The record stops the next visit, not this one, so the hint
  // stays until the user closes it, leaves the page, or its device stops being what it says.
  const [announced, setAnnounced] = useState<ConnectOnboardingHint | null>(null);
  const [closed, setClosed] = useState(false);
  const device =
    announced === null
      ? undefined
      : peers.find(
          (peer) =>
            peer.id === announced.deviceId &&
            connectOnboardingHintApplies(announced.kind, peer, openableComputerIds),
        );
  if (due !== null && announced?.kind !== due.kind) {
    setAnnounced(due);
    setClosed(false);
  } else if (announced !== null && device === undefined) {
    // It was recorded when it was announced, so it does not come back with the device.
    setAnnounced(null);
  }

  const dueKind = due?.kind ?? null;
  const recordShown = useEffectEvent((kind: ConnectOnboardingHint["kind"]) => {
    setShown((current) => markConnectOnboardingHintShown(current, accountId, kind));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Records in this client's storage that the hint was shown, so the next visit to the page stays quiet.
  useEffect(() => {
    if (dueKind !== null) recordShown(dueKind);
  }, [dueKind]);

  if (announced === null || device === undefined || closed) return null;

  const notice =
    announced.kind === "device-connected"
      ? {
          text:
            device.role === "tablet"
              ? gt`${{ device: device.name }} is connected. Try it: send a message to an agent from your tablet.`
              : gt`${{ device: device.name }} is connected. Try it: send a message to an agent from your phone.`,
          action: (
            <Button size="sm" variant="outline" onClick={() => setClosed(true)}>
              {gt({ context: "button, closes a hint the user has read" })`Got it`}
            </Button>
          ),
        }
      : {
          text: gt`This computer can use ${{ computer: device.name }} now.`,
          action: (
            // A long computer name shortens inside the button instead of pushing it out of the card.
            <Button size="sm" className="max-w-full" onClick={() => onOpenComputer(device)}>
              <span className="truncate">{gt`Open ${{ computer: device.name }}`}</span>
            </Button>
          ),
        };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-3.5 py-3"
    >
      <p className="flex min-w-0 flex-1 items-start gap-2.5 text-sm text-foreground">
        <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-success" />
        <span className="min-w-0">{notice.text}</span>
      </p>
      {notice.action}
    </div>
  );
}
