/**
 * [INPUT]: The active message edit's cancel action and disabled state.
 * [OUTPUT]: The inline composer's edit title and close button.
 * [POS]: Identifies the current message edit at the top of its composer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { PencilIcon, XIcon } from "lucide-react";
import { Button } from "~/components/ui/button";

export function MessageEditHeader({
  disabled,
  onCancel,
}: {
  readonly disabled: boolean;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const cancelLabel = gt("Cancel editing");
  return (
    <div
      className="flex min-h-9 items-center justify-between gap-2 rounded-t-2xl border-(--chat-composer-outline) border-b bg-muted px-3.5 text-muted-foreground group-has-[>[data-composer-notice-strips]]:rounded-t-none pointer-coarse:min-h-11"
      data-slot="message-edit-header"
    >
      <span className="flex min-w-0 items-center gap-2 text-xs font-semibold">
        <PencilIcon className="size-3.5 shrink-0" aria-hidden="true" />
        {gt("Edit message")}
      </span>
      <Button
        type="button"
        variant="ghost-muted"
        size="icon"
        aria-label={cancelLabel}
        title={cancelLabel}
        disabled={disabled}
        onClick={onCancel}
      >
        <XIcon className="size-4.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
