/**
 * [INPUT]: A thread menu's trailing action and the palette's selection handler.
 * [OUTPUT]: Sibling time and letter controls with keyboard focus tracking the highlighted row.
 * [POS]: Shared by snooze choices in the command palette and its search results.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { menuIcon } from "~/bottega/icons/menu";
import type { CommandPaletteActionItem } from "~/components/CommandPalette.logic";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export function paletteRowAction<T extends string>(
  item: ContextMenuItem<T>,
  run: (id: T) => Promise<void>,
) {
  const action = item.trailingAction;
  if (!action || item.disabled) return {};
  const Icon = menuIcon(action.icon, action.id);
  return {
    trailingAction: {
      kind: "action" as const,
      value: `thread-action:${action.id}`,
      title: action.label,
      tooltip: action.tooltip,
      icon: Icon ? <Icon aria-hidden className="size-4" /> : null,
      searchTerms: [action.tooltip],
      run: () => run(action.id),
    },
  };
}

export function PaletteRowAction({
  children,
  action,
  active,
  onExecute,
}: {
  readonly children: ReactNode;
  readonly action: NonNullable<CommandPaletteActionItem["trailingAction"]>;
  readonly active: boolean;
  readonly onExecute: (item: CommandPaletteActionItem) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Move DOM focus with the combobox highlight after the row tab stops update.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (active || !button?.matches(":focus")) return;
    const dialog = button.closest('[role="dialog"]');
    const next = dialog?.querySelector<HTMLButtonElement>(
      '[data-palette-row-action][tabindex="0"]',
    );
    (next ?? dialog?.querySelector<HTMLInputElement>('[role="combobox"]'))?.focus({
      preventScroll: true,
    });
  }, [active]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-0.5 rounded-lg hover:bg-accent/50">
      {children}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              ref={buttonRef}
              data-palette-row-action=""
              variant="ghost-muted"
              size="icon-sm"
              aria-label={action.title}
              tabIndex={active ? 0 : -1}
              onKeyDown={(event) => {
                // The list otherwise turns Enter into a click on the time.
                if (event.key === "Enter") event.stopPropagation();
              }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onExecute(action)}
            />
          }
        >
          {action.icon}
        </TooltipTrigger>
        <TooltipPopup>{action.tooltip}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
