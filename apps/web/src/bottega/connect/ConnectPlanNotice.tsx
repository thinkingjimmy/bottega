/**
 * [INPUT]: The shared plan's notice (useConnectPlan.ts), the way to the plan dialogs, and this client's record of closed notices.
 * [OUTPUT]: The notice at the top of the Connect page: "remote control is paused" for an ended plan (it stays), or "your trial ends in N days" (the user can close it, once for an account on this client). Nothing while the relay does not bill.
 * [POS]: Bottega Connect billing: what the Connect page says before and after a plan ends.
 * [PROTOCOL]: Update this header when making changes.
 */
import { part, plural, useGT } from "gt-react";
import { XIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import {
  CONNECT_PLAN_STORAGE_KEY,
  ConnectPlanStorageSchema,
  EMPTY_CONNECT_PLAN_STORAGE,
  withTrialNoticeClosed,
} from "./connectPlan.logic";
import { useConnectPlanOpen } from "./ConnectPlanDialogs";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectPlanReading } from "./useConnectPlan";

export function ConnectPlanNotice() {
  const gt = useGT();
  const text = useConnectPlanText();
  const { notice, accountId } = useConnectPlanReading();
  const planOpen = useConnectPlanOpen();
  const [storage, setStorage] = useLocalStorage(
    CONNECT_PLAN_STORAGE_KEY,
    EMPTY_CONNECT_PLAN_STORAGE,
    ConnectPlanStorageSchema,
  );
  if (notice === null || accountId === null) return null;
  const paused = notice.kind === "paused";
  if (!paused && storage.trialNoticeClosedAccounts.includes(accountId)) return null;

  const days = paused ? 0 : notice.daysLeft;
  const message = paused
    ? gt`Remote control is paused. It comes back by itself after you buy a plan.`
    : days === 0
      ? gt`Your trial ends today. After that, remote control is paused until you buy a plan.`
      : gt`${plural(
          { days },
          {
            one: part`Your trial ends in ${{ days }} day.`,
            other: part`Your trial ends in ${{ days }} days.`,
          },
        )} After that, remote control is paused until you buy a plan.`;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-3.5 py-3"
    >
      <p className="flex min-w-0 flex-1 items-start gap-2.5 text-sm text-foreground">
        <span
          aria-hidden="true"
          className={cn(
            "mt-1.5 size-2 shrink-0 rounded-full",
            paused ? "bg-warning ring-2 ring-warning/25" : "bg-muted-foreground/50",
          )}
        />
        <span className="min-w-0">{message}</span>
      </p>
      {paused && !notice.canBuy ? null : (
        <Button
          size="sm"
          variant={paused ? "default" : "outline"}
          onClick={() => planOpen.run("view-plans")}
        >
          {text.action("view-plans")}
        </Button>
      )}
      {paused ? null : (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt({ context: "button, closes a notice" })`Dismiss`}
          onClick={() => setStorage((current) => withTrialNoticeClosed(current, accountId))}
        >
          <XIcon aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
