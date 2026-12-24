/**
 * [INPUT]: Codex onboarding state props from CodexSetupSection, AgentSetupDialogParts, ChatGptConnectionButton, Dialog primitives, ManagedControl.
 * [OUTPUT]: OnboardingCodexChoiceDialog, OnboardingCodexInstallDialog, OnboardingCodexWaitingDialog, OnboardingCodexErrorDialog, OnboardingCodexStatusDialog — Scheme A standard dialog views for Codex setup.
 * [POS]: apps/web/src/bottega/onboarding's Codex presentation so inherited CodexSetupSection stays minimal while matching Settings dialogs.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { CircleAlertIcon, ExternalLinkIcon, TerminalIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { ManagedControl } from "../../components/ManagedPolicy";
import { ChatGptConnectionButton } from "../../components/settings/ChatGptConnectionButton";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { DialogAction, DialogFooter, DialogPanel } from "../../components/ui/dialog";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import {
  AgentDialogHeader,
  AgentSetupInfoCard,
  AgentSetupProgress,
  AgentWaitingAuthCard,
} from "./AgentSetupDialogParts";

const CODEX_DRIVER = ProviderDriverKind.make("codex");

export function OnboardingCodexStatusDialog({
  title,
  description,
  statusTitle,
  statusBadge,
  statusDescription,
}: {
  readonly title: string;
  readonly description: ReactNode;
  readonly statusTitle: ReactNode;
  readonly statusBadge?: ReactNode;
  readonly statusDescription: ReactNode;
}) {
  return (
    <>
      <AgentDialogHeader
        driver={CODEX_DRIVER}
        agent="Codex"
        title={title}
        description={description}
      />
      <DialogPanel>
        <AgentSetupInfoCard
          title={statusTitle}
          badge={statusBadge}
          description={statusDescription}
        />
      </DialogPanel>
    </>
  );
}

export function OnboardingCodexChoiceDialog({
  title,
  description,
  chatGptLabel,
  chatGptDescription,
  chatGptDisabled,
  chatGptDenial,
  allowExistingCli,
  existingCliLabel,
  existingCliDescription,
  existingCliDisabled,
  secondaryAction,
  error,
  onSelectChatGpt,
  onSelectExistingCli,
}: {
  readonly title: string;
  readonly description: ReactNode;
  readonly chatGptLabel: ReactNode;
  readonly chatGptDescription: ReactNode;
  readonly chatGptDisabled: boolean;
  readonly chatGptDenial?: string | undefined;
  readonly allowExistingCli: boolean;
  readonly existingCliLabel: ReactNode;
  readonly existingCliDescription: ReactNode;
  readonly existingCliDisabled: boolean;
  readonly secondaryAction?: ReactNode;
  readonly error?: string | null | undefined;
  readonly onSelectChatGpt: () => void;
  readonly onSelectExistingCli: () => void;
}) {
  const gt = useGT();
  const [choice, setChoice] = useState<"managed" | "existing">(() =>
    chatGptDenial && allowExistingCli ? "existing" : "managed",
  );
  const selected = allowExistingCli ? choice : "managed";

  return (
    <>
      <AgentDialogHeader
        driver={CODEX_DRIVER}
        agent="Codex"
        title={title}
        description={description}
      />
      <DialogPanel>
        {allowExistingCli ? (
          <div className="grid gap-2" role="radiogroup" aria-label={gt`Codex setup method`}>
            <ManagedControl reason={chatGptDenial}>
              <button
                type="button"
                role="radio"
                aria-checked={selected === "managed"}
                disabled={Boolean(chatGptDenial)}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-60",
                  selected === "managed"
                    ? "border-primary bg-primary/4"
                    : "border-border/70 bg-background hover:bg-muted/40",
                )}
                onClick={() => setChoice("managed")}
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2",
                    selected === "managed" ? "border-primary" : "border-input",
                  )}
                >
                  {selected === "managed" ? (
                    <span className="size-2 rounded-full bg-primary" />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">{chatGptLabel}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {chatGptDescription}
                  </span>
                </span>
              </button>
            </ManagedControl>
            <button
              type="button"
              role="radio"
              aria-checked={selected === "existing"}
              disabled={existingCliDisabled}
              className={cn(
                "flex w-full cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-60",
                selected === "existing"
                  ? "border-primary bg-primary/4"
                  : "border-border/70 bg-background hover:bg-muted/40",
              )}
              onClick={() => setChoice("existing")}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2",
                  selected === "existing" ? "border-primary" : "border-input",
                )}
              >
                {selected === "existing" ? (
                  <span className="size-2 rounded-full bg-primary" />
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">
                  {existingCliLabel}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {existingCliDescription}
                </span>
              </span>
            </button>
          </div>
        ) : (
          <AgentSetupInfoCard title={chatGptLabel} description={chatGptDescription} />
        )}
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter className={secondaryAction ? "sm:justify-start" : undefined}>
        {secondaryAction}
        {secondaryAction ? <span className="flex-1" /> : null}
        {selected === "existing" && allowExistingCli ? (
          <DialogAction disabled={existingCliDisabled} onClick={onSelectExistingCli}>
            <TerminalIcon className="size-3.5" />
            {existingCliLabel}
          </DialogAction>
        ) : (
          <ManagedControl reason={chatGptDenial}>
            <ChatGptConnectionButton
              data-slot="dialog-action"
              disabled={chatGptDisabled}
              onClick={onSelectChatGpt}
            >
              {chatGptLabel}
            </ChatGptConnectionButton>
          </ManagedControl>
        )}
      </DialogFooter>
    </>
  );
}

export function OnboardingCodexInstallDialog({
  title,
  label,
  detail,
  downloadedBytes,
  totalBytes,
  canCancel,
  cancelDisabled,
  onCancel,
}: {
  readonly title: string;
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly downloadedBytes?: number | undefined;
  readonly totalBytes?: number | undefined;
  readonly canCancel: boolean;
  readonly cancelDisabled: boolean;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  return (
    <>
      <AgentDialogHeader
        driver={CODEX_DRIVER}
        agent="Codex"
        title={title}
        description={gt`Bottega downloads and manages Codex on this computer, then signs in with ChatGPT.`}
      />
      <DialogPanel>
        <AgentSetupProgress
          label={label}
          detail={detail}
          value={downloadedBytes}
          max={totalBytes}
          ariaLabel={gt`Codex download`}
          note={gt`Keep Bottega open while installing. Sign-in starts right after.`}
        />
      </DialogPanel>
      {canCancel ? (
        <DialogFooter>
          <Button variant="outline" disabled={cancelDisabled} onClick={onCancel}>
            <T>Cancel installation</T>
          </Button>
        </DialogFooter>
      ) : null}
    </>
  );
}

export function OnboardingCodexWaitingDialog({
  title,
  statusTitle,
  statusDescription,
  url,
  callbackValue,
  callbackDisabled,
  defaultTroubleshootingOpen,
  onCallbackChange,
  onCallbackSubmit,
  onCopyLink,
  linkCopied,
  onOpenExternal,
  handoffUrl,
  showCancel,
  cancelDisabled,
  onCancel,
  actionButton,
  error,
}: {
  readonly title: string;
  readonly statusTitle: ReactNode;
  readonly statusDescription: ReactNode;
  readonly url?: string | null | undefined;
  readonly callbackValue?: string | undefined;
  readonly callbackDisabled?: boolean | undefined;
  readonly defaultTroubleshootingOpen?: boolean | undefined;
  readonly onCallbackChange?: ((value: string) => void) | undefined;
  readonly onCallbackSubmit?: ((event: FormEvent<HTMLFormElement>) => void) | undefined;
  readonly onCopyLink?: (() => void) | undefined;
  readonly linkCopied?: boolean | undefined;
  readonly onOpenExternal?: (() => void) | undefined;
  readonly handoffUrl?: string | null | undefined;
  readonly showCancel: boolean;
  readonly cancelDisabled: boolean;
  readonly onCancel: () => void;
  readonly actionButton?: ReactNode;
  readonly error?: string | null | undefined;
}) {
  const gt = useGT();
  return (
    <>
      <AgentDialogHeader
        driver={CODEX_DRIVER}
        agent="Codex"
        title={title}
        description={gt`Complete sign-in with ChatGPT in your browser.`}
      />
      <DialogPanel>
        <AgentWaitingAuthCard
          statusTitle={statusTitle}
          statusDescription={statusDescription}
          defaultTroubleshootingOpen={defaultTroubleshootingOpen}
          copyLink={
            url && onCopyLink
              ? {
                  onCopy: onCopyLink,
                  isCopied: Boolean(linkCopied),
                  disabled: callbackDisabled,
                }
              : null
          }
          callback={
            url && onCallbackChange && onCallbackSubmit
              ? {
                  inputType: "password",
                  ariaLabel: gt`ChatGPT sign-in redirect URL`,
                  value: callbackValue ?? "",
                  disabled: callbackDisabled,
                  onChange: onCallbackChange,
                  onSubmit: onCallbackSubmit,
                }
              : null
          }
          extraTroubleshooting={
            onOpenExternal || handoffUrl ? (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {onOpenExternal ? (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    className="-ml-2"
                    onClick={onOpenExternal}
                  >
                    <T>Try sign-in in your browser</T>
                    <ExternalLinkIcon className="size-3.5" />
                  </Button>
                ) : null}
                {handoffUrl ? (
                  <Button size="xs" variant="outline" render={<a href={handoffUrl} />}>
                    <T>Use Bottega desktop for automatic return</T>
                  </Button>
                ) : null}
              </div>
            ) : null
          }
        />
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter className="sm:justify-start">
        {showCancel ? (
          <Button
            variant="ghost-muted"
            className="-ml-3"
            disabled={cancelDisabled}
            onClick={onCancel}
          >
            <T>Cancel sign-in</T>
          </Button>
        ) : null}
        <span className="flex-1" />
        {actionButton}
      </DialogFooter>
    </>
  );
}

export function OnboardingCodexErrorDialog({
  title,
  errorTitle,
  error,
  retryLabel,
  retryDisabled,
  onRetry,
}: {
  readonly title: string;
  readonly errorTitle: string;
  readonly error: string;
  readonly retryLabel: ReactNode;
  readonly retryDisabled: boolean;
  readonly onRetry: () => void;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <>
      <AgentDialogHeader
        driver={CODEX_DRIVER}
        agent="Codex"
        title={title}
        description={gt`Codex setup didn't finish. Check your network or account and try again.`}
      />
      <DialogPanel>
        <Alert variant="error">
          <CircleAlertIcon />
          <AlertTitle>{errorTitle}</AlertTitle>
          <AlertDescription>
            <code className="font-mono text-xs break-words whitespace-pre-wrap">{error}</code>
          </AlertDescription>
        </Alert>
      </DialogPanel>
      <DialogFooter className="sm:justify-start">
        <Button variant="ghost-muted" className="-ml-3" onClick={() => copyToClipboard(error)}>
          {isCopied ? gt`Copied` : gt`Copy error`}
        </Button>
        <span className="flex-1" />
        <ChatGptConnectionButton
          data-slot="dialog-action"
          disabled={retryDisabled}
          onClick={onRetry}
        >
          {retryLabel}
        </ChatGptConnectionButton>
      </DialogFooter>
    </>
  );
}
