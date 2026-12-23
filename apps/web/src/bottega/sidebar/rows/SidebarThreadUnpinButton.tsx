/**
 * [INPUT]: Click handler for unpinning a sidebar thread row.
 * [OUTPUT]: SidebarThreadUnpinButton, the hover-revealed unpin icon button placed left of Snooze.
 * [POS]: Replaces the persistent pin icon on sidebar thread rows so project icons stay aligned.
 * [PROTOCOL]: Update this header when making changes.
 */
import { PinOffIcon } from "~/bottega/icons";
import { T, useGT } from "gt-react";
import type { MouseEvent as ReactMouseEvent } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export function SidebarThreadUnpinButton(props: { onClick: (event: ReactMouseEvent) => void }) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt`Unpin thread`}
            onClick={props.onClick}
            onDoubleClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          />
        }
      >
        <PinOffIcon aria-hidden />
      </TooltipTrigger>
      <TooltipPopup>
        <T>Unpin thread</T>
      </TooltipPopup>
    </Tooltip>
  );
}
