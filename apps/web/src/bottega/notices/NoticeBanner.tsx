/**
 * [INPUT]: ui/button, the alert-glass utility, lucide icons, NoticeDetails, useCopyToClipboard.
 * [OUTPUT]: NoticeBanner — the one layout for banners above the timeline; NoticeCommand — a copyable command chip.
 * [POS]: apps/web/src/bottega/notices' banner frame. ProviderStatusBanner and ThreadErrorBanner fill it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { CheckIcon, CopyIcon, XIcon } from "lucide-react";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { Button } from "../../components/ui/button";
import { NoticeDetails } from "./NoticeDetails";
import type { NoticeTone } from "./providerNotice.logic";

// Tone colors only the icon and the border; the title and buttons look the same in every tone.
const TONE = {
  error: "border-error/32 [&_[data-slot=notice-icon]]:text-error",
  warning: "border-warning/40 [&_[data-slot=notice-icon]]:text-warning",
  info: "border-info/32 [&_[data-slot=notice-icon]]:text-info",
} as const satisfies Record<NoticeTone, string>;

/**
 * Icon, a one-line title, at most two lines of help, then one action and Dismiss. The action is
 * always an outline button, so every banner reads the same way.
 */
export function NoticeBanner({
  tone,
  icon,
  title,
  description,
  details,
  action,
  dismissLabel,
  onDismiss,
}: {
  readonly tone: NoticeTone;
  readonly icon: ReactNode;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly details?: string | null;
  readonly action?: ReactNode;
  readonly dismissLabel: string;
  readonly onDismiss?: () => void;
}) {
  return (
    <div className="pointer-events-auto mx-auto w-full max-w-[min(40rem,calc(100%-2rem))] pt-3">
      <div
        data-slot="notice-banner"
        data-variant={tone}
        role={tone === "error" ? "alert" : "status"}
        className={cn(
          "alert-glass flex min-h-14 items-center gap-3 rounded-xl border py-2.5 pr-2.5 pl-3.5 text-sm shadow-lg/5",
          TONE[tone],
        )}
      >
        {/* The icon sits on the title's line: centered with a one-line banner, at the top otherwise. */}
        <span
          data-slot="notice-icon"
          aria-hidden
          className={cn(
            "flex h-5 w-4 shrink-0 items-center [&>svg]:size-4",
            (description || details) && "self-start",
          )}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">{title}</p>
          {description || details ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {description}
              {details ? (
                <>
                  {description ? " " : null}
                  <NoticeDetails text={details} />
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        {action ? <div className="flex shrink-0 items-center">{action}</div> : null}
        {onDismiss ? (
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="shrink-0"
            aria-label={dismissLabel}
            onClick={onDismiss}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function NoticeCommand({ command }: { readonly command: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <span className="inline-flex items-center gap-0.5 align-baseline whitespace-nowrap">
      <code className="rounded bg-muted px-1 font-mono text-2xs text-foreground">{command}</code>
      <Button
        size="icon-micro"
        variant="ghost-muted"
        aria-label={gt("Copy {command}", { command })}
        onClick={() => copyToClipboard(command)}
      >
        {isCopied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </span>
  );
}
