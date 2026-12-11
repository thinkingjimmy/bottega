/**
 * [INPUT]: The active artifact's thread title, busy state, and popover visibility.
 * [OUTPUT]: A single anchored two-option popover above the canvas bottom Ask Agent toolbar for settled or archived conversations.
 * [POS]: Resolves Ask agent and comment-to-agent triggers inside the Space workbench without duplicating the canvas Ask Agent button.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { MessageSquarePlusIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";

export function SpaceAskAgentControl({
  threadTitle,
  busy,
  popoverOpen,
  onPopoverOpenChange,
  onAdoptNew,
  onReopenOriginal,
}: {
  readonly threadTitle: string | null;
  readonly busy: boolean;
  readonly popoverOpen: boolean;
  readonly onPopoverOpenChange: (open: boolean) => void;
  readonly onAdoptNew: () => void;
  readonly onReopenOriginal: () => void;
}) {
  const gt = useGT();

  if (!popoverOpen) {
    return null;
  }

  return (
    <Popover
      open={popoverOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onPopoverOpenChange(false);
        }
      }}
    >
      <PopoverTrigger
        nativeButton={false}
        render={
          <span
            data-space-ask-anchor=""
            aria-hidden="true"
            className="pointer-events-none block size-1"
          />
        }
      />
      <PopoverPopup
        align="center"
        side="top"
        sideOffset={8}
        padding="compact"
        collisionAvoidance={{ side: "none", align: "shift" }}
        data-space-ask-popover=""
      >
        <div className="flex w-64 flex-col gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            className="w-full justify-start text-left"
            onClick={onAdoptNew}
          >
            <MessageSquarePlusIcon
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="truncate">
              <T>New conversation to continue</T>
            </span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            className="w-full justify-start text-left"
            onClick={onReopenOriginal}
          >
            <RotateCcwIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {threadTitle ? (
                gt`Reopen "${{ title: threadTitle }}"`
              ) : (
                <T>Reopen original conversation</T>
              )}
            </span>
          </Button>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
