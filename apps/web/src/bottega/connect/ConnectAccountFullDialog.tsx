/**
 * [INPUT]: An offer to switch remote control, the account's relay listing, the relay discovery's reading of each computer, and the account's plan while the relay bills.
 * [OUTPUT]: The "switch to this computer" dialog: on a full account the user chooses the computer that this one takes the place of. A Basic account that the relay offers the upgrade to also gets "Upgrade to Pro" with its price.
 * [POS]: Bottega Connect remote control: what turning the switch on shows when the account's computers are all taken.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { findPlanOffer, paidPlanOf } from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, part, plural, useGT } from "gt-react";
import { type ReactNode, useId, useState } from "react";

import type { RemoteControlSwitchOffer } from "~/bottega/access/useRemoteControlTurnOn";
import { useManagedRelayEnvironments } from "~/cloud/managedRelayState";
import {
  AlertDialog,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { relayEnvironmentDiscovery } from "~/state/relay";
import {
  type AccountFullChoice,
  accountFullChoices,
  resolveAccountFullChoice,
} from "./ConnectAccountFullDialog.logic";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectCheckout, useConnectPlan } from "./useConnectPlan";

/** One computer of a radio list: its name, and a short note on the right. */
export function ComputerChoiceRow({
  environmentId,
  name,
  note,
  active,
}: {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly note?: string | undefined;
  readonly active: boolean;
}) {
  const nameId = useId();
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-3 transition-colors",
        active
          ? "border-foreground bg-card ring-1 ring-inset ring-foreground"
          : "border-border bg-muted/30 hover:border-foreground/35 hover:bg-muted/50",
      )}
    >
      <Radio value={environmentId} aria-labelledby={nameId} />
      <span id={nameId} className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
        {name}
      </span>
      {note ? <span className="shrink-0 text-xs text-muted-foreground">{note}</span> : null}
    </label>
  );
}

