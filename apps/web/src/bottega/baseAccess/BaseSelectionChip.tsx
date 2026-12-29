/**
 * [INPUT]: A Base draft reference and the editor's optional removal action.
 * [OUTPUT]: The local label without sending source details to the conversation.
 * [POS]: Composer and sent-message context rendering for Base selections.
 * [PROTOCOL]: Update this header when making changes.
 */
import { baseSelectionLabel, inspectBaseDraft } from "@t3tools/client-runtime/bottega/base-access";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useState, useEffect } from "react";
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle } from "~/components/ui/popover";
import { ScopeText } from "./ScopeText";
import { Button } from "~/components/ui/button";

function BaseDraftDetails({ contextId }: { contextId: string }) {
  const gt = useGT();
  const [scope, setScope] = useState<Awaited<ReturnType<typeof inspectBaseDraft>> | "offline">();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resolve this draft only while its details are open.
  useEffect(() => {
    let active = true;
    void inspectBaseDraft(contextId).then(
      (value) => {
        if (active) setScope(value);
      },
      () => {
        if (active) setScope("offline");
      },
    );
    return () => {
      active = false;
    };
  }, [contextId]);
  return (
    <>
      <PopoverTitle>{baseSelectionLabel(contextId)}</PopoverTitle>
      {scope && scope !== "offline" ? (
        <ScopeText {...scope} />
      ) : (
        <p>
          {scope === null
            ? gt`Remove the Base selection and select it again before sending.`
            : scope === "offline"
              ? gt`Could not verify access. Try again when connected.`
              : gt`Opening Base…`}
        </p>
      )}
    </>
  );
}
export function BaseSelectionChip({
  contextId,
  onRemove,
}: {
  contextId: string;
  onRemove?: () => void;
}) {
  const gt = useGT();
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium">
      {onRemove ? (
        <Popover>
          <PopoverTrigger className="min-w-0">
            <span className="block truncate hover:underline">{baseSelectionLabel(contextId)}</span>
          </PopoverTrigger>
          <PopoverPopup side="top" className="max-h-72 w-80 overflow-auto">
            <div className="space-y-2 text-xs">
              <BaseDraftDetails contextId={contextId} key={contextId} />
            </div>
          </PopoverPopup>
        </Popover>
      ) : (
        <span className="truncate">{baseSelectionLabel(contextId)}</span>
      )}
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={gt`Remove`}
          onClick={onRemove}
        >
          <XIcon />
        </Button>
      ) : null}
    </span>
  );
}
