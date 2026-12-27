/**
 * [INPUT]: Available environments, their machine icons, and the project picker's selection.
 * [OUTPUT]: A side menu for selecting one or more environments.
 * [POS]: Shared footer of the sidebar and top tab project pickers.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { MinusIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { ChevronRightIcon, ServerIcon } from "~/bottega/icons";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import {
  Menu,
  MenuCheckboxItem,
  MenuSeparator,
  MenuPopup,
  MenuTrigger,
} from "~/components/ui/menu";

export function EnvironmentFilterMenu(props: {
  readonly label: string;
  readonly selectedCount: number;
  readonly environments: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
  }[];
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly machineByEnvironmentId: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly onChange: (excludedIds: ReadonlySet<EnvironmentId>) => void;
}) {
  const gt = useGT();
  const allSelected = props.selectedCount === props.environments.length;
  const partlySelected = !allSelected && props.selectedCount > 0;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchBeforeHover = useRef<HTMLInputElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hold the parent popup's DOM height while filtering changes its row count under the pointer.
  useLayoutEffect(() => {
    if (!open) return;
    const picker = triggerRef.current?.closest<HTMLElement>('[data-slot="combobox-popup"]');
    if (!picker) return;
    const active = picker.ownerDocument.activeElement;
    searchBeforeHover.current =
      active instanceof HTMLInputElement && picker.contains(active) ? active : null;
    const height = picker.style.height;
    picker.style.height = `${picker.offsetHeight}px`;
    return () => {
      picker.style.height = height;
    };
  }, [open]);

  // The parent is a searchable combobox, so this row needs its own menu root.
  return (
    <div className="mt-auto shrink-0 border-t border-border/70 p-1">
      <Menu
        modal={false}
        open={open}
        onOpenChange={(next, { reason }) => {
          if (!next && reason === "trigger-hover") {
            searchBeforeHover.current?.focus({ preventScroll: true });
          }
          setOpen(next);
        }}
      >
        <MenuTrigger
          ref={triggerRef}
          openOnHover
          onKeyDown={(event) => {
            if (event.key !== "ArrowRight") return;
            event.preventDefault();
            setOpen(true);
          }}
          render={
            <button
              type="button"
              className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-base outline-none hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-foreground/[0.09] sm:min-h-7 sm:text-sm"
            />
          }
        >
          <ServerIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span dir="auto" className="min-w-0 flex-1 truncate">
            {props.label}
          </span>
          <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </MenuTrigger>
        <MenuPopup
          aria-label={gt`Filter environments`}
          side="inline-end"
          align="end"
          alignOffset={-5}
          sideOffset={9}
          collisionAvoidance={{ align: "shift", fallbackAxisSide: "end" }}
          finalFocus={(type) => type === "keyboard" && triggerRef.current}
          className="w-60"
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft") return;
            event.preventDefault();
            setOpen(false);
            triggerRef.current?.focus();
          }}
        >
          <MenuCheckboxItem
            checked={allSelected}
            aria-checked={partlySelected ? "mixed" : allSelected}
            className="relative"
            onCheckedChange={(checked) =>
              props.onChange(
                checked
                  ? new Set()
                  : new Set([
                      ...props.excludedEnvironmentIds,
                      ...props.environments.map((environment) => environment.environmentId),
                    ]),
              )
            }
          >
            {partlySelected ? <MinusIcon aria-hidden className="absolute start-2 size-4" /> : null}
            {gt`All environments`}
          </MenuCheckboxItem>
          <MenuSeparator />
          {props.environments.map((environment) => (
            <MenuCheckboxItem
              key={environment.environmentId}
              checked={!props.excludedEnvironmentIds.has(environment.environmentId)}
              onCheckedChange={(checked) => {
                const next = new Set(props.excludedEnvironmentIds);
                if (checked) next.delete(environment.environmentId);
                else next.add(environment.environmentId);
                props.onChange(next);
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <EnvironmentMachineIcon
                  aria-hidden
                  kind={props.machineByEnvironmentId.get(environment.environmentId) ?? "server"}
                  className="size-3.5 text-muted-foreground"
                />
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {environment.label}
                </span>
                {environment.environmentId === props.primaryEnvironmentId ? (
                  <span className="shrink-0 text-xs text-muted-foreground">{gt`This machine`}</span>
                ) : null}
              </span>
            </MenuCheckboxItem>
          ))}
        </MenuPopup>
      </Menu>
    </div>
  );
}
