/**
 * [INPUT]: The thread's environment and whether the chat is displayed.
 * [OUTPUT]: useRemoteControlComposerBar — the bar that stands in the composer's place while the thread's computer has its remote control off or paused, and while it connects again within the grace.
 * [POS]: Bottega Connect: the composer surface of connect-remote-off-thread. One marked call in ChatView; the decision itself is pure in remoteControlComposerBar.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowRightIcon, MonitorOffIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { ThreadStatusLine } from "~/components/chat/ThreadStatusLine";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";

import { useEnvironmentAvailabilityById, type EnvironmentPresentation } from "~/state/environments";

import { requestConnectPlanOpen } from "../connect/connectPlanOpenRequest";
import { showRemoteControlRecoveryRelisting } from "../connect/connectRelisting";
import { useConnectPlanReading } from "../connect/useConnectPlan";
import {
  CONNECTING_COMPOSER_BAR_GRACE_MS,
  nextComposerLiftClock,
  remoteControlRecoveryRelistingActive,
  resolveRemoteControlComposerBar,
  type ComposerLiftClock,
} from "./remoteControlComposerBar.logic";

function barShellProps(label: string) {
  return {
    variant: "composer" as const,
    icon: <MonitorOffIcon />,
    label,
    actionLabel: "",
    onAction: () => {},
  };
}

function RemoteControlComposerOffBar(props: { readonly computerLabel: string }) {
  const gt = useGT();
  return (
    <ThreadStatusLine
      {...barShellProps(gt`Remote control is off on ${{ computer: props.computerLabel }}`)}
      action={
        <Popover>
          <PopoverTrigger
            render={<Button type="button" variant="outline" data-workspace-focus-default />}
          >
            {gt`How to turn it on`}
            <ArrowRightIcon aria-hidden="true" />
          </PopoverTrigger>
          <PopoverPopup side="top" align="end" width="sm">
            {gt`Open Bottega on ${{ computer: props.computerLabel }}, go to Settings → Connect, and turn on remote control.`}
          </PopoverPopup>
        </Popover>
      }
    />
  );
}

/**
 * The paused bar is the only component that reads the account's plan: a chat whose computer
 * is not paused never subscribes, so the sign-in watch asks nothing for an ordinary account.
 */
function RemoteControlComposerPausedBar(props: {
  readonly computerLabel: string;
  readonly onOpenPlans: (action: "renew" | "view-plans") => void;
}) {
  const gt = useGT();
  const reading = useConnectPlanReading();
  const { store } = reading;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the plan of a paused computer into the external plan store while the bar names it.
  useEffect(() => {
    void store.refresh();
  }, [store]);
  const kind = reading.summary?.line?.kind;
  const action = (label: ReactNode, planAction: "renew" | "view-plans") => (
    <Button type="button" variant="outline" onClick={() => props.onOpenPlans(planAction)}>
      {label}
      <ArrowRightIcon aria-hidden="true" />
    </Button>
  );
  if (kind === "plan-ended") {
    return (
      <ThreadStatusLine
        {...barShellProps(
          gt`Your plan has ended. Remote control is paused on ${{ computer: props.computerLabel }}`,
        )}
        action={action(gt`Renew`, "renew")}
      />
    );
  }
  if (kind === "trial-ended") {
    return (
      <ThreadStatusLine
        {...barShellProps(
          gt`Your trial has ended. Remote control is paused on ${{ computer: props.computerLabel }}`,
        )}
        action={action(gt`View plans`, "view-plans")}
      />
    );
  }
  return (
    <ThreadStatusLine
      {...barShellProps(gt`Remote control is paused on ${{ computer: props.computerLabel }}`)}
      action={action(gt`View plans`, "view-plans")}
    />
  );
}

/**
 * The bar for the thread's computer while its remote control is off or paused, and while it
 * connects again within the grace. Null when the composer shows. The draft is kept because
 * the composer stays mounted behind the bar, hidden and inert: an upload, a compressing
 * image and an inline edit simply go on.
 */
export function useRemoteControlComposerBar(input: {
  readonly environment: EnvironmentPresentation | null;
  /** The app's notion of a visible chat; a bar that is not displayed does not relist. */
  readonly displayed: boolean;
}): ReactNode {
  const navigate = useNavigate();
  const availabilityById = useEnvironmentAvailabilityById();
  const environment = input.environment;
  const connected = environment?.connection.phase === "connected";
  const availability =
    environment === null ? undefined : availabilityById.get(environment.environmentId);
  const environmentId = environment?.environmentId ?? null;

  // The lift clock is decided during render — not in an effect — so no frame shows the
  // composer (and its error banner) between the lift and the connecting bar.
  const [clock, setClock] = useState<ComposerLiftClock>(() => ({
    environmentId,
    availability,
    offLiftedAt: null,
  }));
  // oxlint-disable-next-line react/purity -- The lift is decided during render on purpose: an effect would show the composer for one frame, so the clock reads the wall time here.
  const liftNow = Date.now();
  const adjusted = nextComposerLiftClock({
    clock,
    environmentId,
    availability,
    connected,
    now: liftNow,
  });
  if (adjusted !== clock) setClock(adjusted);
  const { offLiftedAt } = adjusted;

  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The timer ends the connecting bar at the grace even when nothing else re-renders.
  useEffect(() => {
    if (offLiftedAt === null) return;
    const left = offLiftedAt + CONNECTING_COMPOSER_BAR_GRACE_MS - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(timer);
  }, [offLiftedAt]);

  const bar = resolveRemoteControlComposerBar({ availability, connected, offLiftedAt, now });

  // bottega: The recovery watch relists the account while this displayed thread shows a
  // computer that can come back by itself: any bar — the connecting one included, because
  // its first health check can still read offline — or a retryable refusal of a computer
  // the account lists. A bar under Settings or a hidden chat does not ask.
  const relisting = remoteControlRecoveryRelistingActive({
    displayed: input.displayed,
    retryableHostRefusal:
      environment?.relayManaged === true && environment.connection.retryableHostRefusal === true,
    bar,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps the relisting registry's count of watched screens in step with this thread while mounted.
  useEffect(() => {
    if (!relisting) return;
    return showRemoteControlRecoveryRelisting();
  }, [relisting]);

  if (environment === null) return null;
  if (bar === null) return null;

  if (bar === "off") return <RemoteControlComposerOffBar computerLabel={environment.label} />;
  if (bar === "connecting") {
    return <ConnectingBar computerLabel={environment.label} />;
  }
  return (
    <RemoteControlComposerPausedBar
      computerLabel={environment.label}
      onOpenPlans={(action) => {
        requestConnectPlanOpen(action);
        void navigate({ to: "/settings/access" });
      }}
    />
  );
}

function ConnectingBar(props: { readonly computerLabel: string }) {
  const gt = useGT();
  return (
    <ThreadStatusLine
      {...barShellProps(gt`Connecting to ${{ computer: props.computerLabel }}…`)}
      action={null}
    />
  );
}
