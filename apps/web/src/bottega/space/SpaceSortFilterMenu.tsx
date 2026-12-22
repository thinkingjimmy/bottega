/**
 * [INPUT]: Current Space sort/filter state, collected project options, and update/clear callbacks.
 * [OUTPUT]: A compact, opaque Sort & filter menu with cascading Project, Type, and Opened submenus, plus shared opened-window options.
 * [POS]: Toolbar control for the Space (/apps/space) creation workspace, matching the sidebar context menu language.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { T, useGT, useMessages } from "gt-react";
import {
  ClockIcon,
  FolderIcon,
  LayoutGridIcon,
  ListFilterIcon,
  PinIcon,
  RotateCcwIcon,
} from "lucide-react";
import { Fragment, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSearchInput,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import type {
  SpaceFilterState,
  SpaceOpenedWindow,
  SpaceProjectOption,
  SpaceSortId,
  SpaceTypeFilter,
} from "./spaceFeed.logic";
import { SPACE_CREATION_GROUPS, SPACE_TYPE_META, SpaceTypeIcon } from "./spaceTypes";

const PROJECT_SEARCH_THRESHOLD = 5;

export function useSpaceOpenedWindowOptions(): ReadonlyArray<{
  readonly id: SpaceOpenedWindow;
  readonly label: string;
}> {
  const gt = useGT();
  return [
    { id: "all", label: gt`Any time` },
    { id: "today", label: gt`Today` },
    { id: "7d", label: gt`Last 7 days` },
    { id: "30d", label: gt`Last 30 days` },
  ];
}

/** A searchable submenu needs its own filter scope so keyboard navigation enters the search input. */
function ProjectFilterSubmenu(props: {
  readonly searchable: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: ReactNode;
}) {
  const submenu = <MenuSub onOpenChange={props.onOpenChange}>{props.children}</MenuSub>;
  return props.searchable ? (
    <MenuPrimitive.FilterProvider filter={null}>{submenu}</MenuPrimitive.FilterProvider>
  ) : (
    submenu
  );
}

export interface SpaceSortFilterMenuProps {
  readonly filters: SpaceFilterState;
  readonly activeFilterCount: number;
  readonly projectOptions: ReadonlyArray<SpaceProjectOption>;
  readonly hideProjectFilter?: boolean;
  readonly onFiltersChange: Dispatch<SetStateAction<SpaceFilterState>>;
  readonly onClearFilters: () => void;
}

