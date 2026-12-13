/**
 * [INPUT]: A label, an icon, and the entries a right panel launcher row can open.
 * [OUTPUT]: PanelPicker, PanelPickerMenu, and the shared launcher popup.
 * [POS]: Shared dropdown layout for Apps, Browser profiles, and artifacts in the right panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ChevronDown, type LucideIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, type Ref, useRef } from "react";
import { Kbd } from "../../components/ui/kbd";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../../components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { cn } from "../../lib/utils";
import { textDirection } from "../../textDirection";

export type PanelPickerItem = {
  key: string;
  icon?: LucideIcon;
  name: string;
  onSelect: () => void;
};

type PanelPickerProps = {
  icon: LucideIcon;
  label: ReactNode;
  items: ReadonlyArray<PanelPickerItem>;
  /** Explains a disabled row. Without it, a picker with no entries renders nothing. */
  emptyHint?: ReactNode;
  shortcut?: string | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
};

const menuState = ({ open, onOpenChange }: Pick<PanelPickerProps, "open" | "onOpenChange">) => ({
  ...(open !== undefined ? { open } : {}),
  ...(onOpenChange ? { onOpenChange } : {}),
});

export function PanelPickerPopup({
  items,
  anchor,
  submenu = false,
  onSelect,
}: {
  items: ReadonlyArray<PanelPickerItem>;
  anchor?: ComponentProps<typeof MenuPopup>["anchor"];
  submenu?: boolean;
  onSelect?: () => void;
}) {
  const entries = items.map((item) => (
    <MenuItem
      key={item.key}
      onClick={() => {
        item.onSelect();
        onSelect?.();
      }}
    >
      {item.icon ? <item.icon /> : null}
      <span className="min-w-0 truncate" dir={textDirection(item.name)}>
        {item.name}
      </span>
    </MenuItem>
  ));

  return submenu ? (
    <MenuSubPopup className="max-w-56">{entries}</MenuSubPopup>
  ) : (
    <MenuPopup anchor={anchor} align="end" side="bottom" sideOffset={6} className="max-w-56">
      {entries}
    </MenuPopup>
  );
}

export function PanelPicker({
  icon: Icon,
  label,
  items,
  emptyHint,
  shortcut,
  triggerRef,
  highlighted = false,
  onMouseEnter,
  onMouseLeave,
  ...state
}: PanelPickerProps & {
  triggerRef?: Ref<HTMLButtonElement> | undefined;
  highlighted?: boolean | undefined;
  onMouseEnter?: (() => void) | undefined;
  onMouseLeave?: (() => void) | undefined;
}) {
  const chevronRef = useRef<HTMLSpanElement>(null);
  const title = (
    <>
      <span className="relative inline-flex shrink-0">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </>
  );
  if (items.length === 0) {
    if (emptyHint === undefined) return null;
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <div
              tabIndex={0}
              aria-disabled="true"
              // The same classes as the launcher's other unavailable rows.
              className="flex h-8 w-full cursor-default items-center gap-2.5 rounded-(--control-radius) px-2.5 text-left text-sm opacity-50"
            >
              {title}
              {shortcut ? <Kbd aria-hidden="true">{shortcut}</Kbd> : null}
            </div>
          }
        />
        <TooltipPopup side="top">{emptyHint}</TooltipPopup>
      </Tooltip>
    );
  }
  return (
    <div className="group relative" onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      <Menu {...menuState(state)}>
        <MenuTrigger
          ref={triggerRef}
          render={
            <button
              type="button"
              className={cn(
                "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-2.5 text-left text-sm transition-colors group-hover:bg-accent/60",
                (highlighted || state.open) && "bg-accent/60",
              )}
            />
          }
        >
          {title}
          <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-0.5">
            <span
              ref={chevronRef}
              className="inline-flex size-7 items-center justify-center text-muted-foreground sm:size-6"
            >
              <ChevronDown className="size-3.5" />
            </span>
            {/* The spacer keeps the chevron in line with the rows that show a shortcut. */}
            {shortcut ? <Kbd>{shortcut}</Kbd> : <span className="w-5" />}
          </span>
        </MenuTrigger>
        <PanelPickerPopup anchor={chevronRef} items={items} />
      </Menu>
    </div>
  );
}

export function PanelPickerMenu({
  icon: Icon,
  label,
  items,
  emptyHint,
  shortcut,
  triggerRef,
  onSelect,
  ...state
}: PanelPickerProps & {
  triggerRef?: Ref<HTMLDivElement> | undefined;
  /** Runs after an entry opens, so the caller can close the menu that holds this row. */
  onSelect: () => void;
}) {
  const title = (
    <>
      <Icon />
      {label}
      {shortcut ? <MenuShortcut>{shortcut}</MenuShortcut> : null}
    </>
  );
  if (items.length === 0) {
    if (emptyHint === undefined) return null;
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuItem
              className="data-disabled:pointer-events-auto"
              disabled
              aria-keyshortcuts={shortcut}
            >
              {title}
            </MenuItem>
          }
        />
        <TooltipPopup side="top">{emptyHint}</TooltipPopup>
      </Tooltip>
    );
  }
  return (
    <MenuSub {...menuState(state)}>
      <MenuSubTrigger
        ref={triggerRef}
        className={shortcut ? "[&>svg:last-child]:ms-0" : undefined}
        aria-keyshortcuts={shortcut}
      >
        {title}
      </MenuSubTrigger>
      <PanelPickerPopup submenu items={items} onSelect={onSelect} />
    </MenuSub>
  );
}
