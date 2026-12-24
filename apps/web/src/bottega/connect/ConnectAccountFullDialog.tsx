/**
 * [INPUT]: An offer to switch remote control, the account's relay listing, the relay discovery's reading of each computer, and the account's plan while the relay bills.
 * [OUTPUT]: The "switch to this computer" dialog: one computer to replace compares the switch with the upgrade in two columns when the relay offers one, or asks once without it; several computers are a radio list with nothing chosen. The way to ask for more is a mailto link when no upgrade can be offered.
 * [POS]: Bottega Connect remote control: what turning the switch on shows when the account's computers are all taken.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { CONNECT_SUPPORT_EMAIL } from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, part, plural, useGT } from "gt-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import type { RemoteControlSwitchOffer } from "~/bottega/access/useRemoteControlTurnOn";
import { useManagedRelayEnvironments } from "~/cloud/managedRelayState";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { useNowMinute } from "~/hooks/useNowMinute";
import { relayEnvironmentDiscovery } from "~/state/relay";
import {
  type AccountFullChoice,
  accountFullChoices,
  resolveAccountFullChoice,
  upgradeOfferAt,
} from "./ConnectAccountFullDialog.logic";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectCheckout, useConnectPlanReading } from "./useConnectPlan";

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
/** The quiet way to ask for more; the tooltip carries the address for copying. */
function NeedMoreLink() {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <a
            href={`mailto:${CONNECT_SUPPORT_EMAIL}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-3 hover:decoration-foreground"
          >
            {gt`Need more?`}
          </a>
        }
      />
      <TooltipPopup>{CONNECT_SUPPORT_EMAIL}</TooltipPopup>
    </Tooltip>
  );
}

function AccountFullView({
  limit,
  choices,
  upgrade,
  showNeedMore,
  switchDisabled = false,
  onSwitch,
}: {
  readonly limit: number | null;
  readonly choices: ReadonlyArray<AccountFullChoice>;
  /** The upgrade's button where the layout offers it; null when the relay offers none. */
  readonly upgrade: ReactNode;
  /** Asking for more makes sense only while the relay bills and no upgrade can be offered. */
  readonly showNeedMore: boolean;
  /** The upgrade's checkout is opening: nothing is switched beside it. */
  readonly switchDisabled?: boolean;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const text = useConnectPlanText();
  const [picked, setPicked] = useState<EnvironmentId | null>(null);
  // The focus starts on the panel, not on a button that switches or buys.
  const panelRef = useRef<HTMLDivElement>(null);
  const count = choices.length > 0 ? choices.length : (limit ?? 1);
  const allowed = limit ?? count;
  const one = choices.length === 1 ? choices[0]! : null;
  const turnsOffSentence =
    one !== null && gt`${{ computer: one.name }} turns remote control off. It stays signed in.`;
  const needMore = showNeedMore ? (
    <div className="mt-3">
      <NeedMoreLink />
    </div>
  ) : null;

  return (
    <DialogPopup initialFocus={() => panelRef.current ?? true}>
      {one !== null && upgrade !== null ? (
        <>
          <DialogHeader>
            <DialogTitle>{gt`Basic can have 1 computer on`}</DialogTitle>
          </DialogHeader>
          <DialogPanel ref={panelRef} tabIndex={-1} scrollFade={false} noFocusOutline>
            <div className="grid gap-2.5 min-[420px]:grid-cols-2">
              <div className="flex flex-col rounded-xl border border-border p-3.5">
                <p className="text-sm font-medium text-foreground">
                  {gt`Use this computer instead`}
                </p>
                <p className="mt-0.5 mb-3.5 flex-1 text-xs leading-relaxed text-muted-foreground">
                  {turnsOffSentence}
                </p>
                <Button
                  className="w-full"
                  disabled={switchDisabled}
                  onClick={() => onSwitch(one.environmentId)}
                >
                  {gt`Switch to this computer`}
                </Button>
              </div>
              <div className="flex flex-col rounded-xl border border-border p-3.5">
                <p className="text-sm font-medium text-foreground">{gt`Keep both on`}</p>
                <p className="mt-0.5 mb-3.5 flex-1 text-xs leading-relaxed text-muted-foreground">
                  {gt`Upgrade to Pro for up to 3 computers. It starts when you pay. The valid-until date stays the same.`}
                </p>
                {upgrade}
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{text.terms}</p>
          </DialogPanel>
        </>
      ) : choices.length === 0 ? (
        <>
          <DialogHeader>
            <DialogTitle>
              {gt`Remote control is already on for ${plural(
                { count },
                { one: part`${{ count }} computer`, other: part`${{ count }} computers` },
              )}`}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel ref={panelRef} tabIndex={-1} scrollFade={false} noFocusOutline>
            <p className="text-sm text-muted-foreground">
              <T>No computer to turn off was found. Try again in a moment.</T>
            </p>
          </DialogPanel>
        </>
      ) : one !== null ? (
        <>
          <DialogHeader>
            <DialogTitle>{gt`Switch to this computer?`}</DialogTitle>
          </DialogHeader>
          <DialogPanel ref={panelRef} tabIndex={-1} scrollFade={false} noFocusOutline>
            <p className="text-xs leading-relaxed text-muted-foreground">{turnsOffSentence}</p>
            <Button
              className="mt-3.5 w-full"
              disabled={switchDisabled}
              onClick={() => onSwitch(one.environmentId)}
            >
              {gt`Switch to this computer`}
            </Button>
            {needMore}
          </DialogPanel>
        </>
      ) : (
        <>
          <DialogHeader>
            <DialogTitle>{gt`Choose one to turn off`}</DialogTitle>
            <p className="text-sm text-muted-foreground">
              {gt`Up to ${plural(
                { count: allowed },
                {
                  one: part`${{ count: allowed }} computer`,
                  other: part`${{ count: allowed }} computers`,
                },
              )} can be on. The one you turn off stays signed in.`}
            </p>
          </DialogHeader>
          <DialogPanel ref={panelRef} tabIndex={-1} scrollFade={false} noFocusOutline>
            {/* A long list scrolls here, so the buttons below stay in view. */}
            <div className="max-h-[min(19rem,40dvh)] overflow-y-auto overscroll-contain">
              <RadioGroup
                aria-label={gt`Computer to turn off`}
                value={picked ?? ""}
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
                    active={choice.environmentId === picked}
                  />
                ))}
              </RadioGroup>
            </div>
            <div className="mt-3.5 flex gap-2.5">
              {upgrade}
              <Button
                className="flex-1"
                disabled={switchDisabled || resolveAccountFullChoice(choices, picked) === null}
                onClick={() => {
                  const chosen = resolveAccountFullChoice(choices, picked);
                  if (chosen !== null) onSwitch(chosen);
                }}
              >
                {gt`Switch to this computer`}
              </Button>
            </div>
            {needMore}
          </DialogPanel>
        </>
      )}
    </DialogPopup>
  );
}

/** The dialog itself, for a caller that already knows the limit and the computers. */
export function ConnectAccountFullDialogView({
  open,
  limit,
  choices,
  upgrade,
  showNeedMore = false,
  switchDisabled = false,
  onSwitch,
  onCancel,
}: {
  readonly open: boolean;
  readonly limit: number | null;
  readonly choices: ReadonlyArray<AccountFullChoice>;
  readonly upgrade?: ReactNode;
  readonly showNeedMore?: boolean;
  readonly switchDisabled?: boolean;
  readonly onSwitch: (replacedEnvironmentId: EnvironmentId) => void;
  readonly onCancel: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      {/* Mounted per opening, so each opening starts without an earlier choice. */}
      {open ? (
        <AccountFullView
          limit={limit}
          choices={choices}
          upgrade={upgrade ?? null}
          showNeedMore={showNeedMore}
          switchDisabled={switchDisabled}
          onSwitch={onSwitch}
        />
      ) : null}
    </Dialog>
  );
}

/** Never called: an upgrade keeps every computer on. */
const noTurnOff = async () => ({});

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
  const gt = useGT();
  const { store, plan } = useConnectPlanReading();
  const text = useConnectPlanText();
  // The minute clock: the upgrade's guard is the time-aware one, so a cached paid plan that
  // is past its end offers nothing here.
  const now = Date.parse(`${useNowMinute()}Z`);
  const listed = useManagedRelayEnvironments().data;
  const discovered = useAtomValue(relayEnvironmentDiscovery.stateValueAtom).environments;
  // The dialog reads the plan when it opens without one: the comparison it shows is decided
  // by what the account has, and "Use Bottega in another app" can open it before any screen did.
  const open = offer !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the plan once for a dialog that opens without it.
  useEffect(() => {
    if (open && plan === null) void store.refresh();
  }, [open, plan, store]);
  const checkout = useConnectCheckout({
    thisEnvironmentId: offer?.environmentId ?? null,
    turnOffThisComputer: noTurnOff,
    turnOffOtherComputer: noTurnOff,
    // The user just tried to turn this computer on, so the upgrade is eligible by itself.
    upgradeTurnOnEligible: true,
  });
  const choices =
    offer === null
      ? []
      : accountFullChoices({
          listed: listed ?? [],
          availability: (environmentId) => discovered.get(environmentId)?.availability,
          thisEnvironmentId: offer.environmentId,
        });
  const upgrade = upgradeOfferAt(plan, now);
  return (
    <ConnectAccountFullDialogView
      open={open}
      limit={offer?.limit ?? null}
      choices={choices}
      upgrade={
        upgrade !== null ? (
          <Button
            variant="outline"
            disabled={!checkout.canBuy}
            onClick={() => {
              void checkout.buy("upgrade-pro").then((opened) => {
                if (opened) onCancel();
              });
            }}
          >
            {checkout.opening === "upgrade-pro" ? <Spinner /> : null}
            {gt`Upgrade · pay ${{ price: text.price(upgrade) }} more`}
          </Button>
        ) : null
      }
      // The switch is one alternative of two: while the upgrade's checkout opens, it is not
      // chosen beside it.
      switchDisabled={checkout.opening !== null}
      showNeedMore={
        plan !== null && (plan.status === "trial" || plan.status === "paid") && upgrade === null
      }
      onSwitch={onSwitch}
      onCancel={onCancel}
    />
  );
}
