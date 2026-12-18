/**
 * [INPUT]: Active top-status icon, Woke dismiss callback, Snooze visibility, and fallback Snooze menu node.
 * [OUTPUT]: canOpenSidebarSnoozeMenu and SidebarThreadSnoozeActionSlot, swapping Woke rows to a one-click neutral dismiss button so the blue alarm icon does not jump on hover.
 * [POS]: Owns Woke hover-action selection and the one-click dismiss control beside SidebarThreadRow.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AlarmClockOffIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

function showsDismissWokeButton(input: {
  readonly topStatusIcon: string | null | undefined;
  readonly onDismissWoke: (() => void) | null;
}): boolean {
  return input.topStatusIcon === "woke" && input.onDismissWoke !== null;
}

export function canOpenSidebarSnoozeMenu(input: {
  readonly showSnoozeButton: boolean;
  readonly topStatusIcon: string | null | undefined;
  readonly onDismissWoke: (() => void) | null;
}): boolean {
  return input.showSnoozeButton && !showsDismissWokeButton(input);
}

export function SidebarThreadSnoozeActionSlot(props: {
  readonly topStatusIcon: string | null | undefined;
  readonly onDismissWoke: (() => void) | null;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const onDismissWoke = props.onDismissWoke;
  if (!showsDismissWokeButton(props) || onDismissWoke === null) {
    return props.children;
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt`Dismiss Woke notification`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onDismissWoke();
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        }
      >
        <AlarmClockOffIcon aria-hidden />
      </TooltipTrigger>
      <TooltipPopup>
        <T>Dismiss Woke notification</T>
      </TooltipPopup>
    </Tooltip>
  );
}
