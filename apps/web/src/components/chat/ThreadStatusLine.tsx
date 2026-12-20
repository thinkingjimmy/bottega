/**
 * [INPUT]: Thread lifecycle status, localized labels, and shared buttons.
 * [OUTPUT]: Inline lifecycle status and the collapsed settled composer.
 * [POS]: Displays snooze and settlement actions inside chat.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isIndefiniteSnooze, snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react";
import { ArrowRightIcon, CheckCircle2Icon } from "lucide-react";
import type { ReactNode } from "react";

// bottega: Inline snooze labels use Bottega's snooze icon and the same minute clock as the sidebar.
import { SnoozeStatusIcon } from "~/bottega/notices/SnoozeStatusIcon";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { Button, InlineButton } from "../ui/button";

export function ThreadStatusLine(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly actionLabel: string;
  readonly actionDisabled?: boolean;
  readonly onAction: () => void;
  readonly variant?: "inline" | "composer";
  // bottega: The composer variant renders this node in the button's place when it is given;
  // null is no action at all. The remote-control composer bar's popover action needs it.
  readonly action?: ReactNode;
  // Set for clock-dependent labels to trigger updates.
  readonly clockMinute?: string;
}) {
  if (props.variant === "composer") {
    return (
      <div
        data-settled-composer
        data-chat-composer-main-surface="true"
        // bottega: The settled state uses the same outline as the active composer.
        className="flex min-h-14 min-w-0 items-center justify-between gap-3 rounded-(--chat-composer-radius) border border-border/70 bg-muted px-3 py-2"
      >
        <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-full bg-background/80 text-muted-foreground [&_svg]:size-4"
          >
            {props.icon}
          </span>
          <span>{props.label}</span>
        </div>
        {/* bottega: A given action node replaces the button; the settled bar's keeps its shape. */}
        {"action" in props ? (
          props.action
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={props.actionDisabled}
            onClick={props.onAction}
            data-workspace-focus-default
          >
            {props.actionLabel}
            <ArrowRightIcon aria-hidden="true" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      data-chat-thread-status-line="true"
      className="mx-auto flex w-full min-w-0 max-w-(--chat-content-max-width) items-center gap-1.5 px-1 pb-2 text-muted-foreground text-xs [&_svg]:size-3.5 [&_svg]:shrink-0"
    >
      {props.icon}
      <span className="min-w-0 truncate">{props.label}</span>
      <span aria-hidden="true">·</span>
      <InlineButton disabled={props.actionDisabled} onClick={props.onAction}>
        {props.actionLabel}
      </InlineButton>
    </div>
  );
}

export function SnoozedThreadStatusLine(props: {
  readonly snoozedUntil: string | null;
  readonly isUnsnoozing: boolean;
  readonly actionDisabled: boolean;
  readonly onAction: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const nowMinute = useNowMinute();
  // Same rounding as the sidebar's snoozed shelf, so both read the same hour.
  const snoozeNow = `${nowMinute}:00.000Z`;
  const snoozeWake =
    props.snoozedUntil &&
    !isIndefiniteSnooze(props.snoozedUntil) &&
    Date.parse(props.snoozedUntil) > Date.parse(snoozeNow)
      ? snoozeWakeLabel(props.snoozedUntil, { now: snoozeNow }, messages)
      : null;
  return (
    <ThreadStatusLine
      icon={<SnoozeStatusIcon />}
      label={
        snoozeWake
          ? gt`Snoozed, ${{ remaining: snoozeWake }} left`
          : gt({ context: "thread status" })`Snoozed`
      }
      clockMinute={nowMinute}
      actionLabel={props.isUnsnoozing ? gt`Waking...` : gt`Wake now`}
      actionDisabled={props.actionDisabled}
      onAction={props.onAction}
    />
  );
}

export function SettledThreadStatusLine(props: {
  readonly variant?: "inline" | "composer";
  readonly settledAt: string | null;
  readonly isUnsettling: boolean;
  readonly actionDisabled: boolean;
  readonly onAction: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  return (
    <ThreadStatusLine
      {...(props.variant !== undefined ? { variant: props.variant } : {})}
      icon={<CheckCircle2Icon />}
      label={
        props.settledAt
          ? gt`Settled ${{ time: formatRelativeTimeLabel(props.settledAt, messages, nowMs) }}`
          : gt({ context: "thread status" })`Settled`
      }
      clockMinute={nowMinute}
      actionLabel={props.isUnsettling ? gt`Un-settling...` : gt`Un-settle`}
      actionDisabled={props.actionDisabled}
      onAction={props.onAction}
    />
  );
}
