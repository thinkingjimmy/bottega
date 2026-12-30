/**
 * [INPUT]: Connected environments, explicit-fetch marketplace catalog state, live installed templates, URL search params (`environmentId`, `template`), and lifecycle/use dialogs.
 * [OUTPUT]: Official Templates marketplace page (/apps/space/templates) implementing E3 multi-computer underline tabs, 5 marketplace states, native 3rd-column detail card, and F2-D Use Template modal.
 * [POS]: Full-page marketplace surface linked from Space home's Templates button, SpaceCreateMenu, and F2-D not-installed recovery flow.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledTemplateRecord } from "@t3tools/contracts/bottega";
import { Link } from "@tanstack/react-router";
import { T, part, plural, useGT, useLocale, useMessages } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowUpCircleIcon,
  ChevronRightIcon,
  DownloadIcon,
  LayoutTemplateIcon,
  PlayIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { useState } from "react";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { SPACE_TYPE_META, SpaceTypeIcon } from "../spaceTypes";
import { SpaceTemplatesFilterMenu } from "./SpaceTemplatesFilterMenu";
import { TemplateDetailColumn } from "./TemplateDetailColumn";
import { TemplateIcon } from "./TemplateIcon";
import {
  TemplateInstallDialog,
  TemplateUninstallDialog,
  TemplateUpdateDialog,
  type TemplateLifecycleDialogTarget,
} from "./TemplateLifecycleDialogs";
import { TemplateUseDialog } from "./TemplateUseDialog";
import {
  DEFAULT_TEMPLATE_MARKETPLACE_FILTERS,
  aggregateTemplatesCatalog,
  countActiveTemplateFilters,
  filterAggregatedTemplates,
  resolveTemplateDisplayText,
  type AggregatedMarketplaceTemplate,
  type TemplateHostState,
  type TemplateMarketplaceFilters,
} from "./templateForm.logic";
import { useSpaceTemplatesCatalog, useTemplateIconDataUrl } from "./useSpaceTemplates";

export interface SpaceTemplatesPageProps {
  readonly initialEnvironmentId?: EnvironmentId | undefined;
  readonly initialTemplateSlug?: string | undefined;
}

export function SpaceTemplatesPage({
  initialEnvironmentId,
  initialTemplateSlug,
}: SpaceTemplatesPageProps) {
  const gt = useGT();
  const locale = useLocale();
  const { hosts, machines, fetchCatalog } = useSpaceTemplatesCatalog();

  const [selectedEnvTab, setSelectedEnvTab] = useState<EnvironmentId | null>(() => {
    if (initialEnvironmentId && hosts.some((host) => host.environmentId === initialEnvironmentId)) {
      return initialEnvironmentId;
    }
    return null;
  });
  const [filters, setFilters] = useState<TemplateMarketplaceFilters>(
    DEFAULT_TEMPLATE_MARKETPLACE_FILTERS,
  );
  const [selectedSlug, setSelectedSlug] = useState<string | null>(initialTemplateSlug ?? null);
  const [lifecycleDialog, setLifecycleDialog] = useState<TemplateLifecycleDialogTarget | null>(
    null,
  );
  const [useTarget, setUseTarget] = useState<{
    readonly environmentId: EnvironmentId;
    readonly template: InstalledTemplateRecord;
  } | null>(null);

  // If only 1 computer is connected, automatically collapse the E3 tabs and scope directly to it.
  const multiHost = hosts.length > 1;
  const effectiveSelectedEnvId: EnvironmentId | null = !multiHost
    ? (hosts[0]?.environmentId ?? null)
    : selectedEnvTab !== null && hosts.some((host) => host.environmentId === selectedEnvTab)
      ? selectedEnvTab
      : null;

  const aggregate = aggregateTemplatesCatalog(hosts, effectiveSelectedEnvId);
  const visibleTemplates = filterAggregatedTemplates(aggregate.templates, filters);
  const activeFilterCount = countActiveTemplateFilters(filters);

  const selectedTemplate =
    selectedSlug !== null
      ? (aggregate.templates.find((item) => item.slug === selectedSlug) ?? null)
      : null;

  const targetFetchEnvIds: ReadonlyArray<EnvironmentId> =
    effectiveSelectedEnvId !== null
      ? [effectiveSelectedEnvId]
      : hosts.map((host) => host.environmentId);

  const hasCatalogData = aggregate.cachedAt !== null;
  const isOfflineCached = aggregate.mode === "offline_cached";

  function handleLoadInitial() {
    if (targetFetchEnvIds.length === 0) return;
    void fetchCatalog(targetFetchEnvIds, "initial_if_empty");
  }

  function handleRefresh() {
    if (targetFetchEnvIds.length === 0 || aggregate.refreshing) return;
    void fetchCatalog(targetFetchEnvIds, "refresh");
  }

  function openInstallDialog(host: TemplateHostState, displayName: string) {
    if (!host.entry || !host.compatible || !host.writable) return;
    setLifecycleDialog({
      kind: "install",
      environmentId: host.environmentId,
      environmentLabel: host.environmentLabel,
      entryKey: host.entry.entryKey,
      displayName,
      version: host.entry.version,
      base: host.entry.base,
      repo: aggregate.repo,
    });
  }

  function openUpdateDialog(host: TemplateHostState, displayName: string) {
    if (!host.entry || !host.installed || !host.writable) return;
    setLifecycleDialog({
      kind: "update",
      environmentId: host.environmentId,
      environmentLabel: host.environmentLabel,
      templateId: host.installedRecord?.id ?? host.entry.slug,
      displayName,
      fromVersion: host.installedVersion ?? host.entry.version,
      base: host.entry.base,
    });
  }

  function openUninstallDialog(host: TemplateHostState, displayName: string) {
    if (!host.installed || !host.writable) return;
    setLifecycleDialog({
      kind: "uninstall",
      environmentId: host.environmentId,
      environmentLabel: host.environmentLabel,
      templateId: host.installedRecord?.id ?? host.entry?.slug ?? "",
      displayName,
    });
  }

  return (
    <SidebarInset>
      {/* Pure breadcrumb header: Space › Templates */}
      <WorkspacePageHeader electron={isElectron} className="border-b-0">
        <nav
          aria-label={gt`Breadcrumb`}
          className="[-webkit-app-region:no-drag] flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          <Link
            to="/apps/space"
            className="inline-flex shrink-0 items-center rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <T>Space</T>
          </Link>
          <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/70" />
          <span className="min-w-0 truncate px-1 text-sm font-semibold text-foreground">
            <T>Templates</T>
          </span>
        </nav>
      </WorkspacePageHeader>

      {/* Main content + native Bottega 3rd-column inset detail card (6px gap, left list stays active) */}
      <div className="flex min-h-0 flex-1 gap-1.5 px-2 pb-2 sm:px-3 sm:pb-3">
        <main
          className={cn(
            "scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-auto px-3 pt-1 pb-10 sm:px-6",
            selectedTemplate !== null && "hidden lg:block",
          )}
        >
          <div className="mx-auto flex max-w-5xl flex-col gap-5">
            {/* Title + inline ghost Refresh button */}
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                <T>Official templates</T>
              </h1>
              {hasCatalogData || aggregate.mode === "refreshing" ? (
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="sm"
                  disabled={aggregate.refreshing || targetFetchEnvIds.length === 0}
                  onClick={handleRefresh}
                  data-templates-refresh-button=""
                >
                  <RefreshCwIcon
                    aria-hidden
                    className={cn("size-3.5", aggregate.refreshing && "animate-spin")}
                  />
                  {aggregate.refreshing ? <T>Refreshing…</T> : <T>Refresh</T>}
                </Button>
              ) : null}
            </div>

            {/* Single-row toolbar: E3 underline computer tabs (always visible when multiple computers exist) + Filter popover */}
            {multiHost || hasCatalogData ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-1">
                {multiHost ? (
                  <div
                    role="group"
                    aria-label={gt`Filter by computer`}
                    data-templates-host-tabs=""
                    className="-mb-1.5 flex min-w-0 items-center gap-4 overflow-x-auto sm:gap-5"
                  >
                    <button
                      type="button"
                      aria-pressed={effectiveSelectedEnvId === null}
                      onClick={() => setSelectedEnvTab(null)}
                      className="flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 border-transparent text-xs whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground sm:text-sm"
                    >
                      <T>All computers</T>
                    </button>
                    {hosts.map((host) => {
                      const active = effectiveSelectedEnvId === host.environmentId;
                      const hostHasUpdate = aggregate.templates.some((tpl) =>
                        tpl.hostStates.some(
                          (state) =>
                            state.environmentId === host.environmentId && state.updateAvailable,
                        ),
                      );
                      return (
                        <button
                          key={host.environmentId}
                          type="button"
                          aria-pressed={active}
                          data-templates-host-tab={host.environmentId}
                          onClick={() => setSelectedEnvTab(host.environmentId)}
                          className="flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 border-transparent text-xs whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground sm:text-sm"
                        >
                          <EnvironmentMachineIcon
                            aria-hidden
                            kind={machines.get(host.environmentId) ?? "server"}
                            className="size-3.5 shrink-0"
                          />
                          <span>{host.environmentLabel}</span>
                          {hostHasUpdate ? (
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-info" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">{aggregate.repo}</span>
                )}

                {hasCatalogData ? (
                  <div className="ms-auto flex shrink-0 items-center gap-2 pb-1">
                    <SpaceTemplatesFilterMenu
                      filters={filters}
                      activeFilterCount={activeFilterCount}
                      onFiltersChange={setFilters}
                      onClearFilters={() => setFilters(DEFAULT_TEMPLATE_MARKETPLACE_FILTERS)}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* State 4: Offline / cached fallback warning status surface banner */}
            {isOfflineCached ? (
              <div
                role="status"
                data-templates-state="offline_cached"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning/8 px-3.5 py-2.5 text-xs text-warning-foreground dark:bg-warning/16"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <AlertTriangleIcon aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 wrap-anywhere">
                    <T>
                      Offline or unable to reach GitHub. Showing the last local cache; installed
                      templates remain ready to use.
                    </T>
                  </span>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={aggregate.refreshing}
                  onClick={handleRefresh}
                >
                  <T>Retry</T>
                </Button>
              </div>
            ) : null}

            {/* State 1: Empty cache first-entry state */}
            {aggregate.mode === "empty_first_entry" ? (
              <section
                data-templates-state="empty_first_entry"
                className="mx-auto my-10 flex max-w-md flex-col items-center gap-3 text-center"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 items-center justify-center rounded-md bg-muted text-foreground"
                >
                  <LayoutTemplateIcon className="size-4.5" strokeWidth={1.75} />
                </span>
                <h2 className="text-lg leading-6 font-semibold text-foreground">
                  <T>Browse official templates from GitHub</T>
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  <T>
                    Loading official templates connects to{" "}
                    <span className="font-mono text-xs text-foreground">
                      github.com/openartifactsai/open-artifacts-templates
                    </span>{" "}
                    to fetch the manifest. Install statistics stay off and Bottega never contacts
                    open-artifacts.ai.
                  </T>
                </p>
                <div className="pt-1">
                  <Button
                    type="button"
                    disabled={targetFetchEnvIds.length === 0}
                    onClick={handleLoadInitial}
                  >
                    <T>Load official templates</T>
                  </Button>
                </div>
              </section>
            ) : aggregate.mode === "refreshing" && !hasCatalogData ? (
              <section
                data-templates-state="loading_initial"
                className="mx-auto my-12 flex max-w-sm flex-col items-center gap-3 text-center"
              >
                <Spinner />
                <p role="status" className="text-sm text-muted-foreground">
                  <T>Loading official templates…</T>
                </p>
              </section>
            ) : aggregate.mode === "error_empty" ? (
              /* State 5: Fetch failed with no local cache */
              <section
                role="alert"
                data-templates-state="error_empty"
                className="mx-auto my-10 flex max-w-md flex-col items-center gap-3 text-center"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 items-center justify-center rounded-md bg-destructive/8 text-destructive-foreground dark:bg-destructive/16"
                >
                  <AlertTriangleIcon className="size-4.5" strokeWidth={1.75} />
                </span>
                <h2 className="text-lg leading-6 font-semibold text-foreground">
                  <T>Could not load official templates</T>
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {aggregate.fetchError ??
                    gt`Check your connection and try again. Templates already installed on this computer remain usable offline.`}
                </p>
                <div className="pt-1">
                  <Button
                    type="button"
                    disabled={aggregate.refreshing || targetFetchEnvIds.length === 0}
                    onClick={handleLoadInitial}
                  >
                    <T>Retry</T>
                  </Button>
                </div>
              </section>
            ) : visibleTemplates.length === 0 ? (
              <section className="mx-auto my-12 flex max-w-sm flex-col items-center gap-2.5 text-center">
                <p className="text-sm text-muted-foreground">
                  {activeFilterCount > 0 ? (
                    <T>No templates match your current filters.</T>
                  ) : (
                    <T>No official templates available right now.</T>
                  )}
                </p>
                {activeFilterCount > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setFilters(DEFAULT_TEMPLATE_MARKETPLACE_FILTERS)}
                  >
                    <T>Clear filters</T>
                  </Button>
                ) : null}
              </section>
            ) : (
              /* State 2 / 3 / 4: Template cards list */
              <div
                data-templates-state={aggregate.mode}
                className={cn(
                  "grid grid-cols-1 gap-3",
                  selectedTemplate !== null ? "2xl:grid-cols-2" : "md:grid-cols-2",
                )}
              >
                {visibleTemplates.map((template) => (
                  <TemplateCatalogCard
                    key={template.slug}
                    template={template}
                    locale={locale}
                    selected={selectedTemplate?.slug === template.slug}
                    selectedEnvironmentId={effectiveSelectedEnvId}
                    multiHost={multiHost}
                    catalogCached={hasCatalogData}
                    offline={isOfflineCached}
                    onSelect={() => setSelectedSlug(template.slug)}
                    onUse={(environmentId, record) =>
                      setUseTarget({ environmentId, template: record })
                    }
                    onInstall={openInstallDialog}
                    onUpdate={openUpdateDialog}
                  />
                ))}
              </div>
            )}
          </div>
        </main>

        {/* Native Bottega 3rd-column detail card */}
        {selectedTemplate !== null ? (
          <TemplateDetailColumn
            template={selectedTemplate}
            allTemplates={aggregate.templates}
            repo={aggregate.repo}
            catalogCached={hasCatalogData}
            offline={isOfflineCached}
            machines={machines}
            onClose={() => setSelectedSlug(null)}
            onSelectRelated={(slug) => setSelectedSlug(slug)}
            onUse={(environmentId, record) => setUseTarget({ environmentId, template: record })}
            onInstall={openInstallDialog}
            onUpdate={openUpdateDialog}
            onUninstall={openUninstallDialog}
          />
        ) : null}
      </div>

      {/* Lifecycle confirmation dialogs */}
      {lifecycleDialog?.kind === "install" ? (
        <TemplateInstallDialog
          key={`${lifecycleDialog.environmentId}:${lifecycleDialog.entryKey}`}
          target={lifecycleDialog}
          onClose={() => setLifecycleDialog(null)}
          onInstalled={() => setLifecycleDialog(null)}
        />
      ) : null}
      {lifecycleDialog?.kind === "update" ? (
        <TemplateUpdateDialog
          key={`${lifecycleDialog.environmentId}:${lifecycleDialog.templateId}`}
          target={lifecycleDialog}
          onClose={() => setLifecycleDialog(null)}
          onUpdated={() => setLifecycleDialog(null)}
        />
      ) : null}
      {lifecycleDialog?.kind === "uninstall" ? (
        <TemplateUninstallDialog
          target={lifecycleDialog}
          onClose={() => setLifecycleDialog(null)}
          onUninstalled={() => setLifecycleDialog(null)}
        />
      ) : null}

      {/* F2-D Use Template dialog */}
      {useTarget ? (
        <TemplateUseDialog
          key={`${useTarget.environmentId}:${useTarget.template.id}:${useTarget.template.digest}`}
          initialEnvironmentId={useTarget.environmentId}
          template={useTarget.template}
          onClose={() => setUseTarget(null)}
        />
      ) : null}
    </SidebarInset>
  );
}

function TemplateCatalogCard({
  template,
  locale,
  selected,
  selectedEnvironmentId,
  multiHost,
  catalogCached,
  offline,
  onSelect,
  onUse,
  onInstall,
  onUpdate,
}: {
  readonly template: AggregatedMarketplaceTemplate;
  readonly locale: string;
  readonly selected: boolean;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly multiHost: boolean;
  readonly catalogCached: boolean;
  readonly offline: boolean;
  readonly onSelect: () => void;
  readonly onUse: (environmentId: EnvironmentId, record: InstalledTemplateRecord) => void;
  readonly onInstall: (host: TemplateHostState, displayName: string) => void;
  readonly onUpdate: (host: TemplateHostState, displayName: string) => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const { entry } = template;
  const displayText = resolveTemplateDisplayText(entry, locale);
  const baseMeta = SPACE_TYPE_META[entry.base];
  const isCompatible = entry.compatibility.status === "compatible";

  const scopedHost =
    selectedEnvironmentId !== null
      ? (template.hostStates.find((host) => host.environmentId === selectedEnvironmentId) ?? null)
      : !multiHost
        ? (template.hostStates[0] ?? null)
        : null;

  const firstInstalledHost =
    template.hostStates.find((host) => host.installed && host.installedRecord !== null) ?? null;

  const iconDataUrl = useTemplateIconDataUrl({
    environmentId: scopedHost?.environmentId ?? template.hostStates[0]?.environmentId ?? null,
    slug: entry.slug,
    iconPath: entry.iconPath,
    installedIconDataUrl: template.cachedIconDataUrl,
    catalogCached,
    offline,
  });

  const multiHostSummary =
    template.installedCount === 0
      ? gt`Not installed`
      : template.updateCount > 0
        ? gt`${plural(
            { count: template.installedCount },
            {
              one: part`Installed on ${{ count: template.installedCount }} computer`,
              other: part`Installed on ${{ count: template.installedCount }} computers`,
            },
          )} · Update available`
        : gt`${plural(
            { count: template.installedCount },
            {
              one: part`Installed on ${{ count: template.installedCount }} of ${{ total: template.totalHosts }} computer`,
              other: part`Installed on ${{ count: template.installedCount }} of ${{ total: template.totalHosts }} computers`,
            },
          )}`;

  return (
    <article
      data-template-card={entry.slug}
      data-selected={selected ? "true" : "false"}
      className={cn(
        "group relative flex flex-col gap-3 rounded-xl border p-4 transition-colors",
        selected
          ? "border-foreground/30 bg-muted/40"
          : "border-border bg-card hover:border-foreground/20 hover:bg-muted/20",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex cursor-pointer items-start gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <TemplateIcon dataUrl={iconDataUrl} base={entry.base} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 truncate text-sm font-semibold text-foreground">
              {displayText.name}
            </h2>
            <span className="shrink-0 font-mono text-2xs text-muted-foreground">
              v{entry.version}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "inline-flex h-4.5 items-center gap-1 rounded px-1.5 text-2xs font-medium",
                baseMeta.washClass,
              )}
            >
              <SpaceTypeIcon type={entry.base} className="size-3" strokeWidth={1.75} />
              {translate(baseMeta.label)}
            </span>
            {!isCompatible ? (
              <Badge variant="warning" size="sm">
                <T>Incompatible</T>
              </Badge>
            ) : scopedHost?.updateAvailable ? (
              <Badge variant="info" size="sm">
                <T>Update available</T>
              </Badge>
            ) : scopedHost?.installed ? (
              <Badge variant="secondary" size="sm">
                <T>Installed</T>
              </Badge>
            ) : null}
          </div>
          {displayText.summary ? (
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {displayText.summary}
            </p>
          ) : null}
        </div>
      </button>

      {/* Incompatible reason banner directly in card */}
      {!isCompatible ? (
        <div className="flex items-start gap-2 rounded-lg bg-warning/8 px-2.5 py-2 text-xs text-warning-foreground dark:bg-warning/16">
          <ShieldAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <p className="min-w-0 wrap-anywhere leading-snug">{entry.compatibility.reasonMessage}</p>
        </div>
      ) : null}

      {/* Card footer: single-computer direct actions or multi-computer summary */}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        {scopedHost !== null ? (
          <>
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {scopedHost.installed
                ? gt`v${{ version: scopedHost.installedVersion ?? entry.version }}`
                : isCompatible
                  ? gt`Not installed`
                  : gt`Cannot install`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {scopedHost.installed && scopedHost.installedRecord ? (
                <>
                  {scopedHost.updateAvailable ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={!scopedHost.writable}
                      onClick={() => onUpdate(scopedHost, displayText.name)}
                    >
                      <ArrowUpCircleIcon aria-hidden className="size-3" />
                      <T>Update</T>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="xs"
                    disabled={!scopedHost.writable}
                    onClick={() => onUse(scopedHost.environmentId, scopedHost.installedRecord!)}
                  >
                    <PlayIcon aria-hidden className="size-3" />
                    <T>Use</T>
                  </Button>
                </>
              ) : scopedHost.installed ? (
                <Button type="button" size="xs" variant="outline" onClick={onSelect}>
                  <T>Details</T>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!isCompatible || !scopedHost.writable}
                  onClick={() => onInstall(scopedHost, displayText.name)}
                >
                  <DownloadIcon aria-hidden className="size-3" />
                  <T>Install</T>
                </Button>
              )}
            </div>
          </>
        ) : (
          <>
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {isCompatible ? multiHostSummary : gt`Cannot install`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {firstInstalledHost && firstInstalledHost.installedRecord ? (
                <Button
                  type="button"
                  size="xs"
                  disabled={!firstInstalledHost.writable}
                  onClick={() =>
                    onUse(firstInstalledHost.environmentId, firstInstalledHost.installedRecord!)
                  }
                >
                  <PlayIcon aria-hidden className="size-3" />
                  <T>Use</T>
                </Button>
              ) : template.installedCount > 0 ? (
                <Button type="button" size="xs" variant="outline" onClick={onSelect}>
                  <T>Details</T>
                </Button>
              ) : !isCompatible ? (
                <Button type="button" size="xs" variant="outline" disabled>
                  <DownloadIcon aria-hidden className="size-3" />
                  <T>Install</T>
                </Button>
              ) : (
                <Button type="button" size="xs" variant="outline" onClick={onSelect}>
                  <T>Details</T>
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </article>
  );
}
