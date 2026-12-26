/**
 * [INPUT]: Host availability issue, sidebar row layout/status state, and computer label/machine metadata.
 * [OUTPUT]: Row availability policy hook, quiet neutral Connecting / Reconnecting / Offline / Remote control off badges, and single-call sidebar row cells.
 * [POS]: Owns host availability policy and presentation for web/desktop sidebar rows, single-line rows, tooltips, and top tabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isOfflineLikeAvailability,
  isRemoteControlCarriedAvailability,
  type EnvironmentListIssue,
} from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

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
    case "unreachable":
      return gt`Temporarily unavailable`;
    case "restricted":
      return gt`No connection allowed on this network`;
    case "authorization":
      return gt`Waiting for authorization`;
    case "syncing":
      return gt`Updating progress`;
    case "remoteControlOff":
      return gt`Remote control off`;
    case "remoteControlPaused":
      return gt`Remote control paused`;
  }
}

export function resolveSidebarConnectionTopStatus(
  status: string,
  gt: ReturnType<typeof useGT>,
  environmentAvailability?: EnvironmentListIssue | undefined,
): {
  readonly label: string;
  readonly icon: "connection";
  readonly className: string;
  readonly availability: EnvironmentListIssue;
} | null {
  if (status !== "connecting" && status !== "reconnecting" && status !== "offline") {
    return null;
  }
  // A row whose own status is offline because the host's remote control is off keeps that
  // status, but the visible label and dot come from the availability.
  const issue: EnvironmentListIssue =
    environmentAvailability &&
    (isOfflineLikeAvailability(environmentAvailability) ||
      environmentAvailability === "syncing" ||
      environmentAvailability === "authorization")
      ? environmentAvailability
      : (status as EnvironmentListIssue);
  // Remote control off and paused carry no visible status: the row is dimmed instead, and
  // the reason stays in the tooltip and the accessible label.
  if (isRemoteControlCarriedAvailability(issue)) return null;
  return {
    label: environmentAvailabilityLabel(issue, gt),
    icon: "connection",
    className: "text-muted-foreground font-normal",
    availability: issue,
  };
}

/**
 * The live run states — working, waiting, approval, input, action and request — cannot be
 * true of a computer whose remote control is off or paused. Draft, done, woke, failed and
 * limited are facts that stay; the row shows its time instead.
 */
export function suppressRemoteControlRowLiveStatus<T extends { readonly icon: string } | null>(
  topStatus: T,
  availability: EnvironmentListIssue | undefined,
): T | null {
  if (topStatus === null || !isRemoteControlCarriedAvailability(availability)) return topStatus;
  return (["working", "waiting", "approval", "input", "action", "request"] as const).includes(
    topStatus.icon as never,
  )
    ? null
    : topStatus;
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
  const inFolderRow =
    input.variant === "folder" ||
    input.variant === "folder-multiline" ||
    input.variant === "outline";
  const showsPrimaryConnectionStatus =
    input.topStatusIcon === "connection" &&
    !input.pendingSync &&
    (isCard ||
      (inFolderRow && !(input.variantAction === "unsnooze" && input.snoozeWakeLabelText !== null)));
  const badge =
    showsPrimaryConnectionStatus ||
    isRemoteControlCarriedAvailability(input.environmentAvailability)
      ? null
      : (input.environmentAvailability ?? null);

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
  if (isOfflineLikeAvailability(props.availability)) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 shrink-0 rounded-full border border-muted-foreground/80",
          props.className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn("size-1.5 shrink-0 rounded-full bg-muted-foreground/65", props.className)}
    />
  );
}

export function SidebarEnvironmentStatusBadge(props: {
  readonly availability: EnvironmentListIssue;
  readonly showDot?: boolean;
  readonly className?: string;
}) {
  const gt = useGT();
  const showDot = props.showDot ?? true;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground/85",
        props.className,
      )}
    >
      {showDot ? <SidebarEnvironmentStatusDot availability={props.availability} /> : null}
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
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <span className="flex min-w-0 items-center gap-(--sidebar-control-gap)">
          <EnvironmentMachineIcon
            aria-hidden
            kind={props.machine}
            className="size-3.5 shrink-0 text-icon-muted"
          />
          <span className="min-w-0 truncate" dir={textDirection(props.label)}>
            {props.label}
          </span>
        </span>
        {props.badge ? (
          <>
            <span aria-hidden="true" className="shrink-0 text-muted-foreground/55">
              ·
            </span>
            <SidebarEnvironmentStatusBadge availability={props.badge} showDot={false} />
          </>
        ) : null}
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
    <span className="flex min-w-0 items-center gap-1 text-secondary-label text-xs">
      <span className="flex min-w-0 items-center gap-(--sidebar-control-gap)">
        <EnvironmentMachineIcon
          aria-hidden
          kind={props.machine}
          className="size-3.5 shrink-0 text-icon-muted"
        />
        <span className="min-w-0 truncate" dir={textDirection(props.label)}>
          {props.label}
        </span>
      </span>
      {props.badge ? (
        <>
          <span aria-hidden="true" className="shrink-0 text-muted-foreground/55">
            ·
          </span>
          <SidebarEnvironmentStatusBadge availability={props.badge} showDot={false} />
        </>
      ) : null}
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
          className="inline-flex shrink-0 items-center gap-1"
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
          isOfflineLikeAvailability(props.availability) && "opacity-60",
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
