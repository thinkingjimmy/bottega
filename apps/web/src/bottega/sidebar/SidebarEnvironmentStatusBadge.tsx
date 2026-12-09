/**
 * [INPUT]: Host availability issue, sidebar row layout/status state, and computer label/machine metadata.
 * [OUTPUT]: Row availability policy hook, quiet Connecting / Reconnecting / Offline badges, and single-call sidebar row cells.
 * [POS]: Owns host availability policy and presentation for web/desktop sidebar rows, single-line rows, tooltips, and top tabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";

export function environmentAvailabilityLabel(
  availability: EnvironmentListIssue,
  gt: ReturnType<typeof useGT>,
): string {
  switch (availability) {
    case "connecting":
      return gt`Connecting`;
    case "reconnecting":
      return gt`Reconnecting`;
    case "offline":
      return gt`Offline`;
  }
}

export function useSidebarRowEnvironmentAvailability(input: {
  readonly variant: "card" | "slim" | "folder" | "folder-multiline" | "outline";
  readonly variantAction: "settle" | "unsettle" | "unsnooze";
  readonly snoozeWakeLabelText: string | null;
  readonly pendingSync: boolean;
  readonly isDraftStatus: boolean;
  readonly topStatusIcon: string | null;
  readonly topStatusLabel: string | null;
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
}): {
  readonly badge: EnvironmentListIssue | null;
  readonly accessibilityStatusLabel: string | null;
} {
  const gt = useGT();
  const isCard = input.variant === "card";
  const inFolderRow = input.variant === "folder" || input.variant === "folder-multiline";
  const showsPrimaryConnectionStatus =
    input.topStatusIcon === "connection" &&
    !input.pendingSync &&
    (isCard ||
      (inFolderRow && !(input.variantAction === "unsnooze" && input.snoozeWakeLabelText !== null)));
  const badge = showsPrimaryConnectionStatus ? null : (input.environmentAvailability ?? null);

  const baseStatusLabel = input.isDraftStatus
    ? gt`Unsent draft`
    : input.pendingSync
      ? gt`Pending`
      : input.topStatusLabel;
  const accessibilityHostBadge =
    !input.isDraftStatus && !input.pendingSync && input.topStatusIcon === "connection"
      ? null
      : (input.environmentAvailability ?? null);
  const accessibilityStatusLabel =
    accessibilityHostBadge === null
      ? baseStatusLabel
      : baseStatusLabel === null
        ? environmentAvailabilityLabel(accessibilityHostBadge, gt)
        : `${baseStatusLabel}, ${environmentAvailabilityLabel(accessibilityHostBadge, gt)}`;

  return { badge, accessibilityStatusLabel };
}

export function SidebarEnvironmentStatusDot(props: {
  readonly availability: EnvironmentListIssue;
  readonly className?: string;
}) {
  if (props.availability === "offline") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "size-2 shrink-0 rounded-full border-2 border-muted-foreground/70",
          props.className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex size-1.75 shrink-0 items-center justify-center",
        props.className,
      )}
    >
      <span className="absolute -inset-0.5 animate-ping rounded-full bg-warning/75 motion-reduce:animate-none motion-reduce:opacity-35" />
      <span className="size-1.5 rounded-full bg-warning" />
    </span>
  );
}

export function SidebarEnvironmentStatusBadge(props: {
  readonly availability: EnvironmentListIssue;
  readonly className?: string;
}) {
  const gt = useGT();
  const isConnecting = props.availability === "connecting" || props.availability === "reconnecting";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 text-xs",
        isConnecting ? "text-warning-foreground" : "text-muted-foreground",
        props.className,
      )}
    >
      <SidebarEnvironmentStatusDot availability={props.availability} />
      <span>{environmentAvailabilityLabel(props.availability, gt)}</span>
    </span>
  );
}

export function SidebarEnvironmentMetaSlot(props: {
  readonly label: string | null;
  readonly machine: EnvironmentMachineKind;
  readonly badge: EnvironmentListIssue | null;
}) {
  if (props.label !== null) {
    return (
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="flex min-w-0 items-center gap-(--sidebar-control-gap)">
          <EnvironmentMachineIcon
            aria-hidden
            kind={props.machine}
            className="size-3.5 shrink-0 text-icon-muted"
          />
          <span className="min-w-0 truncate">{props.label}</span>
        </span>
        {props.badge ? <SidebarEnvironmentStatusBadge availability={props.badge} /> : null}
      </span>
    );
  }
  if (props.badge) {
    return (
      <span className="flex min-w-0 flex-1 items-center">
        <SidebarEnvironmentStatusBadge availability={props.badge} />
      </span>
    );
  }
  return <span className="flex-1" />;
}

export function SidebarEnvironmentWideLane(props: {
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly badge: EnvironmentListIssue | null;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-secondary-label text-xs">
      <span className="flex min-w-0 items-center gap-(--sidebar-control-gap)">
        <EnvironmentMachineIcon
          aria-hidden
          kind={props.machine}
          className="size-3.5 shrink-0 text-icon-muted"
        />
        <span className="min-w-0 truncate">{props.label}</span>
      </span>
      {props.badge ? <SidebarEnvironmentStatusBadge availability={props.badge} /> : null}
    </span>
  );
}

export function SidebarEnvironmentCompactLane(props: {
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly availability?: EnvironmentListIssue | undefined;
  readonly badge: EnvironmentListIssue | null;
}) {
  const gt = useGT();
  const statusLabel = props.availability
    ? environmentAvailabilityLabel(props.availability, gt)
    : null;
  const fullLabel = statusLabel ? `${props.label} · ${statusLabel}` : props.label;

  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={fullLabel}
          className="inline-flex shrink-0 items-center gap-0.5"
        />
      }
      side="top"
      label={fullLabel}
    >
      <EnvironmentMachineIcon
        aria-hidden
        kind={props.machine}
        className={cn(
          "size-3.5 shrink-0 text-icon-muted",
          props.availability === "offline" && "opacity-60",
        )}
      />
      {props.badge ? <SidebarEnvironmentStatusDot availability={props.badge} /> : null}
    </SharedTooltipTrigger>
  );
}

export function SidebarEnvironmentSingleLineIndicator(props: {
  readonly label: string | null;
  readonly badge: EnvironmentListIssue | null;
}) {
  const gt = useGT();
  if (props.badge === null) return null;
  const statusLabel = environmentAvailabilityLabel(props.badge, gt);
  const tooltipLabel = props.label ? `${props.label} · ${statusLabel}` : statusLabel;

  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={tooltipLabel}
          data-sidebar-host-status={props.badge}
          className="inline-flex shrink-0 items-center justify-center"
        />
      }
      side="top"
      label={tooltipLabel}
    >
      <SidebarEnvironmentStatusDot availability={props.badge} />
    </SharedTooltipTrigger>
  );
}
