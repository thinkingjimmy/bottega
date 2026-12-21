/**
 * [INPUT]: Visible provider instances, the browsed tab, and the picker's provider actions.
 * [OUTPUT]: A compact provider toolbar with a menu for the remaining instances.
 * [POS]: The left side of the docked model picker's header.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Toolbar } from "@base-ui/react/toolbar";
import type { ProviderInstanceId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { EllipsisIcon, StarIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import {
  type ModelPickerSidebar,
  modelPickerProviderStatus,
} from "~/components/chat/ModelPickerSidebar";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";
import type { ProviderInstanceEntry } from "~/providerInstances";

type TabId = ProviderInstanceId | "favorites";

function ProviderTab({
  label,
  tooltip = label,
  overflow,
  id,
  selected,
  disabled,
  onSelect,
  children,
}: {
  label: string;
  tooltip?: string;
  overflow?: boolean;
  id: TabId;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  if (overflow) {
    return (
      <MenuItem disabled={disabled} onClick={onSelect} aria-label={tooltip}>
        {children}
        <span className="min-w-0 wrap-anywhere">{disabled ? tooltip : label}</span>
      </MenuItem>
    );
  }
  const button = (
    <Toolbar.Button
      type="button"
      disabled={disabled}
      focusableWhenDisabled={false}
      aria-label={tooltip}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex h-7 w-full cursor-pointer items-center justify-center rounded-full text-sm font-medium outline-none transition-colors hover:bg-background/65 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
        selected &&
          "gap-1.5 bg-popover px-2.5 shadow-xs hover:bg-popover dark:bg-white/15 forced-colors:outline",
      )}
    >
      {children}
      {selected ? <span className="min-w-0 truncate">{label}</span> : null}
    </Toolbar.Button>
  );
  return (
    <div
      data-model-picker-provider={id}
      className={cn(
        "min-w-5.5 transition-[width] duration-180 ease-glide motion-reduce:transition-none",
        selected ? "w-max max-w-28 shrink-0 max-[360px]:max-w-22" : "w-7.5",
      )}
    >
      <Tooltip>
        <TooltipTrigger render={disabled ? <span className="block">{button}</span> : button} />
        <TooltipPopup side="top">{tooltip}</TooltipPopup>
      </Tooltip>
    </div>
  );
}

export function ModelPickerProviderStrip(props: ComponentProps<typeof ModelPickerSidebar>) {
  const {
    instanceEntries: entries,
    selectedInstanceId: selected,
    onSelectInstance: onSelect,
    onFocusSearch,
  } = props;
  const resolve = useMessages();
  const gt = useGT();
  const narrow = useMediaQuery({ max: 360 });
  const compact = useMediaQuery({ max: 302 });
  const limit = compact ? 4 : narrow ? 5 : 6;
  const active = entries.findIndex((entry) => entry.instanceId === selected);
  // Keep the selected instance in the last slot when it came from the overflow menu.
  const visible = entries.slice(0, limit);
  if (active >= limit) visible[limit - 1] = entries[active]!;
  const overflow = entries.filter((entry) => !visible.includes(entry));
  const renderProvider = (entry: ProviderInstanceEntry, inMenu: boolean) => {
    const { isDisabled, tooltip } = modelPickerProviderStatus(entry, props, resolve);
    const badge = props.badgeTextByInstanceId.get(entry.instanceId);
    return (
      <ProviderTab
        key={entry.instanceId}
        id={entry.instanceId}
        label={entry.displayName}
        tooltip={tooltip}
        selected={selected === entry.instanceId}
        disabled={isDisabled}
        overflow={inMenu}
        onSelect={() => onSelect(entry.instanceId)}
      >
        <ProviderInstanceIcon
          driverKind={entry.driverKind}
          displayName={entry.displayName}
          accentColor={entry.accentColor}
          acpRegistryAgentId={entry.acpRegistryAgentId}
          acpRegistryIconUrl={entry.acpRegistryIconUrl}
          showBadge={Boolean(badge)}
          badgeText={badge}
          size="compact"
          className="size-3.5"
        />
      </ProviderTab>
    );
  };
  return (
    <Toolbar.Root
      data-model-picker-sidebar="true"
      aria-label={gt`Providers`}
      orientation="horizontal"
      className="flex h-8 min-w-0 items-center [interpolate-size:allow-keywords] rounded-full bg-foreground/[0.055] p-0.5 text-foreground/75 dark:bg-foreground/10"
      onKeyDown={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          onFocusSearch();
        }
      }}
    >
      <ProviderTab
        label={gt`Favorites`}
        id="favorites"
        selected={selected === "favorites"}
        onSelect={() => onSelect("favorites")}
      >
        <StarIcon
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 fill-current",
            selected === "favorites" && "text-warning",
          )}
        />
      </ProviderTab>
      {visible.length > 0 ? (
        <span aria-hidden="true" className="mx-1 h-3.5 w-px shrink-0 bg-foreground/15" />
      ) : null}
      {visible.map((entry) => renderProvider(entry, false))}
      {overflow.length ? (
        <Menu modal={false}>
          <MenuTrigger
            render={<Toolbar.Button />}
            aria-label={gt`More providers`}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none hover:bg-background/65 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-popover"
          >
            <EllipsisIcon aria-hidden="true" className="size-4" />
          </MenuTrigger>
          <MenuPopup
            data-model-picker-option-menu
            align="end"
            className="max-w-68 [&>div]:max-h-[min(18rem,var(--available-height))]"
          >
            {overflow.map((entry) => renderProvider(entry, true))}
          </MenuPopup>
        </Menu>
      ) : null}
    </Toolbar.Root>
  );
}
