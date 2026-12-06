/**
 * [INPUT]: A resource title, icon, accessible label, and panel action.
 * [OUTPUT]: PanelOpenButton displays a resource button in the conversation.
 * [POS]: Shared by Design and Base cards that open in the right panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ArrowUpRightIcon, type LucideIcon } from "lucide-react";
import { Button } from "~/components/ui/button";

export function PanelOpenButton({
  title,
  icon: Icon,
  label,
  disabled,
  onClick,
}: {
  title: string;
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 justify-items-start py-1">
      <Button
        type="button"
        variant="outline"
        className="min-w-0 max-w-full"
        disabled={disabled}
        aria-label={label}
        onClick={onClick}
      >
        <Icon aria-hidden />
        <span className="min-w-0 truncate">{title}</span>
        <ArrowUpRightIcon aria-hidden />
      </Button>
    </div>
  );
}
