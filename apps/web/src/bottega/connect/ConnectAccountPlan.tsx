/**
 * [INPUT]: The shared plan's summary (useConnectPlan.ts), its words, and the way to the plan dialogs.
 * [OUTPUT]: The two parts the plan adds to the account card: its second line (trial, paid, ended, a payment being confirmed) and the one button beside it. Both render what the card had before while the relay does not bill.
 * [POS]: Bottega Connect billing: the plan on the Connect page's account card.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { useConnectPlanOpen } from "./ConnectPlanDialogs";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectPlanReading } from "./useConnectPlan";

/** The card's second line. `fallback` is the line of an account without a plan to show. */
export function ConnectAccountPlanLine({ fallback }: { readonly fallback: string }) {
  const { summary } = useConnectPlanReading();
  const text = useConnectPlanText();
  // A payment's line is a sentence the user has to read to its end.
  const wraps =
    summary?.line.kind === "confirming-payment" || summary?.line.kind === "payment-unconfirmed";
  return (
    <p className={cn("mt-0.5 text-xs text-muted-foreground", !wraps && "truncate")}>
      {summary !== null ? text.line(summary.line) : fallback}
    </p>
  );
}

/** "View plans", "Manage", "Renew", or "Orders" while a payment is being confirmed. */
export function ConnectAccountPlanButton() {
  const { summary } = useConnectPlanReading();
  const text = useConnectPlanText();
  const planOpen = useConnectPlanOpen();
  if (summary === null) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={planOpen.opening !== null}
      onClick={() => planOpen.run(summary.action)}
    >
      {text.action(summary.action)}
    </Button>
  );
}
