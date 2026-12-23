/**
 * [INPUT]: Unified update Auto-Peek, L1 hover preview, and L2 per-device hub models (including manual desktop updates) plus action callbacks.
 * [OUTPUT]: Renderers for Auto-Peek compact cards, L1 hover summaries/release notes, and the L2 Unified Update Hub.
 * [POS]: Floating popover presentation layers for the unified sidebar and top-bar update anchor.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DesktopBridge, DesktopUpdateState } from "@t3tools/contracts/ipc";
import { T, useGT } from "gt-react";
import { TriangleAlertIcon } from "lucide-react";
import { ArrowUpRightIcon, CircleCheckIcon, DownloadIcon, XIcon } from "~/bottega/icons";

import { SidebarUpdateReleaseNotes } from "~/components/sidebar/SidebarUpdateReleaseNotes";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";
import type {
  ProviderSettingsTarget,
  UnifiedHoverPreview,
  UnifiedHubDeviceGroup,
  UnifiedHubItem,
  UnifiedPeekCandidate,
  UnifiedRetryAction,
} from "./unifiedUpdateStatus.logic";

export function UnifiedUpdateAutoPeekContent({
  peek,
  onCollapse,
  onOpenHub,
  onPostponeRestart,
  onRestartNow,
  onRetryAll,
  onDismissPeek,
  onOpenProviderSettings,
}: {
  readonly peek: UnifiedPeekCandidate;
  readonly onCollapse: () => void;
  readonly onOpenHub: () => void;
  readonly onPostponeRestart: () => void;
  readonly onRestartNow: () => void;
  readonly onRetryAll: (actions: ReadonlyArray<UnifiedRetryAction>) => void;
  readonly onDismissPeek: (
    peek: Extract<UnifiedPeekCandidate, { kind: "failed" | "unchanged" }>,
  ) => void;
  readonly onOpenProviderSettings: (target: ProviderSettingsTarget | null) => void;
}) {
  const gt = useGT();

  if (peek.kind === "countdown") {
    return (
      <div
        data-update-auto-peek="countdown"
        className="flex w-[min(17.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden"
      >
        <div className="flex flex-col gap-2 px-3 pt-2.5 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground tabular-nums">
              {gt`Restarting in ${{ seconds: peek.seconds }}s`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {peek.version ? (
                <span className="text-2xs text-muted-foreground tabular-nums">{peek.version}</span>
              ) : null}
              <button
                type="button"
                aria-label={gt`Collapse preview`}
                onClick={onCollapse}
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <XIcon className="size-3" />
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 text-2xs leading-4 text-muted-foreground">
              <T>Collapse to postpone from the corner anytime</T>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="xs" variant="outline" onClick={onPostponeRestart}>
                {gt`Later`}
              </Button>
              <Button size="xs" variant="default" onClick={onRestartNow}>
                <T>Restart now</T>
              </Button>
            </div>
          </div>
        </div>
        <div aria-hidden="true" className="h-0.5 w-full bg-border/60">
          <div
            className="h-full bg-foreground transition-[width] duration-300 ease-linear motion-reduce:transition-none"
            style={{ width: `${Math.round(peek.progressRatio * 100)}%` }}
          />
        </div>
      </div>
    );
  }

  if (peek.kind === "failed") {
    return (
      <div
        data-update-auto-peek="failed"
        className="flex w-[min(17.5rem,calc(100vw-1.5rem))] flex-col gap-2 px-3 py-2.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0 text-destructive" />
            <span className="truncate text-xs font-semibold text-destructive">{peek.title}</span>
          </div>
          <button
            type="button"
            aria-label={gt`Collapse preview`}
            onClick={onCollapse}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <XIcon className="size-3" />
          </button>
        </div>
        <p className="line-clamp-2 break-words text-2xs leading-4 text-muted-foreground">
          {peek.summary}
        </p>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={onOpenHub}
            className="cursor-pointer rounded-sm text-2xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <T>View details</T>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="xs" variant="ghost-muted" onClick={() => onDismissPeek(peek)}>
              <T>Dismiss</T>
            </Button>
            {peek.retryActions.length > 0 ? (
              <Button
                size="xs"
                variant="destructive-outline"
                onClick={() => onRetryAll(peek.retryActions)}
              >
                {peek.failureCount > 1 ? <T>Retry all</T> : <T>Retry</T>}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-update-auto-peek="unchanged"
      className="flex w-[min(17.5rem,calc(100vw-1.5rem))] flex-col gap-2 px-3 py-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <DownloadIcon aria-hidden="true" className="size-3.5 shrink-0 text-warning-foreground" />
          <span className="truncate text-xs font-semibold text-warning-foreground">
            {peek.title}
          </span>
        </div>
        <button
          type="button"
          aria-label={gt`Collapse preview`}
          onClick={onCollapse}
          className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <XIcon className="size-3" />
        </button>
      </div>
      <p className="line-clamp-2 break-words text-2xs leading-4 text-muted-foreground">
        {peek.summary}
      </p>
      <div className="flex items-center justify-end gap-1 pt-0.5">
        <Button size="xs" variant="ghost-muted" onClick={() => onDismissPeek(peek)}>
          <T>Dismiss</T>
        </Button>
        <Button
          size="xs"
          variant="warning-outline"
          onClick={() => onOpenProviderSettings(peek.providerTarget)}
        >
          <T>View details</T>
        </Button>
      </div>
    </div>
  );
}

export function UnifiedUpdateHoverContent({
  preview,
  desktopState,
  shell,
  onOpenSoftwareUpdates,
}: {
  readonly preview: Exclude<UnifiedHoverPreview, { kind: "tooltip" }>;
  readonly desktopState: DesktopUpdateState | null;
  readonly shell: Pick<DesktopBridge, "openExternal"> | undefined;
  readonly onOpenSoftwareUpdates: () => void;
}) {
  if (preview.kind === "release-notes" && desktopState) {
    return (
      <div className="flex flex-col">
        <SidebarUpdateReleaseNotes shell={shell} state={desktopState} />
        {preview.extraUpdatesLabel ? (
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-border/60 px-1 pt-2 text-2xs">
            <span className="min-w-0 truncate text-muted-foreground">
              {preview.extraUpdatesLabel}
            </span>
            <button
              type="button"
              onClick={onOpenSoftwareUpdates}
              className="shrink-0 cursor-pointer font-medium text-foreground underline-offset-2 hover:underline"
            >
              <T>Click to upgrade</T>
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  if (preview.kind === "success") {
    return (
      <div
        data-update-hover-preview="success"
        className="flex w-[min(17rem,calc(100vw-2rem))] items-start gap-2 px-1 py-0.5"
      >
        <CircleCheckIcon
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0 text-success-foreground"
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="break-words text-xs font-medium text-foreground">{preview.title}</span>
          <span className="break-words text-2xs leading-4 text-muted-foreground">
            {preview.description}
          </span>
        </div>
      </div>
    );
  }

  if (preview.kind !== "status") return null;

  return (
    <div
      data-update-hover-preview="status"
      className="flex w-[min(17.5rem,calc(100vw-2rem))] flex-col gap-2 px-1 py-0.5"
    >
      {preview.rows.map((row, index) => (
        <div
          key={row.id}
          className={cn("flex flex-col gap-1", index > 0 && "border-t border-border/50 pt-1.5")}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate font-medium text-foreground">{row.label}</span>
            <span
              className={cn(
                "shrink-0 text-2xs tabular-nums",
                row.tone === "failed"
                  ? "font-medium text-destructive"
                  : row.tone === "slow" || row.tone === "unchanged"
                    ? "font-medium text-warning-foreground"
                    : "text-muted-foreground",
              )}
            >
              {row.statusText}
            </span>
          </div>
          {row.progressPercent !== null ? (
            <div aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground transition-[width] duration-300 ease-out motion-reduce:transition-none"
                style={{ width: `${Math.min(100, Math.max(0, Math.round(row.progressPercent)))}%` }}
              />
            </div>
          ) : null}
        </div>
      ))}
      <div className="border-t border-border/50 pt-1 text-2xs text-muted-foreground">
        {preview.hint}
      </div>
    </div>
  );
}

export function UnifiedUpdateHubContent({
  hubSummary,
  deviceGroups,
  retryAllActions,
  showManageAllUpdates = true,
  onPostponeRestart,
  onRestartNow,
  onRetryItem,
  onRetryAll,
  onDismissItem,
  onOpenManualDownload,
  onOpenProviderSettings,
  onOpenSoftwareUpdates,
}: {
  readonly hubSummary: string | null;
  readonly deviceGroups: ReadonlyArray<UnifiedHubDeviceGroup>;
  readonly retryAllActions: ReadonlyArray<UnifiedRetryAction>;
  readonly showManageAllUpdates?: boolean;
  readonly onPostponeRestart: () => void;
  readonly onRestartNow: () => void;
  readonly onRetryItem: (action: UnifiedRetryAction) => void;
  readonly onRetryAll: (actions: ReadonlyArray<UnifiedRetryAction>) => void;
  readonly onDismissItem: (item: UnifiedHubItem) => void;
  readonly onOpenManualDownload?: (channel: DesktopUpdateState["channel"]) => void;
  readonly onOpenProviderSettings: (target: ProviderSettingsTarget | null) => void;
  readonly onOpenSoftwareUpdates: () => void;
}) {
  const gt = useGT();
  const hasFailed = deviceGroups.some((group) =>
    group.items.some((item) => item.status === "failed"),
  );

  return (
    <div
      data-update-hub="true"
      className="flex max-h-[min(28rem,calc(var(--available-height)-1rem))] w-[min(21.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <span className="text-xs font-semibold text-foreground">
          <T>Update center</T>
        </span>
        {hubSummary ? (
          <span
            className={cn(
              "truncate text-2xs font-medium tabular-nums",
              hasFailed ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {hubSummary}
          </span>
        ) : null}
      </header>

      <ScrollArea scrollFade className="min-h-0 flex-1">
        <div className="flex flex-col divide-y divide-border/60">
          {deviceGroups.map((group) => (
            <section
              key={group.id ?? "this-computer"}
              className={cn("flex flex-col gap-2 px-3.5 py-2.5", !group.isLocal && "bg-muted/35")}
            >
              <h3 className="truncate text-2xs font-medium text-muted-foreground">{group.label}</h3>
              <ul className="flex flex-col divide-y divide-border/40">
                {group.items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate text-xs font-medium text-foreground">
                            {item.name}
                          </span>
                          {item.versionLabel ? (
                            <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                              {item.versionLabel}
                            </span>
                          ) : null}
                        </div>
                        {item.status !== "failed" ? (
                          <span
                            className={cn(
                              "text-2xs tabular-nums",
                              item.status === "slow" ||
                                item.status === "unchanged" ||
                                item.status === "manual"
                                ? "font-medium text-warning-foreground"
                                : "text-muted-foreground",
                            )}
                          >
                            {item.statusText}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {item.canPostponeRestart ? (
                          <Button size="xs" variant="outline" onClick={onPostponeRestart}>
                            {gt`Later`}
                          </Button>
                        ) : null}
                        {item.canRestartNow ? (
                          <Button size="xs" variant="default" onClick={onRestartNow}>
                            <T>Restart</T>
                          </Button>
                        ) : null}
                        {item.retryAction ? (
                          <Button
                            size="xs"
                            variant="destructive-outline"
                            onClick={() => onRetryItem(item.retryAction!)}
                          >
                            <T>Retry</T>
                          </Button>
                        ) : null}
                        {item.status === "unchanged" && item.providerTarget ? (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => onOpenProviderSettings(item.providerTarget)}
                          >
                            <T>Details</T>
                          </Button>
                        ) : null}
                        {item.canDismiss && item.status !== "manual" ? (
                          <Button
                            size="xs"
                            variant="ghost-muted"
                            aria-label={gt`Dismiss ${{ name: item.name }}`}
                            onClick={() => onDismissItem(item)}
                          >
                            <T>Dismiss</T>
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {item.detailText ? (
                      <p
                        className={cn(
                          "break-words text-2xs leading-4",
                          item.status === "failed"
                            ? "text-destructive"
                            : item.status === "unchanged"
                              ? "text-warning-foreground"
                              : "text-muted-foreground",
                        )}
                      >
                        {item.detailText}
                      </p>
                    ) : null}

                    {item.status === "manual" && item.manualUpdate ? (
                      <div className="mt-1 flex justify-end gap-1.5">
                        {item.canDismiss ? (
                          <Button
                            size="xs"
                            variant="ghost-muted"
                            aria-label={gt`Dismiss ${{ name: item.name }}`}
                            onClick={() => onDismissItem(item)}
                          >
                            <T>Dismiss</T>
                          </Button>
                        ) : null}
                        <Button
                          size="xs"
                          variant="warning-outline"
                          onClick={() => onOpenManualDownload?.(item.manualUpdate!.channel)}
                        >
                          <T>Open downloads</T>
                        </Button>
                      </div>
                    ) : null}

                    {item.status === "downloading" && item.progressPercent !== null ? (
                      <div
                        aria-hidden="true"
                        className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className="h-full rounded-full bg-foreground transition-[width] duration-300 ease-out motion-reduce:transition-none"
                          style={{
                            width: `${Math.min(100, Math.max(0, Math.round(item.progressPercent)))}%`,
                          }}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </ScrollArea>

      {showManageAllUpdates || retryAllActions.length > 0 ? (
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border/60 px-3.5 py-2">
          {showManageAllUpdates ? (
            <button
              type="button"
              onClick={onOpenSoftwareUpdates}
              className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-2xs font-medium text-foreground outline-none transition-colors hover:text-foreground/80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span>
                <T>Manage all updates</T>
              </span>
              <ArrowUpRightIcon aria-hidden="true" className="size-3" />
            </button>
          ) : (
            <span />
          )}
          {retryAllActions.length > 0 ? (
            <button
              type="button"
              onClick={() => onRetryAll(retryAllActions)}
              className="cursor-pointer rounded-sm text-2xs font-medium text-destructive outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {retryAllActions.length > 1 ? <T>Retry all</T> : <T>Retry</T>}
            </button>
          ) : null}
        </footer>
      ) : null}
    </div>
  );
}
