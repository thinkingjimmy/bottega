/**
 * [INPUT]: The previous checkout, restore availability, and the user's two branch choices.
 * [OUTPUT]: Restore and stay buttons with a shared, touch-accessible previous-branch tooltip.
 * [POS]: Actions in the composer's single-line branch mismatch notice.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT } from "gt-react";
import { InfoIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipCreateHandle,
  TooltipPopup,
  TooltipTrigger,
} from "~/components/ui/tooltip";

export function BranchMismatchActions({
  previousBranch,
  restoreDisabled,
  restoring,
  onRestore,
  onStay,
}: {
  readonly previousBranch: string;
  readonly restoreDisabled: boolean;
  readonly restoring: boolean;
  readonly onRestore: () => void;
  readonly onStay: () => void;
}) {
  const gt = useGT();
  const infoId = useId();
  const infoRef = useRef<HTMLButtonElement>(null);
  const [tooltip] = useState(TooltipCreateHandle);
  return (
    <span className="inline-flex shrink-0 items-center gap-1 pointer-coarse:min-h-9">
      <Tooltip handle={tooltip}>
        <span className="inline-flex items-center rounded-sm hover:bg-accent">
          <TooltipTrigger
            render={
              <Button size="xs" variant="ghost" disabled={restoreDisabled} onClick={onRestore} />
            }
          >
            {restoring ? <T>Restoring...</T> : <T>Switch back</T>}
          </TooltipTrigger>
          <TooltipTrigger
            id={infoId}
            ref={infoRef}
            closeOnClick={false}
            onClick={() => (tooltip.isOpen ? tooltip.close() : tooltip.open(infoId))}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Show previous branch`}
                className="w-5 justify-start sm:w-5 pointer-coarse:w-11"
              />
            }
          >
            <InfoIcon className="size-3.5" />
          </TooltipTrigger>
        </span>
        <TooltipPopup
          anchor={infoRef}
          side="bottom"
          align="end"
          className="pointer-events-auto max-w-[min(20rem,calc(100vw-2rem))]"
        >
          <span className="block text-muted-foreground">
            <T>Previous branch</T>
          </span>
          <code
            dir="auto"
            className="block max-h-[40dvh] overflow-y-auto font-mono leading-relaxed wrap-anywhere select-text"
          >
            {previousBranch}
          </code>
        </TooltipPopup>
      </Tooltip>
      <Button size="xs" variant="secondary" disabled={restoring} onClick={onStay}>
        <T>Stay on this branch</T>
      </Button>
    </span>
  );
}
