/**
 * [INPUT]: Selected aggregated marketplace template, full template catalog for related lookup, host machine kinds, repo metadata, and lifecycle action callbacks.
 * [OUTPUT]: Native Bottega 3rd-column rounded detail card showing localized metadata, security & privacy summary, conditional `gallery.related` links, and per-computer Use/Install/Update/Uninstall rows.
 * [POS]: Side-by-side detail surface inside `SpaceTemplatesPage` (6px gap, left list stays active without a dimming backdrop; collapses responsively on narrow screens).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledTemplateRecord } from "@t3tools/contracts/bottega";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { T, useGT, useLocale, useMessages } from "gt-react";
import {
  ArrowUpCircleIcon,
  DownloadIcon,
  PlayIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { SPACE_TYPE_META, SpaceTypeIcon } from "../spaceTypes";
import { TemplateIcon } from "./TemplateIcon";
import {
  resolveTemplateDisplayText,
  resolveTemplateModeLabel,
  type AggregatedMarketplaceTemplate,
  type TemplateHostState,
} from "./templateForm.logic";
import { useTemplateIconDataUrl } from "./useSpaceTemplates";

export function TemplateDetailColumn({
  template,
  allTemplates,
  repo,
  catalogCached,
  offline,
  machines,
  onClose,
  onSelectRelated,
  onUse,
  onInstall,
  onUpdate,
  onUninstall,
}: {
  readonly template: AggregatedMarketplaceTemplate;
  readonly allTemplates: ReadonlyArray<AggregatedMarketplaceTemplate>;
  readonly repo: string;
  readonly catalogCached: boolean;
  readonly offline: boolean;
  readonly machines: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly onClose: () => void;
  readonly onSelectRelated: (slug: string) => void;
  readonly onUse: (environmentId: EnvironmentId, record: InstalledTemplateRecord) => void;
  readonly onInstall: (host: TemplateHostState, displayName: string) => void;
  readonly onUpdate: (host: TemplateHostState, displayName: string) => void;
  readonly onUninstall: (host: TemplateHostState, displayName: string) => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const locale = useLocale();

  const { entry } = template;
  const displayText = resolveTemplateDisplayText(entry, locale);
  const baseMeta = SPACE_TYPE_META[entry.base];
  const isCompatible = entry.compatibility.status === "compatible";
  const firstEnvId = template.hostStates[0]?.environmentId ?? null;
  const iconDataUrl = useTemplateIconDataUrl({
    environmentId: firstEnvId,
    slug: entry.slug,
    iconPath: entry.iconPath,
    installedIconDataUrl: template.cachedIconDataUrl,
    catalogCached,
    offline,
  });

  // Resolve related templates strictly from `entry.related`; never render empty related section.
  const relatedItems = entry.related.map((slug) => {
    const matched = allTemplates.find((candidate) => candidate.slug === slug);
    const label = matched ? resolveTemplateDisplayText(matched.entry, locale).name : slug;
    return { slug, label, matched };
  });

  return (
    <aside
      aria-label={displayText.name}
      data-template-detail-column={entry.slug}
      className="flex min-h-0 w-full flex-col overflow-hidden rounded-xl border border-border bg-card lg:w-[388px] lg:shrink-0 xl:w-[420px]"
    >
      {/* Header */}
      <div className="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3">
        <TemplateIcon dataUrl={iconDataUrl} base={entry.base} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 truncate text-base font-semibold tracking-tight text-foreground">
              {displayText.name}
            </h2>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              v{entry.version}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "inline-flex h-5 items-center gap-1 rounded px-1.5 text-xs font-medium",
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
            ) : null}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Close details`}
          onClick={onClose}
        >
          <XIcon aria-hidden className="size-4" />
        </Button>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-6">
        {displayText.description ? (
          <p className="text-sm leading-relaxed text-muted-foreground">{displayText.description}</p>
        ) : null}

        {/* Safety & Privacy Summary */}
        {isCompatible ? (
          <div className="flex items-start gap-2.5 rounded-lg bg-success/8 px-3 py-2.5 text-xs text-success-foreground dark:bg-success/16">
            <ShieldCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium">
                <T>Pure template · Safe to install</T>
              </p>
              <p className="leading-relaxed opacity-90">
                {entry.base === "slides" ? (
                  <T>
                    No scripts or other external links; Slides templates may load Google Fonts over
                    HTTPS. Install counts stay off and Bottega never contacts open-artifacts.ai.
                  </T>
                ) : (
                  <T>
                    No scripts or external links. Install counts stay off and Bottega never contacts
                    open-artifacts.ai.
                  </T>
                )}
              </p>
            </div>
          </div>
        ) : (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg bg-warning/8 px-3 py-2.5 text-xs text-warning-foreground dark:bg-warning/16"
          >
            <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium">
                <T>Not compatible with Phase 1 pure templates</T>
              </p>
              <p className="leading-relaxed opacity-90">{entry.compatibility.reasonMessage}</p>
            </div>
          </div>
        )}

        {/* Per-computer status and action rows */}
        <section aria-labelledby="template-detail-computers-heading" className="space-y-2">
          <h3
            id="template-detail-computers-heading"
            className="text-xs font-medium text-muted-foreground"
          >
            <T>Computers</T>
          </h3>
          <div className="flex flex-col gap-2">
            {template.hostStates.map((host) => {
              const machineKind = machines.get(host.environmentId) ?? "server";
              const statusText = !host.compatible
                ? gt`Incompatible`
                : host.installed
                  ? host.updateAvailable
                    ? gt`v${{ from: host.installedVersion ?? entry.version }} → v${{ to: entry.version }}`
                    : gt`Installed · v${{ version: host.installedVersion ?? entry.version }}`
                  : gt`Not installed`;

              return (
                <div
                  key={host.environmentId}
                  data-template-host-row={host.environmentId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/45 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <EnvironmentMachineIcon
                      aria-hidden
                      kind={machineKind}
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {host.environmentLabel}
                      </p>
                      <p
                        className={cn(
                          "truncate text-xs",
                          host.updateAvailable
                            ? "font-medium text-info-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {statusText}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {host.installed && host.installedRecord ? (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          disabled={!host.writable}
                          onClick={() => onUse(host.environmentId, host.installedRecord!)}
                        >
                          <PlayIcon aria-hidden className="size-3" />
                          <T>Use</T>
                        </Button>
                        {host.updateAvailable ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={!host.writable}
                            onClick={() => onUpdate(host, displayText.name)}
                          >
                            <ArrowUpCircleIcon aria-hidden className="size-3" />
                            <T>Update</T>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost-destructive"
                          disabled={!host.writable}
                          aria-label={gt`Uninstall from ${{ host: host.environmentLabel }}`}
                          onClick={() => onUninstall(host, displayText.name)}
                        >
                          <Trash2Icon aria-hidden className="size-3.5" />
                        </Button>
                      </>
                    ) : host.installed ? (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost-destructive"
                        disabled={!host.writable}
                        aria-label={gt`Uninstall from ${{ host: host.environmentLabel }}`}
                        onClick={() => onUninstall(host, displayText.name)}
                      >
                        <Trash2Icon aria-hidden className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!host.compatible || !host.writable}
                        onClick={() => onInstall(host, displayText.name)}
                      >
                        <DownloadIcon aria-hidden className="size-3" />
                        <T>Install</T>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Creation modes overview */}
        {entry.modes.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              <T>Creation modes</T>
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {entry.modes.map((mode) => (
                <Badge key={mode.id} variant="secondary">
                  {resolveTemplateModeLabel(mode, entry.i18n, locale)}
                </Badge>
              ))}
            </div>
          </section>
        ) : null}

        {/* Metadata */}
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">
            <T>Details</T>
          </h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">
              <T>Source</T>
            </dt>
            <dd className="min-w-0 truncate font-mono text-foreground">{repo}</dd>
            <dt className="text-muted-foreground">
              <T>Version</T>
            </dt>
            <dd className="font-mono text-foreground">v{entry.version}</dd>
            <dt className="text-muted-foreground">
              <T>Built-in editor</T>
            </dt>
            <dd className="text-foreground">{translate(baseMeta.label)}</dd>
            {entry.author ? (
              <>
                <dt className="text-muted-foreground">
                  <T>Author</T>
                </dt>
                <dd className="min-w-0 truncate text-foreground">{entry.author}</dd>
              </>
            ) : null}
          </dl>
        </section>

        {/* Related templates — strictly hidden when `entry.related.length === 0` */}
        {relatedItems.length > 0 ? (
          <section
            aria-labelledby="template-detail-related-heading"
            data-template-related-section=""
            className="space-y-2"
          >
            <h3
              id="template-detail-related-heading"
              className="text-xs font-medium text-muted-foreground"
            >
              <T>Related templates</T>
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {relatedItems.map((rel) => (
                <Button
                  key={rel.slug}
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!rel.matched}
                  onClick={() => onSelectRelated(rel.slug)}
                >
                  {rel.label}
                </Button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
