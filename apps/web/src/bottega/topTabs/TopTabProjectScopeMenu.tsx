/**
 * [INPUT]: Project groups, active project scope keys, and project actions (add, pin, settings).
 * [OUTPUT]: TopTabProjectScopeMenu for the far-left fixed cluster of TopTabBar.
 * [POS]: Mirrors the vertical sidebar's Add project & Project scope combobox in horizontal form.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  groupIconFallbacks,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource, EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import { part, plural, T, useGT } from "gt-react";
import { CheckIcon, FolderIcon, FolderPlusIcon, ListFilterIcon, SettingsIcon } from "lucide-react";
import {
  useReducer,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { contextMenuPositionOf, contextMenuSourceOf } from "~/contextMenuSource";
import { SidebarEnvironmentFilter } from "~/components/sidebar/SidebarEnvironmentFilter";
import { ProjectRowActions } from "~/components/ProjectComboboxRow";
import { ProjectEnvironmentBadge } from "~/components/ProjectEnvironmentBadge";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { isProjectPinShortcut, ProjectPinButton } from "~/components/ProjectPinButton";
import {
  ADD_PROJECT_SCOPE_ITEM_VALUE,
  reduceSidebarProjectScopeMenuState,
} from "~/components/Sidebar.logic";
import { Button } from "~/components/ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
  useComboboxFilter,
} from "~/components/ui/combobox";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { TooltipScrollDismissArea } from "~/components/ui/tooltip";
import { useOrderWhileOpen } from "~/hooks/useOrderWhileOpen";
import { useProjectPin } from "~/hooks/useProjectGroupUpdate";
import { shortcutLabelForCommand } from "~/keybindings";
import { cn } from "~/lib/utils";
import {
  projectGroupsSpanEnvironments,
  type SidebarProjectSnapshot,
} from "~/sidebarProjectGrouping";
import { primaryServerKeybindingsAtom } from "~/state/server";

function filterProjectScopeItems<TItem extends { readonly value: string }>(input: {
  items: readonly TItem[];
  query: string;
  matches: (item: TItem, query: string) => boolean;
}): readonly TItem[] {
  const query = input.query.trim();
  if (query.length === 0) return input.items;
  return input.items.filter(
    (item) =>
      item.value !== "all" &&
      item.value !== ADD_PROJECT_SCOPE_ITEM_VALUE &&
      input.matches(item, query),
  );
}

function ScopeRowIcon(props: { isSelected: boolean; children: ReactNode }) {
  return (
    <span className="relative flex shrink-0">
      {props.children}
      {props.isSelected ? (
        <span className="pointer-events-none absolute -right-1 -bottom-1 grid size-3 place-items-center rounded-full bg-primary ring-2 ring-popover">
          <CheckIcon className="size-2 text-primary-foreground" strokeWidth={4} aria-hidden />
        </span>
      ) : null}
    </span>
  );
}

export function TopTabProjectScopeMenu({
  environments,
  excludedEnvironmentIds,
  onChangeEnvironmentFilter,
  hasProjects,
  projectGroups,
  scopedProjectGroups,
  projectScopeKeys,
  primaryEnvironmentId,
  environmentMachineById,
  onSetScopeKeys,
  onToggleScopeKey,
  onOpenProjectSettings,
  onProjectContextMenu,
}: {
  readonly environments: readonly { environmentId: EnvironmentId; label: string }[];
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly onChangeEnvironmentFilter: (next: ReadonlySet<EnvironmentId>) => void;
  readonly hasProjects: boolean;
  readonly projectGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly scopedProjectGroups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly projectScopeKeys: ReadonlyArray<string>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly onSetScopeKeys: (keys: readonly string[]) => void;
  readonly onToggleScopeKey: (key: string) => void;
  readonly onOpenProjectSettings: (group: SidebarProjectSnapshot) => void;
  readonly onProjectContextMenu?: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const selectedEnvironments = environments.filter(
    (environment) => !excludedEnvironmentIds.has(environment.environmentId),
  );
  const environmentFiltered = selectedEnvironments.length < environments.length;
  const showEnvironmentFilter = environments.length > 1 || environmentFiltered;
  const environmentLabel = !environmentFiltered
    ? gt`All environments`
    : selectedEnvironments.length === 0
      ? gt`No environments`
      : selectedEnvironments.length === 1
        ? selectedEnvironments[0]!.label
        : gt`${plural(
            { count: selectedEnvironments.length },
            {
              one: part`${{ count: selectedEnvironments.length }} environments`,
              other: part`${{ count: selectedEnvironments.length }} environments`,
            },
          )}`;
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { canPinProjectGroup, toggleProjectGroupPin } = useProjectPin();
  const [menuState, dispatchMenu] = useReducer(reduceSidebarProjectScopeMenuState, {
    open: false,
    query: "",
  });
  const filter = useComboboxFilter();
  const suppressNextChangeRef = useRef(false);
  const highlightedKeyRef = useRef<string | null>(null);

  const openAddProject = () => openCommandPalette({ open: "add-project" });

  const projectGroupByScopeKey = new Map(
    projectGroups.map((project) => [project.projectKey, project] as const),
  );
  const lookupItems = [
    { value: ADD_PROJECT_SCOPE_ITEM_VALUE, label: gt`Add project` },
    { value: "all", label: gt`All projects` },
    ...pickableProjectGroups(projectGroups).map((project) => ({
      value: project.projectKey,
      label: project.displayName,
    })),
  ];
  const scopeItems = useOrderWhileOpen(lookupItems, (item) => item.value, menuState.open);

  if (!hasProjects) {
    return (
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-label={gt`Add project`}
            data-top-tab-add-project=""
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={openAddProject}
          />
        }
        label={gt`Add project`}
        side="bottom"
      >
        <FolderPlusIcon className="size-3.5" />
      </SharedTooltipTrigger>
    );
  }
  const selectedItem =
    projectScopeKeys.length > 1
      ? null
      : (scopeItems.find((item) => item.value === (projectScopeKeys[0] ?? "all")) ??
        scopeItems.find((item) => item.value === "all")!);
  const filteredItems = filterProjectScopeItems({
    items: scopeItems,
    query: menuState.query,
    matches: (item, query) => filter.contains(item, query, (candidate) => candidate.label),
  });
  const showEnvironments = projectGroupsSpanEnvironments(projectGroups);

  const handleProjectSettings = (
    event: ReactMouseEvent<HTMLElement> | ReactKeyboardEvent<HTMLInputElement>,
    group: SidebarProjectSnapshot,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    suppressNextChangeRef.current = true;
    dispatchMenu({ type: "project-settings-opened" });
    onOpenProjectSettings(group);
  };

  const handleProjectMenu = (
    event: ReactMouseEvent<HTMLElement> | ReactKeyboardEvent<HTMLInputElement>,
    group: SidebarProjectSnapshot,
  ) => {
    if (!onProjectContextMenu) {
      handleProjectSettings(event, group);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    suppressNextChangeRef.current = true;
    dispatchMenu({ type: "project-settings-opened" });
    const bounds = event.currentTarget.getBoundingClientRect();
    const position =
      "clientX" in event ? contextMenuPositionOf(event) : { x: bounds.right, y: bounds.bottom };
    const source: ContextMenuSource = "clientX" in event ? contextMenuSourceOf(event) : "keyboard";
    onProjectContextMenu(group, position, source);
  };

  const projectLabel =
    scopedProjectGroups.length > 0
      ? gt`Projects: ${{ projects: scopedProjectGroups.map((p) => p.displayName).join(", ") }}`
      : gt`Projects & add folder`;
  const buttonLabel = environmentFiltered
    ? gt`${{ projects: projectLabel }} · ${{ environments: environmentLabel }}`
    : projectLabel;

  return (
    <Combobox
      items={scopeItems}
      filteredItems={filteredItems}
      autoHighlight
      itemToStringLabel={(item) => item.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
      open={menuState.open}
      onOpenChange={(open, eventDetails) => {
        if (eventDetails.isCanceled) return;
        if (open) suppressNextChangeRef.current = false;
        dispatchMenu({ type: "open-changed", open });
      }}
      onItemHighlighted={(item) => {
        highlightedKeyRef.current = item?.value ?? null;
      }}
      value={selectedItem}
      onValueChange={(item, eventDetails) => {
        if (suppressNextChangeRef.current) {
          suppressNextChangeRef.current = false;
          return;
        }
        if (!item) return;
        if (item.value === ADD_PROJECT_SCOPE_ITEM_VALUE) {
          dispatchMenu({ type: "open-changed", open: false });
          openAddProject();
        } else if (item.value === "all") {
          onSetScopeKeys([]);
        } else if (eventDetails.event instanceof MouseEvent && eventDetails.event.shiftKey) {
          eventDetails.cancel();
          onToggleScopeKey(item.value);
        } else {
          onSetScopeKeys([item.value]);
        }
      }}
    >
      <SharedTooltipTrigger
        render={
          <ComboboxTrigger
            render={
              <button
                type="button"
                aria-label={buttonLabel}
                data-top-tab-projects=""
                className={cn(
                  "relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors [-webkit-app-region:no-drag] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  scopedProjectGroups.length > 0
                    ? "border-border/80 bg-background text-foreground shadow-2xs"
                    : "border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                )}
              />
            }
          >
            {scopedProjectGroups.length > 1 ? (
              <span className="flex shrink-0">
                {scopedProjectGroups.slice(0, 2).map((project, index) => (
                  <span
                    key={project.projectKey}
                    className={
                      index === 0
                        ? "flex"
                        : "-ml-1 flex rounded-[25%] bg-muted ring-2 ring-muted dark:bg-sidebar dark:ring-sidebar"
                    }
                  >
                    <ProjectFavicon
                      project={project}
                      fallbackProjects={groupIconFallbacks(project.memberProjects, project)}
                      className="size-3.5"
                    />
                  </span>
                ))}
              </span>
            ) : scopedProjectGroups[0] ? (
              <span className="flex shrink-0">
                <ProjectFavicon
                  project={scopedProjectGroups[0]}
                  fallbackProjects={groupIconFallbacks(
                    scopedProjectGroups[0].memberProjects,
                    scopedProjectGroups[0],
                  )}
                  className="size-3.5"
                />
              </span>
            ) : (
              <ListFilterIcon className="size-3.5" />
            )}
            {environmentFiltered ? (
              <span
                aria-hidden
                className="absolute top-1 right-1 size-1.5 rounded-full bg-warning ring-2 ring-muted dark:ring-sidebar"
              />
            ) : null}
          </ComboboxTrigger>
        }
        label={buttonLabel}
        side="bottom"
      />
      <ComboboxPopup
        maxHeight={showEnvironmentFilter ? "available" : "default"}
        align="start"
        collisionAvoidance={{ side: "flip", align: "shift" }}
        className="w-[min(18rem,var(--available-width))] overflow-hidden"
        finalFocus={(closeType) => closeType === "keyboard"}
        render={<TooltipScrollDismissArea holdPositionOnExit />}
      >
        <ComboboxSearchInput
          aria-label={gt`Search projects`}
          placeholder={gt`Search projects...`}
          value={menuState.query}
          onKeyDown={(event) => {
            if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) {
              return;
            }
            const scopeKey = highlightedKeyRef.current;
            const project = scopeKey ? projectGroupByScopeKey.get(scopeKey) : null;
            if (
              project &&
              canPinProjectGroup(project) &&
              isProjectPinShortcut(event, keybindings)
            ) {
              event.preventDefault();
              event.stopPropagation();
              toggleProjectGroupPin(project);
              return;
            }
            if (event.ctrlKey || event.altKey || event.metaKey) return;
            if (event.shiftKey && event.key === "Enter") {
              if (!project) return;
              event.preventDefault();
              onToggleScopeKey(project.projectKey);
              return;
            }
            if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) {
              return;
            }
            if (project) handleProjectMenu(event, project);
          }}
          onChange={(event) => dispatchMenu({ type: "query-changed", query: event.target.value })}
        />
        <ComboboxEmpty>
          <T>No matching projects.</T>
        </ComboboxEmpty>
        <ComboboxList aria-multiselectable>
          {(item: (typeof scopeItems)[number]) => {
            if (item.value === ADD_PROJECT_SCOPE_ITEM_VALUE) {
              return (
                <ComboboxItem key={item.value} hideIndicator value={item}>
                  <FolderPlusIcon className="size-4 shrink-0" />
                  <span className="min-w-0 truncate text-sm">{item.label}</span>
                  <span className="ml-auto size-7 shrink-0 sm:size-6" />
                </ComboboxItem>
              );
            }
            const project = projectGroupByScopeKey.get(item.value) ?? null;
            const isSelected = project
              ? projectScopeKeys.includes(item.value)
              : projectScopeKeys.length === 0;
            return (
              <ComboboxItem
                key={item.value}
                hideIndicator
                value={item}
                aria-selected={isSelected}
                data-selected={undefined}
                onContextMenu={(event) => {
                  if (project) handleProjectMenu(event, project);
                }}
              >
                <ScopeRowIcon isSelected={isSelected}>
                  {project ? (
                    <ProjectFavicon
                      project={project}
                      fallbackProjects={groupIconFallbacks(project.memberProjects, project)}
                      className="size-4 shrink-0"
                    />
                  ) : (
                    <FolderIcon className="size-4 shrink-0" />
                  )}
                </ScopeRowIcon>
                <span className="min-w-0 truncate text-sm">{item.label}</span>
                {project && showEnvironments ? (
                  <ProjectEnvironmentBadge
                    group={project}
                    primaryEnvironmentId={primaryEnvironmentId}
                    machineByEnvironmentId={environmentMachineById}
                  />
                ) : null}
                {project ? (
                  <ProjectRowActions
                    pin={
                      canPinProjectGroup(project) ? (
                        <ProjectPinButton
                          name={project.displayName}
                          pinned={project.pinned}
                          shortcutLabel={shortcutLabelForCommand(keybindings, "thread.pin")}
                          onToggle={() => toggleProjectGroupPin(project)}
                        />
                      ) : null
                    }
                    settings={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        tabIndex={-1}
                        aria-hidden="true"
                        title={gt`Project settings for ${{ project: project.displayName }}`}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => handleProjectSettings(event, project)}
                      >
                        <SettingsIcon className="size-3.5" />
                      </Button>
                    }
                  />
                ) : (
                  <span className="ml-auto size-7 shrink-0 sm:size-6" />
                )}
              </ComboboxItem>
            );
          }}
        </ComboboxList>
        {showEnvironmentFilter ? (
          <SidebarEnvironmentFilter
            label={environmentLabel}
            selectedCount={selectedEnvironments.length}
            environments={environments}
            excludedEnvironmentIds={excludedEnvironmentIds}
            machineByEnvironmentId={environmentMachineById}
            primaryEnvironmentId={primaryEnvironmentId}
            onChange={onChangeEnvironmentFilter}
          />
        ) : null}
      </ComboboxPopup>
    </Combobox>
  );
}