export function SpaceSortFilterMenu({
  filters,
  activeFilterCount,
  projectOptions,
  hideProjectFilter = false,
  onFiltersChange,
  onClearFilters,
}: SpaceSortFilterMenuProps) {
  const gt = useGT();
  const translate = useMessages();
  const [open, setOpen] = useState(false);
  const [projectQuery, setProjectQuery] = useState("");
  const [projectSearchMode, setProjectSearchMode] = useState<boolean | null>(null);

  const sortOptions: ReadonlyArray<{ readonly id: SpaceSortId; readonly label: string }> = [
    { id: "opened", label: gt`Recently opened` },
    { id: "updated", label: gt`Recently modified` },
    { id: "created", label: gt`Date created` },
    { id: "name", label: gt`Name` },
  ];

  const openedWindowOptions = useSpaceOpenedWindowOptions();

  const personalLabel = gt`Personal drafts`;
  const unavailableProjectLabel = gt({ context: "filter option" })`Unavailable`;
  const selectedProject = projectOptions.find((option) => option.key === filters.projectKey);
  const missingSelectedProjectLabel =
    filters.projectKey !== "all" && !selectedProject
      ? filters.projectKey === "personal"
        ? personalLabel
        : unavailableProjectLabel
      : null;
  const projectSummary =
    filters.projectKey === "all"
      ? gt`All`
      : selectedProject
        ? selectedProject.key === "personal"
          ? personalLabel
          : (selectedProject.name ?? selectedProject.label)
        : (missingSelectedProjectLabel ?? unavailableProjectLabel);

  const typeSummary =
    filters.type === "all" ? gt`All` : translate(SPACE_TYPE_META[filters.type].label);

  const openedSummary =
    openedWindowOptions.find((option) => option.id === filters.openedWindow)?.label ?? gt`Any time`;

  const showProjectSearch =
    projectSearchMode ??
    (projectOptions.length > PROJECT_SEARCH_THRESHOLD || projectQuery.length > 0);
  const normalizedQuery = showProjectSearch ? projectQuery.trim().toLowerCase() : "";
  const visibleProjectOptions = normalizedQuery
    ? projectOptions.filter((option) => {
        const text = option.key === "personal" ? personalLabel : option.label;
        return text.toLowerCase().includes(normalizedQuery);
      })
    : projectOptions;

  const projectChoices = (
    <>
      <MenuRadioGroup
        value={filters.projectKey}
        onValueChange={(next) => onFiltersChange((prev) => ({ ...prev, projectKey: String(next) }))}
      >
        {!normalizedQuery ? (
          <MenuRadioItem value="all" closeOnClick>
            <span className="flex min-w-0 items-center justify-between gap-2">
              <span className="truncate">
                <T>All projects</T>
              </span>
              <MenuRadioItemIndicator />
            </span>
          </MenuRadioItem>
        ) : null}
        {missingSelectedProjectLabel && !normalizedQuery ? (
          <MenuRadioItem value={filters.projectKey} closeOnClick>
            <span className="flex min-w-0 items-center justify-between gap-2">
              <span
                className={cn(
                  "truncate",
                  filters.projectKey !== "personal" && "text-muted-foreground",
                )}
              >
                {missingSelectedProjectLabel}
              </span>
              <MenuRadioItemIndicator />
            </span>
          </MenuRadioItem>
        ) : null}
        {visibleProjectOptions.map((option) => {
          const isPersonal = option.key === "personal";
          const primaryText = isPersonal ? personalLabel : (option.name ?? option.label);
          return (
            <MenuRadioItem key={option.key} value={option.key} closeOnClick>
              <span className="flex min-w-0 items-center justify-between gap-2 py-0.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate leading-tight">{primaryText}</span>
                  {option.environmentLabel ? (
                    <span className="truncate text-2xs leading-tight text-muted-foreground">
                      {option.environmentLabel}
                    </span>
                  ) : null}
                </span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          );
        })}
      </MenuRadioGroup>
      {normalizedQuery && visibleProjectOptions.length === 0 ? (
        <MenuItem disabled>{gt`No projects found`}</MenuItem>
      ) : null}
    </>
  );

  return (
    <Menu
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setProjectQuery("");
          setProjectSearchMode(null);
        }
      }}
    >
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={gt`Sort and filter`}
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
          <T>Sort & filter</T>
        </span>
        {activeFilterCount > 0 ? (
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-3xs font-semibold tabular-nums text-background">
            {activeFilterCount}
          </span>
        ) : null}
      </MenuTrigger>

      <MenuPopup surface="solid" side="bottom" align="end" sideOffset={6} className="w-62">
        <MenuGroup>
          <MenuGroupLabel>
            <T>Sort by</T>
          </MenuGroupLabel>
          <MenuRadioGroup
            value={filters.sort}
            onValueChange={(next) =>
              onFiltersChange((prev) => ({ ...prev, sort: next as SpaceSortId }))
            }
          >
            {sortOptions.map((option) => (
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
            <T>Filter</T>
          </MenuGroupLabel>

          {/* Project cascading submenu (hidden inside a specific Project or Subfolder) */}
          {!hideProjectFilter ? (
            <ProjectFilterSubmenu
              searchable={showProjectSearch}
              onOpenChange={(subOpen) => {
                if (subOpen) {
                  setProjectSearchMode(showProjectSearch);
                } else {
                  setProjectQuery("");
                  setProjectSearchMode(null);
                }
              }}
            >
              <MenuSubTrigger>
                <FolderIcon aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  <T>Project</T>
                </span>
                <span
                  className={cn(
                    "max-w-24 shrink-0 truncate text-xs",
                    filters.projectKey !== "all"
                      ? "font-medium text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {projectSummary}
                </span>
              </MenuSubTrigger>
              <MenuSubPopup surface="solid" sideOffset={4} className="w-60">
                {showProjectSearch ? (
                  <>
                    <MenuSearchInput
                      autoFocus
                      render={<MenuPrimitive.Input />}
                      value={projectQuery}
                      onChange={(event) => setProjectQuery(event.currentTarget.value)}
                      placeholder={gt`Search projects`}
                      aria-label={gt`Search projects`}
                    />
                    <MenuPrimitive.List>{projectChoices}</MenuPrimitive.List>
                  </>
                ) : (
                  projectChoices
                )}
              </MenuSubPopup>
            </ProjectFilterSubmenu>
          ) : null}

          {/* Type cascading submenu */}
          <MenuSub>
            <MenuSubTrigger>
              <LayoutGridIcon aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                <T>Type</T>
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
                  onFiltersChange((prev) => ({ ...prev, type: next as SpaceTypeFilter }))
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
                {SPACE_CREATION_GROUPS.map((group) => (
                  <Fragment key={group[0]}>
                    <MenuSeparator />
                    {group.map((id) => (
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
                  </Fragment>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>

          {/* Opened window cascading submenu */}
          <MenuSub>
            <MenuSubTrigger>
              <ClockIcon aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                <T>Opened</T>
              </span>
              <span
                className={cn(
                  "max-w-24 shrink-0 truncate text-xs",
                  filters.openedWindow !== "all"
                    ? "font-medium text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {openedSummary}
              </span>
            </MenuSubTrigger>
            <MenuSubPopup surface="solid" sideOffset={4} className="w-44">
              <MenuRadioGroup
                value={filters.openedWindow}
                onValueChange={(next) =>
                  onFiltersChange((prev) => ({
                    ...prev,
                    openedWindow: next as SpaceOpenedWindow,
                  }))
                }
              >
                {openedWindowOptions.map((option) => (
                  <MenuRadioItem key={option.id} value={option.id} closeOnClick>
                    <span className="flex min-w-0 items-center justify-between gap-2">
                      <span className="truncate">{option.label}</span>
                      <MenuRadioItemIndicator />
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>

          {/* Pinned only toggle */}
          <MenuCheckboxItem
            variant="switch"
            checked={filters.pinnedOnly}
            onCheckedChange={(checked) =>
              onFiltersChange((prev) => ({ ...prev, pinnedOnly: checked }))
            }
          >
            <span className="flex min-w-0 items-center gap-2">
              <PinIcon
                aria-hidden
                className="-mx-0.5 size-4 shrink-0 text-muted-foreground opacity-80"
              />
              <span className="min-w-0 flex-1 truncate">
                <T>Pinned only</T>
              </span>
            </span>
          </MenuCheckboxItem>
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