function AccountFullContent({
  limit,
  choices,
  upgrade,
  onSwitch,
  onCancel,
}: {
  readonly limit: number | null;
  readonly choices: ReadonlyArray<AccountFullChoice>;
  readonly upgrade?: ReactNode;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const [picked, setPicked] = useState<EnvironmentId | null>(null);
  const chosen = resolveAccountFullChoice(choices, picked);
  // A full account has as many computers on as it allows; either number stands in for the other.
  const count = choices.length > 0 ? choices.length : (limit ?? 1);
  const allowed = limit ?? count;

  return (
    <AlertDialogPopup>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {gt`Remote control is already on for ${plural(
            { count },
            { one: part`${{ count }} computer`, other: part`${{ count }} computers` },
          )}`}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {gt`Your account can have ${plural(
            { allowed },
            { one: part`${{ allowed }} computer`, other: part`${{ allowed }} computers` },
          )} with remote control on. Switch to this computer, and the one you choose is turned off. It stays signed in.`}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {/* A long list scrolls here, so the two buttons below stay in view. */}
      <div className="mx-6 mb-6 max-h-[min(19rem,40dvh)] overflow-y-auto overscroll-contain">
        {choices.length > 0 ? (
          <RadioGroup
            aria-label={gt`Computer to turn off`}
            value={chosen ?? ""}
            onValueChange={(next) => {
              const choice = choices.find(({ environmentId }) => environmentId === next);
              if (choice) setPicked(choice.environmentId);
            }}
          >
            {choices.map((choice) => (
              <ComputerChoiceRow
                key={choice.environmentId}
                environmentId={choice.environmentId}
                name={choice.name}
                note={choice.offline ? gt`Offline` : undefined}
                active={choice.environmentId === chosen}
              />
            ))}
          </RadioGroup>
        ) : (
          <p className="text-sm text-muted-foreground">
            <T>No computer to turn off was found. Try again in a moment.</T>
          </p>
        )}
      </div>
      <AlertDialogFooter>
        <Button variant="ghost" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
        {upgrade}
        <Button disabled={chosen === null} onClick={() => chosen !== null && onSwitch(chosen)}>
          <T>Switch to this computer</T>
        </Button>
      </AlertDialogFooter>
    </AlertDialogPopup>
  );
}

/** The dialog itself, for a caller that already knows the limit and the computers to choose from. */
export function ConnectAccountFullDialogView({
  open,
  limit,
  choices,
  upgrade,
  onSwitch,
  onCancel,
}: {
  readonly open: boolean;
  /** How many computers the account can have on, or null when unknown. */
  readonly limit: number | null;
  readonly choices: ReadonlyArray<AccountFullChoice>;
  /** The other way out of a full account, between "Cancel" and the switch. */
  readonly upgrade?: ReactNode;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
  readonly onCancel: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      {/* Mounted per opening, so each opening starts without an earlier choice. */}
      {open ? (
        <AccountFullContent
          limit={limit}
          choices={choices}
          upgrade={upgrade}
          onSwitch={onSwitch}
          onCancel={onCancel}
        />
      ) : null}
    </AlertDialog>
  );
}

/** Never called: an upgrade keeps every computer on. */
const noTurnOff = async () => ({ ok: false });

/**
 * "Upgrade to Pro" with the price of this one order. Only for a Basic account that the relay
 * offers the upgrade to; nothing while the relay does not bill. It is mounted with the open
 * dialog, so the plan is read when the user meets the limit. It goes through the account's
 * one purchase flow: no second purchase starts beside one that runs or a payment that waits.
 */
function AccountFullUpgrade({
  environmentId,
  inAccount,
  onOpened,
}: {
  /** The computer the user wants to turn on: the purchase is started on it. */
  readonly environmentId: EnvironmentId;
  /** The relay lists that computer for the account. Only then the purchase names it. */
  readonly inAccount: boolean;
  /** The checkout is open in the browser; the limit is asked about again after the payment. */
  readonly onOpened: () => void;
}) {
  const gt = useGT();
  const { plan } = useConnectPlan();
  const text = useConnectPlanText();
  const checkout = useConnectCheckout({
    thisEnvironmentId: environmentId,
    thisComputerInAccount: inAccount,
    turnOffThisComputer: noTurnOff,
    turnOffOtherComputer: noTurnOff,
  });
  const offer =
    plan !== null && plan.status === "paid" && paidPlanOf(plan) === "basic"
      ? findPlanOffer(plan, "upgrade-pro")
      : null;
  if (offer === null) return null;
  return (
    <Button
      variant="outline"
      disabled={!checkout.canBuy}
      onClick={() => {
        void checkout.buy("upgrade-pro").then((opened) => {
          if (opened) onOpened();
        });
      }}
    >
      {checkout.opening === "upgrade-pro" ? <Spinner /> : null}
      {gt`Upgrade to Pro · ${{ price: text.price(offer) }}`}
    </Button>
  );
}

/** Rendered once beside each control that turns this computer's remote control on. */
export function ConnectAccountFullDialog({
  offer,
  onSwitch,
  onCancel,
}: {
  readonly offer: RemoteControlSwitchOffer | null;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
  readonly onCancel: () => void;
}) {
  const listed = useManagedRelayEnvironments().data;
  const discovered = useAtomValue(relayEnvironmentDiscovery.stateValueAtom).environments;
  const choices =
    offer === null
      ? []
      : accountFullChoices({
          listed: listed ?? [],
          availability: (environmentId) => discovered.get(environmentId)?.availability,
          thisEnvironmentId: offer.environmentId,
        });
  return (
    <ConnectAccountFullDialogView
      open={offer !== null}
      limit={offer?.limit ?? null}
      choices={choices}
      upgrade={
        offer !== null ? (
          <AccountFullUpgrade
            environmentId={offer.environmentId}
            inAccount={(listed ?? []).some(
              (environment) => environment.environmentId === offer.environmentId,
            )}
            onOpened={onCancel}
          />
        ) : undefined
      }
      onSwitch={onSwitch}
      onCancel={onCancel}
    />
  );
}
