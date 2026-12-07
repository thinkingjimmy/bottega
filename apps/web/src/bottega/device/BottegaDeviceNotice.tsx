/**
 * [INPUT]: Notice severity, title, description, optional diagnostic details, and action handlers.
 * [OUTPUT]: BottegaDeviceNotice — unified calm neutral notice card for discovery warnings, host updates, and device errors.
 * [POS]: Shared notice card used inside apps/web/src/bottega/device/BottegaDeviceList.tsx and DevicePanel.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { BotIcon, ChevronDownIcon, CircleAlertIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";

export type BottegaDeviceNoticeSeverity = "warning" | "error" | "progress";

export interface BottegaDeviceNoticeProps {
  readonly severity: BottegaDeviceNoticeSeverity;
  readonly title: string;
  readonly description?: string | undefined;
  readonly detail?: string | null | undefined;
  readonly dismissLabel?: string | undefined;
  readonly onDismiss?: (() => void) | undefined;
  readonly secondaryActionLabel?: string | undefined;
  readonly secondaryActionSpinning?: boolean | undefined;
  readonly secondaryActionDisabled?: boolean | undefined;
  readonly onSecondaryAction?: (() => void) | undefined;
  readonly onAskAgentToFix?: (() => void) | undefined;
  readonly askAgentDisabled?: boolean | undefined;
  readonly className?: string | undefined;
}

export function BottegaDeviceNotice(props: BottegaDeviceNoticeProps) {
  const gt = useGT();
  const [detailOpen, setDetailOpen] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard();

  const trimmedDetail = props.detail?.trim() ?? "";
  const hasDetail = trimmedDetail.length > 0;
  const hasActions = Boolean(props.onSecondaryAction || props.onAskAgentToFix);

  const actionButtons = hasActions ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {props.onSecondaryAction && props.secondaryActionLabel ? (
        <Button
          variant="outline"
          size="xs"
          disabled={props.secondaryActionDisabled}
          onClick={props.onSecondaryAction}
        >
          <RefreshCwIcon
            className={cn(props.secondaryActionSpinning && "animate-spin")}
            aria-hidden
          />
          {props.secondaryActionLabel}
        </Button>
      ) : null}
      {props.onAskAgentToFix ? (
        <Button size="xs" disabled={props.askAgentDisabled} onClick={props.onAskAgentToFix}>
          <BotIcon aria-hidden />
          {gt`Ask agent to fix`}
        </Button>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      role={props.severity === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border border-border bg-muted/60 px-3.5 py-3",
        props.className,
      )}
    >
      <div className="flex items-start gap-2.5">
        <div
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-background shadow-2xs",
            props.severity === "error" ? "text-destructive" : "text-foreground",
          )}
        >
          {props.severity === "progress" ? (
            <Spinner size="xs" />
          ) : (
            <CircleAlertIcon className="size-3.5" aria-hidden />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold leading-snug text-foreground">{props.title}</p>
          {props.description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {props.description}
            </p>
          ) : null}
        </div>

        {props.onDismiss ? (
          <Button
            variant="ghost-muted"
            size="icon-xs"
            className="-mt-0.5 -mr-1"
            aria-label={props.dismissLabel ?? gt`Dismiss notice`}
            onClick={props.onDismiss}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>

      {hasDetail || hasActions ? (
        detailOpen && hasDetail ? (
          <div className="flex flex-col gap-2.5 pl-9.5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded
                  onClick={() => setDetailOpen(false)}
                  className="-ml-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span>{gt`Hide error details`}</span>
                  <ChevronDownIcon className="size-3.5 rotate-180" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => copyToClipboard(trimmedDetail)}
                  className="-mr-1.5 inline-flex cursor-pointer items-center rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {isCopied ? gt`Copied` : gt`Copy`}
                </button>
              </div>
              <pre className="m-0 max-h-40 overflow-auto rounded-lg border border-border bg-background px-2.5 py-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                {trimmedDetail}
              </pre>
            </div>
            {actionButtons}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 pl-9.5">
            {hasDetail ? (
              <button
                type="button"
                aria-expanded={false}
                onClick={() => setDetailOpen(true)}
                className="-ml-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span>{gt`View error details`}</span>
                <ChevronDownIcon className="size-3.5" aria-hidden />
              </button>
            ) : (
              <span />
            )}
            {actionButtons}
          </div>
        )
      ) : null}
    </div>
  );
}
