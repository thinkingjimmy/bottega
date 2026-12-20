/**
 * [INPUT]: The account id, this computer's remote control reading, the Connect peers, and the Open action.
 * [OUTPUT]: The one-time hint above the device map: the first phone or tablet is connected, or this computer can use another computer (with its Open button). Each shows once for an account on this client.
 * [POS]: Bottega Connect onboarding hint; it keeps the record of what it showed in this client's local storage.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { type ConnectDeviceItem } from "./connectDevices.logic";
import {
  canOpenConnectComputer,
  CONNECT_ONBOARDING_HINTS_STORAGE_KEY,
  type ConnectOnboardingHint,
  ConnectOnboardingHintsSchema,
  EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
  markConnectOnboardingHintShown,
  resolveConnectOnboardingHint,
} from "./connectOnboarding.logic";

export function ConnectOnboardingNotice({
  accountId,
  remoteControlOn,
  peers,
  onOpenComputer,
}: {
  readonly accountId: string | null;
  readonly remoteControlOn: boolean;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly onOpenComputer: (computer: ConnectDeviceItem) => void;
}) {
  const gt = useGT();
  const [shown, setShown] = useLocalStorage(
    CONNECT_ONBOARDING_HINTS_STORAGE_KEY,
    EMPTY_CONNECT_ONBOARDING_HINTS_STATE,
    ConnectOnboardingHintsSchema,
  );
  const due = resolveConnectOnboardingHint({ accountId, remoteControlOn, peers, shown });

  // The hint this visit announced. The record stops the next visit, not this one, so the hint
  // stays until the user closes it or leaves the page.
  const [announced, setAnnounced] = useState<ConnectOnboardingHint | null>(null);
  const [closed, setClosed] = useState(false);
  if (due !== null && announced?.kind !== due.kind) {
    setAnnounced(due);
    setClosed(false);
  }

  const dueKind = due?.kind ?? null;
  const recordShown = useEffectEvent((kind: ConnectOnboardingHint["kind"]) => {
    if (accountId === null) return;
    setShown((current) => markConnectOnboardingHintShown(current, accountId, kind));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Records in this client's storage that the hint was shown, so the next visit to the page stays quiet.
  useEffect(() => {
    if (dueKind !== null) recordShown(dueKind);
  }, [dueKind]);

  if (announced === null || closed) return null;

  const notice = (() => {
    if (announced.kind === "device-connected") {
      return {
        text:
          announced.deviceRole === "tablet"
            ? gt`${{ device: announced.deviceName }} is connected. Try it: send a message to an agent from your tablet.`
            : gt`${{ device: announced.deviceName }} is connected. Try it: send a message to an agent from your phone.`,
        action: (
          <Button size="sm" variant="outline" onClick={() => setClosed(true)}>
            {gt({ context: "button, closes a hint the user has read" })`Got it`}
          </Button>
        ),
      };
    }
    // The button must work when it is pressed, so the hint follows the computer as it is now.
    const computer = peers.find((peer) => peer.id === announced.computerId);
    if (computer === undefined || !canOpenConnectComputer(computer)) return null;
    return {
      text: gt`This computer can use ${{ computer: computer.name }} now.`,
      action: (
        // A long computer name shortens inside the button instead of pushing it out of the card.
        <Button size="sm" className="max-w-full" onClick={() => onOpenComputer(computer)}>
          <span className="truncate">{gt`Open ${{ computer: computer.name }}`}</span>
        </Button>
      ),
    };
  })();
  if (notice === null) return null;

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
