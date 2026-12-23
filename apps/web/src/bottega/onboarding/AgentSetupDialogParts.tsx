/**
 * [INPUT]: ProviderInstanceIcon, shared Dialog/Button/Input/Spinner primitives, Lucide icons, gt-react.
 * [OUTPUT]: Shared Scheme A slots for onboarding setup dialogs: AgentDialogHeader, AgentSetupInfoCard, AgentSetupProgress, and AgentWaitingAuthCard.
 * [POS]: apps/web/src/bottega/onboarding's shared visual primitives used by AgentSetupDialog, GuidedAgentSetup, and Codex onboarding.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { CheckIcon, ChevronRightIcon, CopyIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { Button } from "../../components/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { cn } from "../../lib/utils";

export function AgentDialogHeader({
  driver,
  agent,
  title,
  description,
  surface = "dialog",
}: {
  readonly driver: ProviderDriverKind;
  readonly agent: string;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly surface?: "dialog" | "inline";
}) {
  const iconBadge = (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/40"
    >
      <ProviderInstanceIcon driverKind={driver} displayName={agent} iconClassName="size-[18px]" />
    </span>
  );

  if (surface === "inline") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          {iconBadge}
          <h2 className="wrap-anywhere text-xl font-semibold leading-snug text-foreground">
            {title}
          </h2>
        </div>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
    );
  }

  return (
    <DialogHeader>
      <div className="flex items-center gap-2.5 pe-8">
        {iconBadge}
        <DialogTitle>{title}</DialogTitle>
      </div>
      {description ? <DialogDescription>{description}</DialogDescription> : null}
    </DialogHeader>
  );
}

export function AgentSetupInfoCard({
  title,
  badge,
  description,
  children,
  className,
}: {
  readonly title: ReactNode;
  readonly badge?: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "space-y-1.5 rounded-xl border border-border/70 bg-muted/35 px-3.5 py-3",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {badge ? <div className="shrink-0">{badge}</div> : null}
      </div>
      {description ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      {children}
    </div>
  );
}

export function AgentSetupProgress({
  label,
  detail,
  value,
  max,
  ariaLabel,
  note,
}: {
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly value?: number | undefined;
  readonly max?: number | undefined;
  readonly ariaLabel: string;
  readonly note?: ReactNode;
}) {
  const determinate = value !== undefined && max !== undefined && Number.isFinite(max) && max > 0;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3 text-xs">
        <p role="status" className="font-medium text-foreground">
          {label}
        </p>
        {detail ? (
          <span className="shrink-0 text-muted-foreground tabular-nums">{detail}</span>
        ) : null}
      </div>
      {determinate ? (
        <progress
          aria-label={ariaLabel}
          className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted forced-colors:border [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary forced-colors:[&::-moz-progress-bar]:bg-[Highlight] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary forced-colors:[&::-webkit-progress-value]:bg-[Highlight]"
          value={value}
          max={max}
        />
      ) : (
        <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full w-2/5 animate-bottega-indeterminate rounded-full bg-primary/78 motion-reduce:animate-none" />
        </div>
      )}
      {note ? <p className="text-xs leading-relaxed text-muted-foreground">{note}</p> : null}
    </div>
  );
}

export interface AgentWaitingCopyLink {
  readonly onCopy: () => void;
  readonly isCopied: boolean;
  readonly disabled?: boolean | undefined;
}

export interface AgentWaitingCallbackForm {
  readonly inputId?: string | undefined;
  readonly inputType?: "url" | "password" | undefined;
  readonly ariaLabel: string;
  readonly value: string;
  readonly disabled?: boolean | undefined;
  readonly onChange: (value: string) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function AgentWaitingAuthCard({
  statusTitle,
  statusDescription,
  copyLink,
  callback,
  defaultTroubleshootingOpen = false,
  extraTroubleshooting,
  children,
}: {
  readonly statusTitle: ReactNode;
  readonly statusDescription: ReactNode;
  readonly copyLink?: AgentWaitingCopyLink | null | undefined;
  readonly callback?: AgentWaitingCallbackForm | null | undefined;
  readonly defaultTroubleshootingOpen?: boolean | undefined;
  readonly extraTroubleshooting?: ReactNode;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const bayId = useId();
  const [open, setOpen] = useState(defaultTroubleshootingOpen);
  const hasTroubleshooting = Boolean(copyLink || callback || extraTroubleshooting);

  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-muted/35 p-3.5">
      <div className="flex flex-col items-start gap-1">
        <div
          role="status"
          className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
        >
          <Spinner className="size-3.5" />
          <span>{statusTitle}</span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{statusDescription}</p>
        {children}
        {hasTroubleshooting ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bayId}
            className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-sm py-0.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onClick={() => setOpen((current) => !current)}
          >
            <span>{gt`Having trouble?`}</span>
            <ChevronRightIcon
              aria-hidden
              className={cn("size-3.5 transition-transform", open && "rotate-90")}
            />
          </button>
        ) : null}
      </div>

      {hasTroubleshooting && open ? (
        <div id={bayId} className="space-y-3 border-t border-border/60 pt-3">
          {copyLink ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-medium text-foreground">
                  <T>Sign-in page didn't open</T>
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <T>Copy the sign-in link and open it in any browser.</T>
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={copyLink.disabled}
                onClick={copyLink.onCopy}
              >
                {copyLink.isCopied ? (
                  <CheckIcon className="size-3.5" />
                ) : (
                  <CopyIcon className="size-3.5" />
                )}
                {copyLink.isCopied ? gt`Copied` : gt`Copy sign-in link`}
              </Button>
            </div>
          ) : null}

          {copyLink && (callback || extraTroubleshooting) ? (
            <div aria-hidden className="h-px bg-border/60" />
          ) : null}

          {callback ? (
            <form className="space-y-2" onSubmit={callback.onSubmit}>
              <div className="space-y-0.5">
                <label
                  htmlFor={callback.inputId}
                  className="block text-xs font-medium text-foreground"
                >
                  <T>Signed in, but didn't return to Bottega</T>
                </label>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <T>Paste the full URL from the final localhost page below:</T>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <Input
                    id={callback.inputId}
                    size="sm"
                    type={callback.inputType ?? "url"}
                    autoComplete="off"
                    aria-label={callback.ariaLabel}
                    placeholder="http://localhost:54321/callback?code=..."
                    value={callback.value}
                    maxLength={16_384}
                    disabled={callback.disabled}
                    onChange={(event) => callback.onChange(event.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  variant={callback.value.trim() ? "default" : "outline"}
                  disabled={callback.disabled || !callback.value.trim()}
                >
                  <T>Connect</T>
                </Button>
              </div>
            </form>
          ) : null}

          {extraTroubleshooting}
        </div>
      ) : null}
    </div>
  );
}
