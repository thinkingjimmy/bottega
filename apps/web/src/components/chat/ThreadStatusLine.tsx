/**
 * [INPUT]: Thread lifecycle status, localized labels, and shared buttons.
 * [OUTPUT]: Inline lifecycle status and the collapsed settled composer.
 * [POS]: Displays snooze and settlement actions inside chat.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ReactNode } from "react";
import { ArrowRightIcon } from "lucide-react";

import { Button, InlineButton } from "../ui/button";

export function ThreadStatusLine(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly actionLabel: string;
  readonly actionDisabled?: boolean;
  readonly onAction: () => void;
  readonly variant?: "inline" | "composer";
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
