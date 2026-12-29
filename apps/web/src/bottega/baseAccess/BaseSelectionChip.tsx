/**
 * [INPUT]: A Base draft reference and the editor's optional removal action.
 * [OUTPUT]: The local label without sending source details to the conversation.
 * [POS]: Composer and sent-message context rendering for Base selections.
 * [PROTOCOL]: Update this header when making changes.
 */
import { baseSelectionLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { Button } from "~/components/ui/button";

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
      <span className="truncate">{baseSelectionLabel(contextId)}</span>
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
