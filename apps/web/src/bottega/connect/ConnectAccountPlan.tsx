/**
 * [INPUT]: The shared plan's summary (useConnectPlan.ts), its words, and the way to the plan dialogs.
 * [OUTPUT]: The two parts the plan adds to the account card: its second line (trial, paid, ended, a payment being confirmed or checked) and the button beside it. Both render what the card had before while the relay does not bill.
 * [POS]: Bottega Connect billing: the plan on the Connect page's account card.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isPaymentLine } from "@t3tools/client-runtime/bottega/connect-plan";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { useConnectPlanOpen } from "./ConnectPlanDialogs";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectPlanReading } from "./useConnectPlan";

/**
 * The card's second line. `fallback` is the line of an account without a plan to show. With
 * a null fallback the card shows a notice of its own in that place, and only what the buyer
 * has to know about a payment is added below it. A card that names another account than the
 * viewer's (`viewerAccount` false) shows nothing of the viewer's plan or payment.
 */
export function ConnectAccountPlanLine({
  fallback,
  viewerAccount = true,
}: {
  readonly fallback: string | null;
  readonly viewerAccount?: boolean;
}) {
  const reading = useConnectPlanReading();
  const summary = viewerAccount ? reading.summary : null;
  const text = useConnectPlanText();
  // A payment's line is a sentence the user has to read to its end.
  const payment = summary !== null && isPaymentLine(summary.line);
  if (fallback === null && !payment) return null;
  return (
    <p className={cn("mt-0.5 text-xs text-muted-foreground", !payment && "truncate")}>
      {summary !== null ? text.line(summary.line) : fallback}
    </p>
  );
}

/** "View plans", "Manage", "Renew", or "Orders" while a payment waits. */
export function ConnectAccountPlanButton() {
  const gt = useGT();
  const { summary, store } = useConnectPlanReading();
  const text = useConnectPlanText();
  const planOpen = useConnectPlanOpen();
  if (summary === null) return null;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={planOpen.opening !== null}
        onClick={() => planOpen.run(summary.action)}
      >
        {text.action(summary.action)}
      </Button>
      {summary.line.kind === "payment-review" ? (
        // The check can end without a change of the plan; the user then closes the line.
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt({ context: "button, closes a notice" })`Dismiss`}
          onClick={store.dismissReview}
        >
          <XIcon aria-hidden="true" />
        </Button>
      ) : null}
    </>
  );
}
