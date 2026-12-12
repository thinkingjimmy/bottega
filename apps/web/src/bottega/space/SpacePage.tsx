/**
 * [INPUT]: Aggregated Space catalog, signed artwork previews, creation/rename dialogs, filter logic, and Base/Open Artifact commands.
 * [OUTPUT]: The Space (/apps/space) workspace with creation tiles, unified sort/filter popover, and aggregated gallery/list feed.
 * [POS]: Main creation workspace replacing Base as the primary workspace surface in Bottega.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { BOTTEGA_BASE_APP_ID, type OpenArtifactTypeId } from "@t3tools/contracts";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import { useNavigate } from "@tanstack/react-router";
import { T, part, plural, useGT, useLocale, useMessages } from "gt-react";
import {
  EllipsisIcon,
  LayoutGridIcon,
  ListFilterIcon,
  ListIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useContext, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useScratchProject } from "~/hooks/useScratchProject";
import { observeIntersection } from "~/lib/observeIntersection";
import { cn } from "~/lib/utils";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import * as Schema from "effect/Schema";
import {
  createOpenArtifact,
  deleteOpenArtifact,
  pinApp,
  renameTable,
  restoreOpenArtifact,
  restoreTable,
  runAppCommand,
  trashTable,
  updateOpenArtifact,
} from "../apps/appRpc";
import { visibleComposerSkills } from "../skills/composerSkills";
import { CreateBaseDialog } from "./CreateBaseDialog";
import { RenameItemDialog } from "./RenameItemDialog";
import {
  collectSpaceProjectOptions,
  countActiveSpaceFilters,
  DEFAULT_SPACE_FILTERS,
  filterAndSortSpaceItems,
  type SpaceFilterState,
  type SpaceItem,
  type SpaceOpenedWindow,
  type SpaceSortId,
  type SpaceTypeFilter,
} from "./spaceFeed.logic";
import {
  SPACE_CREATION_ORDER,
  SPACE_TYPE_META,
  SpaceTileDoodle,
  SpaceTypeIcon,
} from "./spaceTypes";
import { recordBaseTableOpened, useSpaceCatalog } from "./useSpaceCatalog";

const SpaceLayoutSchema = Schema.Literals(["grid", "list"]);

const FILTER_CHIP_BASE =
  "inline-flex h-7 items-center rounded-md border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset";
const FILTER_CHIP_ACTIVE =
  "border-space-accent bg-space-surface font-semibold text-space-foreground";
const FILTER_CHIP_INACTIVE =
  "border-border bg-muted/40 font-normal text-muted-foreground hover:bg-muted/80 hover:text-foreground";

function formatRelativeTime(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return null;
  const diffSeconds = Math.round((timestamp - Date.now()) / 1_000);
  const absSeconds = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (absSeconds < 60) return rtf.format(0, "second");
  if (absSeconds < 3_600) return rtf.format(Math.round(diffSeconds / 60), "minute");
  if (absSeconds < 86_400) return rtf.format(Math.round(diffSeconds / 3_600), "hour");
  if (absSeconds < 2_592_000) return rtf.format(Math.round(diffSeconds / 86_400), "day");
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(
    new Date(timestamp),
  );
}

function SpaceCardThumbnail({ item, typeLabel }: { item: SpaceItem; typeLabel: string }) {
  const httpBaseUrl = useEnvironmentHttpBaseUrl(item.environmentId);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === "undefined");
  const [loaded, setLoaded] = useState(false);
  const meta = SPACE_TYPE_META[item.kind === "base" ? "base" : item.type];
  const url =
    item.kind === "artifact" && item.thumbnailUrl && httpBaseUrl
      ? resolveAssetUrl(httpBaseUrl, item.thumbnailUrl)
      : null;
  const ready = url !== null && loaded;
  const showWholeFrame =
    item.kind === "artifact" &&
    (item.type === "design" || item.type === "slides" || item.type === "motion");

  return (
    <div
      aria-hidden="true"
      ref={
        !url || inView
          ? undefined
          : (node) => {
              if (!node) return;
              return observeIntersection(node, (entry) => {
                if (entry.isIntersecting) setInView(true);
              });
            }
      }
      className={cn(
        "relative aspect-[2/1] w-full overflow-hidden px-5 pt-3.5",
        meta.previewBgClass,
      )}
    >
      {inView && url ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
          className={cn(
            "absolute inset-0 size-full",
            showWholeFrame ? "object-contain" : "object-cover object-top",
            !ready && "invisible",
          )}
        />
      ) : null}
      {!ready ? (
        <div className="flex size-full flex-col gap-1.5 rounded-t-lg border border-b-0 border-border/80 bg-background px-3 py-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-2xs font-semibold text-foreground">
              {item.kind === "base" && item.description ? item.description : item.title}
            </span>
            <span
              className={cn(
                "shrink-0 rounded px-1.5 py-0.5 text-3xs font-semibold leading-tight",
                meta.washClass,
              )}
            >
              {typeLabel}
            </span>
          </div>
          <div className="flex gap-1.5">
            <span
              className="h-1.5 flex-[1.4] rounded-xs"
              style={{ backgroundColor: meta.barStrong }}
            />
            <span className="h-1.5 flex-[0.9] rounded-xs bg-border" />
          </div>
          <div className="flex gap-1.5">
            <span className="h-1.5 flex-1 rounded-xs bg-border" />
            <span
              className="h-1.5 flex-[0.6] rounded-xs"
              style={{ backgroundColor: meta.barSoft }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SpaceItemMenu({
  item,
  onTogglePin,
  onRename,
  onDelete,
}: {
  item: SpaceItem;
  onTogglePin: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={gt`More options for ${{ name: item.title }}`}
            onClick={(event) => event.stopPropagation()}
          />
        }
      >
        <EllipsisIcon className="size-4" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem
          onClick={(event) => {
            event.stopPropagation();
            onTogglePin();
          }}
        >
          {item.pinned ? <PinOffIcon /> : <PinIcon />}
          {item.pinned ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
        </MenuItem>
        <MenuItem
          onClick={(event) => {
            event.stopPropagation();
            onRename();
          }}
        >
          <PencilIcon />
          <T>Rename</T>
        </MenuItem>
        <MenuItem
          variant="destructive"
          onClick={(event) => {
            event.stopPropagation();
            onDelete();
          }}
        >
          <Trash2Icon />
          <T>Delete</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function SpacePage() {
  const gt = useGT();
  const translate = useMessages();
  const locale = useLocale();
  const registry = useContext(RegistryContext);
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const { items, multiEnvironment, pending, failed, connected } = useSpaceCatalog();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const { openScratchProject, scratchEnvironmentId } = useScratchProject();
  const scratchEnvId = scratchEnvironmentId(null);

  const [filters, setFilters] = useState<SpaceFilterState>(DEFAULT_SPACE_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [layout, setLayout] = useLocalStorage("bottega.space.layout", "grid", SpaceLayoutSchema);
  const [createBaseOpen, setCreateBaseOpen] = useState(false);
  const [creatingType, setCreatingType] = useState<OpenArtifactTypeId | null>(null);
  const [renamingItem, setRenamingItem] = useState<SpaceItem | null>(null);
  const [nowMs] = useState(() => Date.now());

  const projectOptions = collectSpaceProjectOptions(items, multiEnvironment);
  const visibleItems = filterAndSortSpaceItems(items, filters, nowMs);
  const activeFilterCount = countActiveSpaceFilters(filters);

  const sortOptions: ReadonlyArray<{ readonly id: SpaceSortId; readonly label: string }> = [
    { id: "opened", label: gt`Recently opened` },
    { id: "updated", label: gt`Recently modified` },
    { id: "created", label: gt`Date created` },
    { id: "name", label: gt`Name` },
  ];

  const openedWindowOptions: ReadonlyArray<{
    readonly id: SpaceOpenedWindow;
    readonly label: string;
  }> = [
    { id: "all", label: gt`Any time` },
    { id: "today", label: gt`Today` },
    { id: "7d", label: gt`Last 7 days` },
    { id: "30d", label: gt`Last 30 days` },
  ];

  const typeOptions: ReadonlyArray<{ readonly id: SpaceTypeFilter; readonly label: string }> = [
    { id: "all", label: gt`All` },
    ...SPACE_CREATION_ORDER.map((id) => ({ id, label: translate(SPACE_TYPE_META[id].label) })),
  ];

  const activeSummaryParts: string[] = [];
  if (filters.projectKey !== "all") {
    const projectLabel =
      filters.projectKey === "personal"
        ? gt`Personal drafts`
        : (projectOptions.find((option) => option.key === filters.projectKey)?.label ?? "");
    if (projectLabel) activeSummaryParts.push(projectLabel);
  }
  if (filters.type !== "all") {
    activeSummaryParts.push(translate(SPACE_TYPE_META[filters.type].label));
  }
  if (filters.openedWindow !== "all") {
    const label = openedWindowOptions.find((option) => option.id === filters.openedWindow)?.label;
    if (label) activeSummaryParts.push(label);
  }
  if (filters.pinnedOnly) {
    activeSummaryParts.push(gt`Pinned`);
  }

  function clearFilters() {
    setFilters((prev) => ({
      ...DEFAULT_SPACE_FILTERS,
      query: prev.query,
      sort: prev.sort,
    }));
  }

  async function handleCreateBlankArtifact(type: OpenArtifactTypeId) {
    if (creatingType !== null) return;
    const selectedProject = projectOptions.find((option) => option.key === filters.projectKey);
    const environmentId =
      selectedProject?.environmentId ?? primaryEnvironmentId ?? scratchEnvId ?? null;
    if (!environmentId) {
      toastManager.add({
        type: "error",
        title: gt`Connect to a host to create an artifact.`,
      });
      return;
    }
    setCreatingType(type);
    try {
      const created = await runAppCommand(registry, createOpenArtifact, {
        environmentId,
        input: {
          type,
          ...(selectedProject?.projectId ? { projectId: selectedProject.projectId } : {}),
        },
      });
      setCreatingType(null);
      await navigate({
        to: "/apps/space/artifact/$artifactId",
        params: { artifactId: created.id },
        search: {
          ...(environmentId === primaryEnvironmentId ? {} : { environmentId }),
          from: "space",
        },
      });
    } catch (cause) {
      setCreatingType(null);
      toastManager.add({
        type: "error",
        title: gt`Could not create the artifact.`,
        description: cause instanceof Error ? cause.message : undefined,
      });
    }
  }

  async function handleStartFromChat(type: OpenArtifactTypeId) {
    const skill = visibleComposerSkills.find((entry) => entry.artifactType === type);
    if (!skill) return;
    const selectedProject = projectOptions.find((option) => option.key === filters.projectKey);
    let project =
      selectedProject?.environmentId && selectedProject.projectId
        ? scopeProjectRef(selectedProject.environmentId, selectedProject.projectId)
        : defaultProjectRef;
    if (!project && scratchEnvId) {
      const scratch = await openScratchProject(scratchEnvId);
      if (scratch) project = scopeProjectRef(scratch.environmentId, scratch.id);
    }
    if (!project) {
      toastManager.add({ type: "error", title: gt`Select or connect a project first.` });
      return;
    }
    const reference = formatComposerContextReference({
      kind: "bottega-skill",
      contextId: skill.contextId,
      label: translate(skill.label),
    });
    await handleNewThread(project, { prompt: `${reference} ` });
  }

  function handleOpenItem(item: SpaceItem) {
    if (item.kind === "base") {
      recordBaseTableOpened(item.environmentId, item.projectId, item.tableName);
      void navigate({
        to: "/apps/$projectId/$appId",
        params: { projectId: item.projectId, appId: BOTTEGA_BASE_APP_ID },
        search: {
          ...(item.environmentId === primaryEnvironmentId
            ? {}
            : { environmentId: item.environmentId }),
          route: item.route,
          from: "space",
        },
      });
      return;
    }
    void navigate({
      to: "/apps/space/artifact/$artifactId",
      params: { artifactId: item.artifactId },
      search: {
        ...(item.environmentId === primaryEnvironmentId
          ? {}
          : { environmentId: item.environmentId }),
        from: "space",
      },
    });
  }

  async function handleTogglePin(item: SpaceItem) {
    try {
      if (item.kind === "base") {
        await runAppCommand(registry, pinApp, {
          environmentId: item.environmentId,
          input: {
            projectId: item.projectId,
            appId: BOTTEGA_BASE_APP_ID,
            pinned: !item.pinned,
            route: item.route,
          },
        });
      } else {
        await runAppCommand(registry, updateOpenArtifact, {
          environmentId: item.environmentId,
          input: { id: item.artifactId, pinned: !item.pinned },
        });
      }
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update the sidebar.` });
    }
  }

  async function handleRenameConfirm(item: SpaceItem, nextTitle: string) {
    if (item.kind === "base") {
      await runAppCommand(registry, renameTable, {
        environmentId: item.environmentId,
        input: {
          projectId: item.projectId,
          from: item.tableName,
          to: nextTitle,
        },
      });
    } else {
      await runAppCommand(registry, updateOpenArtifact, {
        environmentId: item.environmentId,
        input: { id: item.artifactId, title: nextTitle },
      });
    }
  }

  async function handleDelete(item: SpaceItem) {
    try {
      if (item.kind === "base") {
        const trashed = await runAppCommand(registry, trashTable, {
          environmentId: item.environmentId,
          input: {
            projectId: item.projectId,
            name: item.tableName,
          },
        });
        toastManager.add({
          type: "info",
          title: gt`Moved "${{ name: item.title }}" to trash`,
          actionProps: {
            children: gt`Undo`,
            onClick: () => {
              void runAppCommand(registry, restoreTable, {
                environmentId: item.environmentId,
                input: {
                  projectId: item.projectId,
                  trashId: trashed.trashId,
                },
              }).catch(() => {
                toastManager.add({
                  type: "error",
                  title: gt`Could not restore "${{ name: item.title }}".`,
                });
              });
            },
          },
        });
      } else {
        await runAppCommand(registry, deleteOpenArtifact, {
          environmentId: item.environmentId,
          input: { id: item.artifactId },
        });
        toastManager.add({
          type: "info",
          title: gt`Moved "${{ name: item.title }}" to trash`,
          actionProps: {
            children: gt`Undo`,
            onClick: () => {
              void runAppCommand(registry, restoreOpenArtifact, {
                environmentId: item.environmentId,
                input: { id: item.artifactId },
              }).catch(() => {
                toastManager.add({
                  type: "error",
                  title: gt`Could not restore "${{ name: item.title }}".`,
                });
              });
            },
          },
        });
      }
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not delete "${{ name: item.title }}".`,
      });
    }
  }

  function itemMetaText(item: SpaceItem): string {
    const projectLabel = item.projectName ?? gt`Personal drafts`;
    const envPart = multiEnvironment && item.environmentLabel ? ` (${item.environmentLabel})` : "";
    const timeLabel = formatRelativeTime(item.openedAt ?? item.updatedAt ?? item.createdAt, locale);
    return timeLabel ? `${projectLabel}${envPart} · ${timeLabel}` : `${projectLabel}${envPart}`;
  }

  return (
    <SidebarInset>
      <WorkspacePageHeader electron={isElectron} className="border-b-0">
        <h1 className="text-base font-semibold tracking-tight">
          <T>Space</T>
        </h1>
      </WorkspacePageHeader>

      <main className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto px-5 pt-2 pb-10 sm:px-9">
        <div className="mx-auto flex max-w-6xl flex-col gap-7">
          {/* Creation Tiles */}
          <section aria-labelledby="space-create-heading" className="flex flex-col gap-3">
            <h2 id="space-create-heading" className="text-xs font-normal text-muted-foreground">
              <T>New</T>
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-2.5 gap-y-3.5">
              {SPACE_CREATION_ORDER.map((typeId) => {
                const meta = SPACE_TYPE_META[typeId];
                const label = translate(meta.label);
                const isBase = typeId === "base";
                const isCreating = !isBase && creatingType === typeId;
                return (
                  <div key={typeId} className="group/tile relative flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={creatingType !== null}
                      onClick={() => {
                        if (isBase) {
                          setCreateBaseOpen(true);
                        } else {
                          void handleCreateBlankArtifact(typeId);
                        }
                      }}
                      className="flex w-full flex-col gap-2 text-left outline-none disabled:cursor-wait"
                    >
                      <span
                        className={cn(
                          "relative flex aspect-[10/7] w-full items-center justify-center overflow-hidden rounded-xl transition-transform duration-200 ease-out group-hover/tile:scale-[1.03] group-focus-within/tile:ring-2 group-focus-within/tile:ring-ring group-focus-within/tile:ring-inset",
                          meta.washClass,
                        )}
                      >
                        <SpaceTileDoodle type={typeId} />
                        {isCreating ? (
                          <Spinner className="relative size-6" />
                        ) : (
                          <SpaceTypeIcon
                            type={typeId}
                            className="relative size-10.5"
                            strokeWidth={1.6}
                          />
                        )}
                      </span>
                      <span className="truncate pl-0.5 text-sm leading-5 text-foreground">
                        {label}
                      </span>
                    </button>
                    {!isBase ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleStartFromChat(typeId);
                        }}
                        aria-label={gt`Start from chat`}
                        className="pointer-events-none absolute inset-x-1.5 bottom-7.5 flex h-6 items-center justify-center gap-1 rounded-full border border-border/80 bg-background/92 px-2 text-2xs font-medium text-foreground opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-hover/tile:pointer-events-auto group-hover/tile:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                      >
                        <MessageSquarePlusIcon aria-hidden className="size-3 shrink-0" />
                        <span className="truncate">
                          <T>From chat</T>
                        </span>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>

          {/* All Creations Row & Unified Sort/Filter Controls */}
          <section aria-labelledby="space-all-heading" className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 id="space-all-heading" className="text-xs font-medium text-muted-foreground">
                  <T>All creations</T>
                </h2>
                <span className="text-xs text-muted-foreground/80">
                  {gt`${plural(
                    { count: visibleItems.length },
                    {
                      one: part`${{ count: visibleItems.length }} item`,
                      other: part`${{ count: visibleItems.length }} items`,
                    },
                  )}`}
                </span>
                {activeFilterCount > 0 ? (
                  <>
                    <span className="inline-flex max-w-64 items-center truncate rounded-full border border-space-accent bg-space-surface px-2 py-0.5 text-2xs font-medium text-space-foreground">
                      {activeSummaryParts.join(" · ")}
                    </span>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="inline-flex h-5.5 items-center rounded-md px-1.5 text-2xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <T>Clear</T>
                    </button>
                  </>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <div className="relative flex items-center">
                  <SearchIcon
                    aria-hidden
                    className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                  />
                  <input
                    type="search"
                    value={filters.query}
                    onChange={(event) =>
                      setFilters((prev) => ({ ...prev, query: event.target.value }))
                    }
                    aria-label={gt`Search creations or Base tables`}
                    placeholder={gt`Search creations or Base tables`}
                    className="h-7.5 w-48 rounded-lg border border-border bg-muted/40 pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground/75 outline-none focus-visible:border-ring focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-inset sm:w-64"
                  />
                  {filters.query ? (
                    <button
                      type="button"
                      aria-label={gt`Clear search`}
                      onClick={() => setFilters((prev) => ({ ...prev, query: "" }))}
                      className="absolute right-1.5 inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      <XIcon className="size-3" />
                    </button>
                  ) : null}
                </div>

                {/* Unified Sort & Filter Popover anchored below the All Creations row */}
                <Popover open={filterOpen} onOpenChange={setFilterOpen}>
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        aria-label={gt`Sort and filter`}
                        className={cn(
                          "inline-flex h-7.5 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                          activeFilterCount > 0 || filterOpen
                            ? FILTER_CHIP_ACTIVE
                            : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      />
                    }
                  >
                    <ListFilterIcon aria-hidden className="size-3.5" />
                    <span>
                      {activeFilterCount > 0
                        ? gt`Filters · ${{ count: activeFilterCount }}`
                        : gt`Sort & filter`}
                    </span>
                  </PopoverTrigger>
                  <PopoverPopup
                    side="bottom"
                    align="end"
                    sideOffset={6}
                    width="lg"
                    padding="compact"
                    collisionAvoidance={{ side: "none", align: "shift" }}
                  >
                    <div
                      data-space-filter-content=""
                      className="flex max-h-[min(calc(var(--available-height)-24px),28rem)] flex-col gap-2 overflow-y-auto py-0.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground">
                          <T>Sort & filter</T>
                        </span>
                        <button
                          type="button"
                          onClick={() => setFilterOpen(false)}
                          className="h-6 rounded-md bg-muted px-2 text-2xs text-muted-foreground hover:text-foreground"
                        >
                          <T>Close</T>
                        </button>
                      </div>

                      {/* 1. Sort */}
                      <div className="flex flex-col gap-1">
                        <span className="text-2xs text-muted-foreground">
                          <T>Sort by</T>
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {sortOptions.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              aria-pressed={filters.sort === option.id}
                              onClick={() => setFilters((prev) => ({ ...prev, sort: option.id }))}
                              className={cn(
                                FILTER_CHIP_BASE,
                                "justify-start",
                                filters.sort === option.id
                                  ? FILTER_CHIP_ACTIVE
                                  : FILTER_CHIP_INACTIVE,
                              )}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 2. Project */}
                      <div className="flex flex-col gap-1">
                        <span className="text-2xs text-muted-foreground">
                          <T>Project</T>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            aria-pressed={filters.projectKey === "all"}
                            onClick={() => setFilters((prev) => ({ ...prev, projectKey: "all" }))}
                            className={cn(
                              FILTER_CHIP_BASE,
                              filters.projectKey === "all"
                                ? FILTER_CHIP_ACTIVE
                                : FILTER_CHIP_INACTIVE,
                            )}
                          >
                            <T>All projects</T>
                          </button>
                          {projectOptions.map((option) => (
                            <button
                              key={option.key}
                              type="button"
                              aria-pressed={filters.projectKey === option.key}
                              onClick={() =>
                                setFilters((prev) => ({ ...prev, projectKey: option.key }))
                              }
                              className={cn(
                                FILTER_CHIP_BASE,
                                "max-w-full truncate",
                                filters.projectKey === option.key
                                  ? FILTER_CHIP_ACTIVE
                                  : FILTER_CHIP_INACTIVE,
                              )}
                            >
                              {option.key === "personal" ? gt`Personal drafts` : option.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 3. Type */}
                      <div className="flex flex-col gap-1">
                        <span className="text-2xs text-muted-foreground">
                          <T>Type</T>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {typeOptions.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              aria-pressed={filters.type === option.id}
                              onClick={() => setFilters((prev) => ({ ...prev, type: option.id }))}
                              className={cn(
                                FILTER_CHIP_BASE,
                                filters.type === option.id
                                  ? FILTER_CHIP_ACTIVE
                                  : FILTER_CHIP_INACTIVE,
                              )}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 4. Opened time */}
                      <div className="flex flex-col gap-1">
                        <span className="text-2xs text-muted-foreground">
                          <T>Opened</T>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {openedWindowOptions.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              aria-pressed={filters.openedWindow === option.id}
                              onClick={() =>
                                setFilters((prev) => ({ ...prev, openedWindow: option.id }))
                              }
                              className={cn(
                                FILTER_CHIP_BASE,
                                filters.openedWindow === option.id
                                  ? FILTER_CHIP_ACTIVE
                                  : FILTER_CHIP_INACTIVE,
                              )}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 5. Pinned only + Clear */}
                      <div className="flex items-center justify-between border-t border-border pt-2">
                        <button
                          type="button"
                          aria-pressed={filters.pinnedOnly}
                          onClick={() =>
                            setFilters((prev) => ({ ...prev, pinnedOnly: !prev.pinnedOnly }))
                          }
                          className={cn(
                            FILTER_CHIP_BASE,
                            filters.pinnedOnly ? FILTER_CHIP_ACTIVE : FILTER_CHIP_INACTIVE,
                          )}
                        >
                          <T>Pinned only</T>
                        </button>
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <T>Clear filters</T>
                        </button>
                      </div>
                    </div>
                  </PopoverPopup>
                </Popover>

                <button
                  type="button"
                  onClick={() => setLayout(layout === "grid" ? "list" : "grid")}
                  aria-label={layout === "grid" ? gt`Switch to list view` : gt`Switch to grid view`}
                  className="inline-flex size-7.5 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                >
                  {layout === "grid" ? (
                    <ListIcon aria-hidden className="size-3.5" />
                  ) : (
                    <LayoutGridIcon aria-hidden className="size-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Feed Content */}
            {visibleItems.length > 0 ? (
              layout === "grid" ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleItems.map((item) => {
                    const typeId = item.kind === "base" ? "base" : item.type;
                    const meta = SPACE_TYPE_META[typeId];
                    const typeLabel = translate(meta.label);
                    return (
                      <article
                        key={item.id}
                        className="group/card relative flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-foreground/20"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenItem(item)}
                          className="flex flex-1 flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <SpaceCardThumbnail item={item} typeLabel={typeLabel} />
                          <div className="flex items-center gap-2.5 px-3.5 py-3 pr-10">
                            <span
                              className={cn(
                                "grid size-7 shrink-0 place-items-center rounded-md",
                                meta.washClass,
                              )}
                            >
                              <SpaceTypeIcon type={typeId} className="size-4" strokeWidth={1.7} />
                            </span>
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-sm font-semibold text-foreground">
                                  {item.title}
                                </span>
                                {item.pinned ? (
                                  <PinIcon
                                    aria-label={gt`Pinned`}
                                    className="size-3 shrink-0 text-muted-foreground"
                                  />
                                ) : null}
                              </span>
                              <span className="truncate text-2xs text-muted-foreground">
                                {itemMetaText(item)}
                              </span>
                            </div>
                          </div>
                        </button>

                        <div className="absolute right-2 bottom-2.5 opacity-100 sm:opacity-0 sm:group-hover/card:opacity-100 sm:group-focus-within/card:opacity-100 sm:has-data-popup-open:opacity-100">
                          <SpaceItemMenu
                            item={item}
                            onTogglePin={() => void handleTogglePin(item)}
                            onRename={() => setRenamingItem(item)}
                            onDelete={() => void handleDelete(item)}
                          />
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                  {visibleItems.map((item) => {
                    const typeId = item.kind === "base" ? "base" : item.type;
                    const meta = SPACE_TYPE_META[typeId];
                    const typeLabel = translate(meta.label);
                    return (
                      <li
                        key={item.id}
                        className="group/row relative flex min-h-13 items-center gap-3 px-3.5 hover:bg-accent/40"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenItem(item)}
                          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left outline-none"
                        >
                          <span
                            className={cn(
                              "grid size-7 shrink-0 place-items-center rounded-md",
                              meta.washClass,
                            )}
                          >
                            <SpaceTypeIcon type={typeId} className="size-4" strokeWidth={1.7} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                            {item.title}
                          </span>
                          <span
                            className={cn(
                              "hidden shrink-0 rounded px-1.5 py-0.5 text-3xs font-semibold sm:inline-flex",
                              meta.washClass,
                            )}
                          >
                            {typeLabel}
                          </span>
                          <span className="hidden max-w-52 shrink-0 truncate text-xs text-muted-foreground md:inline">
                            {itemMetaText(item)}
                          </span>
                          {item.pinned ? (
                            <span className="inline-flex h-5 items-center rounded-md border border-border bg-background px-1.5 text-3xs font-medium text-muted-foreground">
                              <T>Pinned</T>
                            </span>
                          ) : null}
                        </button>
                        <div className="shrink-0">
                          <SpaceItemMenu
                            item={item}
                            onTogglePin={() => void handleTogglePin(item)}
                            onRename={() => setRenamingItem(item)}
                            onDelete={() => void handleDelete(item)}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-14 text-center">
                <p role="status" className="text-sm text-muted-foreground">
                  {pending ? (
                    <T>Loading creations…</T>
                  ) : failed ? (
                    <T>Could not load creations.</T>
                  ) : !connected ? (
                    <T>Connect to a host to see your creations.</T>
                  ) : activeFilterCount > 0 || filters.query.trim().length > 0 ? (
                    <T>No creations match your current filters.</T>
                  ) : (
                    <T>No creations yet.</T>
                  )}
                </p>
                {activeFilterCount > 0 || filters.query.trim().length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setFilters(DEFAULT_SPACE_FILTERS)}
                  >
                    <T>Clear filters</T>
                  </Button>
                ) : null}
              </div>
            )}
          </section>
        </div>
      </main>

      <CreateBaseDialog
        open={createBaseOpen}
        onOpenChange={setCreateBaseOpen}
        defaultProjectKey={
          filters.projectKey !== "all" && filters.projectKey !== "personal"
            ? filters.projectKey
            : undefined
        }
      />

      {renamingItem ? (
        <RenameItemDialog
          key={renamingItem.id}
          open={true}
          initialTitle={renamingItem.title}
          maxLength={renamingItem.kind === "base" ? 120 : 200}
          onOpenChange={(open) => {
            if (!open) setRenamingItem(null);
          }}
          onConfirm={(nextTitle) => handleRenameConfirm(renamingItem, nextTitle)}
        />
      ) : null}
    </SidebarInset>
  );
}
