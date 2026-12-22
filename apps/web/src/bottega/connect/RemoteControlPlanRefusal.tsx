/**
 * [INPUT]: Whether the last turn-on of a computer was refused because the account's plan has ended, the shared plan (useConnectPlan.ts), and a way to close the surface it is shown in.
 * [OUTPUT]: RemoteControlPlanRefusal: the same sentence the Remote control row says after such a turn-on, for a turn-on control outside the Connect page, with "View plans" that leads to the Connect page's account card.
 * [POS]: Bottega Connect plans: what "Use Bottega in another app" says when its turn-on meets an ended plan. The plan dialogs live on the Connect page, so the button goes there.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Link } from "@tanstack/react-router";
import { T } from "gt-react";

import { Button } from "~/components/ui/button";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectPlanReading } from "./useConnectPlan";

export function RemoteControlPlanRefusal({
  refused,
  onViewPlans,
}: {
  readonly refused: boolean;
  /** Closes the surface around the control before the Connect page opens. */
  readonly onViewPlans: () => void;
}) {
  const { plan, purchase } = useConnectPlanReading();
  const text = useConnectPlanText();
  if (!refused) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">
        <T>Remote control is still paused. Buy a plan to turn it on again.</T>
      </p>
      {/* The plans can be opened while the relay bills and no payment waits. */}
      {plan !== null && purchase === null ? (
        <Button
          size="xs"
          variant="outline"
          render={<Link to="/settings/access" hash="connect-account" />}
          onClick={onViewPlans}
        >
          {text.action("view-plans")}
        </Button>
      ) : null}
    </div>
  );
}
