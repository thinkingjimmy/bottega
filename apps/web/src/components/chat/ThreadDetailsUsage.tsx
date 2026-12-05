/**
 * [INPUT]: Provider usage windows and the Usage settings destination.
 * [OUTPUT]: The usage section of thread details and the UsageRow its machine load rows use.
 * [POS]: Connects a thread's usage details to the full Usage report.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  EnvironmentId,
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useId, useState, type ReactNode } from "react";
import { USAGE_SETTINGS_PATH } from "~/bottega/usage/settings";
import { normalizeUsageDisplay } from "~/bottega/usage/contextUsageRing.logic";
import {
  DETAILS_FRAME,
  InstanceWindowItem,
  UsageAccessSection,
  UsageLimitsSection,
} from "~/bottega/usage/UsageSections";

import { useNowMinute } from "../../hooks/useNowMinute";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ThreadCompaction, ThreadContextDetails } from "~/bottega/usage/ThreadContextWindow";
import { cn } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { resolveThreadDetailsLimits, resolveThreadHttpQuotas } from "./ThreadDetailsUsage.logic";

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly contextDetails: ThreadContextDetails | null;
  /** Compaction for an agent that supports /compact, whether or not it reports a breakdown. */
  readonly compact?: ThreadCompaction | null;
}

export type UsageTone = "error" | "warning" | null;

/** The selected provider's limit windows, drawn as the composer popover's usage section. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  providers,
  sources,
}: Omit<ThreadDetailsUsageInput, "contextWindow" | "contextDetails"> & {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const [askingAccess, setAskingAccess] = useState(false);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  const { display } = normalizeUsageDisplay(resolved);
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (!display && quotas.length === 0) return null;

  const quotaRows = quotas.map(({ key, accountLabel, window }) => (
    <InstanceWindowItem
      key={key}
      window={window}
      now={now}
      label={accountLabel ? `${accountLabel} · ${window.label}` : window.label}
    />
  ));
  // Another source's quotas stand in for an agent that cannot report its own.
  const limits =
    display === null || (display.kind === "unavailable" && quotas.length > 0)
      ? ({ kind: "instance", windows: [] } as const)
      : display;
  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
    >
      {limits.kind === "access" && provider ? (
        <>
          <UsageAccessSection
            className={DETAILS_FRAME}
            environmentId={environmentId}
            onAsk={() => setAskingAccess(true)}
          />
          {askingAccess ? (
            <UsageAccessDialog
              prompts={[
                {
                  environmentId,
                  environmentLabel: "",
                  instanceId: provider.instanceId,
                  driver: provider.driver,
                },
              ]}
              onOpenChange={setAskingAccess}
            />
          ) : null}
        </>
      ) : limits.kind === "access" ? null : (
        <UsageLimitsSection
          className={DETAILS_FRAME}
          display={limits}
          plan={limits.kind === "pool" ? null : (provider?.auth.label ?? null)}
          now={now}
        >
          {quotaRows}
        </UsageLimitsSection>
      )}
    </ThreadDetailsSection>
  );
}

/** Each limit links to its usage report. */
export function UsageRow({
  label,
  fill,
  tone,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  muted = false,
  opensUsage = false,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader announces after the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
}) {
  const gt = useGT();
  const descriptionId = useId();
  const rowProps = {
    "aria-label": gt`${{ label }}: ${{ value: ariaValue }}`,
    "aria-describedby": description.length > 0 ? descriptionId : undefined,
    className: cn(
      "col-span-3 grid h-6 grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
      opensUsage
        ? "group cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          opensUsage ? (
            <Link to={USAGE_SETTINGS_PATH} {...rowProps} />
          ) : (
            <div tabIndex={0} {...rowProps} />
          )
        }
      >
        <span className="max-w-28 truncate text-muted-foreground group-hover:text-foreground">
          {label}
        </span>
        {fill !== null ? (
          <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20">
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : muted
                        ? "bg-muted-foreground"
                        : "bg-foreground/80",
                )}
                style={{ width: `max(${fill}%, 6px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end font-medium tabular-nums",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
        </span>
        {description.length > 0 ? (
          <span id={descriptionId} hidden>
            {description.join(". ")}
          </span>
        ) : null}
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
