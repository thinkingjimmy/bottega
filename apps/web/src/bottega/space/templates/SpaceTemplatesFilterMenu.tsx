/**
 * [INPUT]: Current template marketplace filter state, active filter count, and update/clear callbacks.
 * [OUTPUT]: Space-native Filter popover menu matching `SpaceSortFilterMenu` for template status (All / Installed / Updates available) and built-in editor type.
 * [POS]: Right-side toolbar filter control on the Official Templates marketplace page (/apps/space/templates).
 * [PROTOCOL]: Update this header when making changes.
 */

import { OPEN_ARTIFACT_TYPE_IDS } from "@t3tools/contracts/bottega";
import { T, useGT, useMessages } from "gt-react";
import { LayoutGridIcon, ListFilterIcon, RotateCcwIcon } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import { SPACE_TYPE_META, SpaceTypeIcon } from "../spaceTypes";
import type {
  TemplateMarketplaceFilters,
  TemplateMarketplaceStatusFilter,
  TemplateMarketplaceTypeFilter,
} from "./templateForm.logic";

export function SpaceTemplatesFilterMenu({
  filters,
  activeFilterCount,
  onFiltersChange,
  onClearFilters,
}: {
  readonly filters: TemplateMarketplaceFilters;
  readonly activeFilterCount: number;
  readonly onFiltersChange: Dispatch<SetStateAction<TemplateMarketplaceFilters>>;
  readonly onClearFilters: () => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const [open, setOpen] = useState(false);

  const statusOptions: ReadonlyArray<{
    readonly id: TemplateMarketplaceStatusFilter;
    readonly label: string;
  }> = [
    { id: "all", label: gt`All` },
    { id: "installed", label: gt`Installed` },
    { id: "updates", label: gt`Updates available` },
  ];

  const typeSummary =
    filters.type === "all" ? gt`All` : translate(SPACE_TYPE_META[filters.type].label);

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={gt`Filter templates`}
            data-templates-filter-trigger=""
            className={cn(
              "inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
              activeFilterCount > 0 || open
                ? "border-foreground/20 bg-muted text-foreground"
                : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          />
        }
      >
        <ListFilterIcon aria-hidden className="size-3.5" />
        <span>
          <T>Filter</T>
        </span>
        {activeFilterCount > 0 ? (
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-3xs font-semibold tabular-nums text-background">
            {activeFilterCount}
          </span>
        ) : null}
      </MenuTrigger>

      <MenuPopup surface="solid" side="bottom" align="end" sideOffset={6} className="w-56">
        <MenuGroup>
          <MenuGroupLabel>
            <T>Status</T>
          </MenuGroupLabel>
          <MenuRadioGroup
            value={filters.status}
            onValueChange={(next) =>
              onFiltersChange((prev) => ({
                ...prev,
                status: next as TemplateMarketplaceStatusFilter,
              }))
            }
          >
            {statusOptions.map((option) => (
              <MenuRadioItem key={option.id} value={option.id} closeOnClick>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="-mx-0.5 inline-flex size-4 shrink-0 items-center justify-center">
                    <MenuRadioItemIndicator />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>

        <MenuSeparator />

        <MenuGroup>
          <MenuGroupLabel>
            <T>Editor</T>
          </MenuGroupLabel>
          <MenuSub>
            <MenuSubTrigger>
              <LayoutGridIcon aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                <T>Built-in editor</T>
              </span>
              <span
                className={cn(
                  "inline-flex max-w-24 shrink-0 items-center gap-1.5 truncate text-xs",
                  filters.type !== "all" ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {filters.type !== "all" ? (
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: SPACE_TYPE_META[filters.type].iconColor }}
                  />
                ) : null}
                <span className="truncate">{typeSummary}</span>
              </span>
            </MenuSubTrigger>
            <MenuSubPopup surface="solid" sideOffset={4} className="w-52">
              <MenuRadioGroup
                value={filters.type}
                onValueChange={(next) =>
                  onFiltersChange((prev) => ({
                    ...prev,
                    type: next as TemplateMarketplaceTypeFilter,
                  }))
                }
              >
                <MenuRadioItem value="all" closeOnClick>
                  <span className="flex min-w-0 items-center justify-between gap-2">
                    <span className="truncate">
                      <T>All</T>
                    </span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>
                <MenuSeparator />
                {OPEN_ARTIFACT_TYPE_IDS.map((id) => (
                  <MenuRadioItem key={id} value={id} closeOnClick>
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center rounded-sm",
                          SPACE_TYPE_META[id].washClass,
                        )}
                      >
                        <SpaceTypeIcon type={id} className="size-3.5" strokeWidth={1.7} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {translate(SPACE_TYPE_META[id].label)}
                      </span>
                      <MenuRadioItemIndicator />
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
        </MenuGroup>

        {activeFilterCount > 0 ? (
          <>
            <MenuSeparator />
            <MenuItem onClick={onClearFilters}>
              <RotateCcwIcon aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                <T>Clear filters</T>
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {activeFilterCount}
              </span>
            </MenuItem>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
