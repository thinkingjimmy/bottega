/**
 * [INPUT]: Setup dialog state from ConnectOnboardingDialog, relay install store, and managed tunnel usage.
 * [OUTPUT]: Compact Bottega Connect setup dialog (448px) with a persistent 3-row checklist, single active indicator, inline relay download confirmation, and clean completion state.
 * [POS]: Bottega's presentation layer for post-sign-in Bottega Connect setup (replaces the wide upstream wizard).
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, CircleCheckIcon, CloudIcon, DownloadIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";

import { useManagedTunnelUsage } from "~/cloud/managedRelayState";
import {
  hostRelayClientInstallInline,
  respondToRelayClientInstallConfirmation,
} from "~/cloud/relayClientInstallDialog";
import type { T3ConnectAccountPageUrl } from "~/components/clerk/T3ConnectAccountPages";
import {
  RELAY_CLIENT_INSTALL_STEPS,
  useRelayClientInstallView,
} from "~/components/cloud/RelayClientInstallDialog";
import { TunnelLimitAlert } from "~/components/cloud/TunnelUsage";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import {
  type ConnectSetupStep,
  resolveConnectSetupPhase,
  resolveInstallStepProgress,
} from "./ConnectSetupDialog.logic";

/** While active, relay client install prompts and progress render inside the setup checklist instead of a second dialog. */
export function useRelayClientInstallInlineHost(active: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the install store's inline-host registration while the setup checklist is visible
  useEffect(() => (active ? hostRelayClientInstallInline() : undefined), [active]);
}

function ChecklistBadge({ state }: { readonly state: "done" | "todo" }) {
  if (state === "done") {
    return (
      <span
        aria-hidden
        className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
      >
        <CheckIcon className="size-2.5" strokeWidth={2.75} />
      </span>
    );
  }
  return <span aria-hidden className="mt-0.5 size-4 shrink-0 rounded-full border border-border" />;
}

function SetupToggleRow({
  title,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  readonly title: string;
  readonly description: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onCheckedChange: (enabled: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 px-3.5 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium leading-snug text-foreground">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

function SetupTunnelLimitAlert({
  onOpenAccountPage,
}: {
  readonly onOpenAccountPage: ((page: T3ConnectAccountPageUrl) => void) | null;
}) {
  const { upgrade } = useManagedTunnelUsage();
  return (
    <TunnelLimitAlert
      upgrade={upgrade}
      onLinkT3Chat={onOpenAccountPage ? () => onOpenAccountPage("t3-chat") : null}
      onManageTunnels={onOpenAccountPage ? () => onOpenAccountPage("t3-connect") : null}
    />
  );
}

export interface ConnectSetupDialogProps {
  readonly open: boolean;
  readonly step: ConnectSetupStep;
  readonly isApplying: boolean;
  readonly computerName: string | null;
  readonly accountLabel: string | null;
  readonly exposeEnvironment: boolean;
  readonly publishAgentActivity: boolean;
  /** Null when this session cannot change device approval policy. */
  readonly requireDeviceApproval: boolean | null;
  readonly requireDeviceApprovalLocked: boolean;
  readonly disabled: boolean;
  readonly operationError: string | null;
  readonly tunnelLimit: number | null;
  readonly portals?: ReactNode;
  readonly onOpenAccountPage: ((page: T3ConnectAccountPageUrl) => void) | null;
  readonly onExposeEnvironmentChange: (enabled: boolean) => void;
  readonly onPublishAgentActivityChange: (enabled: boolean) => void;
  readonly onRequireDeviceApprovalChange: (enabled: boolean) => void;
  readonly onTurnOn: () => void;
  readonly onDismiss: () => void;
}

export function ConnectSetupDialog({
  open,
  step,
  isApplying,
  computerName,
  accountLabel,
  exposeEnvironment,
  publishAgentActivity,
  requireDeviceApproval,
  requireDeviceApprovalLocked,
  disabled,
  operationError,
  tunnelLimit,
  portals,
  onOpenAccountPage,
  onExposeEnvironmentChange,
  onPublishAgentActivityChange,
  onRequireDeviceApprovalChange,
  onTurnOn,
  onDismiss,
}: ConnectSetupDialogProps) {
  const gt = useGT();
  const m = useMessages();
  const installView = useRelayClientInstallView();
  const phase = resolveConnectSetupPhase({
    step,
    isApplying,
    installStatus: installView.status,
  });

  const computer = computerName ?? gt`This computer`;
  const verifiedAccountText = accountLabel
    ? gt`Verified ${{ account: accountLabel }}`
    : gt`Account verified`;

  const headerTitle =
    phase === "configure"
      ? gt`Enable Bottega Connect`
      : phase === "done"
        ? gt`Bottega Connect is ready`
        : gt`Setting up Bottega Connect`;

  const headerDescription =
    phase === "configure"
      ? gt`Connect this computer so your other devices can reach it.`
      : phase === "done"
        ? exposeEnvironment
          ? gt`${{ computer }} is ready to reach from your other devices.`
          : gt`${{ computer }} is ready to send agent updates to your phone.`
        : gt`${{ computer }} will appear online once ready.`;

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) return;
    if (phase === "confirming") {
      respondToRelayClientInstallConfirmation(false);
    }
    onDismiss();
  }

  const installProgress =
    installView.status === "installing"
      ? resolveInstallStepProgress(installView.stage, RELAY_CLIENT_INSTALL_STEPS)
      : null;
  const activeStage =
    installView.status === "installing"
      ? RELAY_CLIENT_INSTALL_STEPS.find(({ stage }) => stage === installView.stage)
      : undefined;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-md" showCloseButton>
        <DialogHeader>
          <div className="flex items-start gap-3 pe-8">
            {phase === "done" ? (
              <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center text-foreground">
                <CircleCheckIcon aria-hidden className="size-6" strokeWidth={1.7} />
              </span>
            ) : (
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground">
                <CloudIcon aria-hidden className="size-4.5" />
              </span>
            )}
            <div className="min-w-0 space-y-1">
              <DialogTitle>{headerTitle}</DialogTitle>
              <DialogDescription>{headerDescription}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogPanel scrollFade={false}>
          {phase === "configure" ? (
            <div className="space-y-3">
              <div className="divide-y divide-border/60 rounded-xl border border-border/80 bg-card">
                <SetupToggleRow
                  title={gt`Allow remote access from other devices`}
                  description={gt`Reach this computer from your phone or another computer on any network.`}
                  checked={exposeEnvironment}
                  disabled={disabled}
                  onCheckedChange={onExposeEnvironmentChange}
                />
                <SetupToggleRow
                  title={gt`Send agent updates to your phone`}
                  description={gt`Get notified when an agent finishes or needs a reply.`}
                  checked={publishAgentActivity}
                  disabled={disabled}
                  onCheckedChange={onPublishAgentActivityChange}
                />
                {requireDeviceApproval !== null ? (
                  <SetupToggleRow
                    title={gt`Approve new devices`}
                    description={gt`New devices wait for your confirmation here before connecting.`}
                    checked={requireDeviceApproval}
                    disabled={disabled || requireDeviceApprovalLocked}
                    onCheckedChange={onRequireDeviceApprovalChange}
                  />
                ) : null}
              </div>
              {operationError ? (
                <p role="alert" className="text-xs text-destructive">
                  {operationError}
                </p>
              ) : null}
              {tunnelLimit !== null ? (
                <SetupTunnelLimitAlert onOpenAccountPage={onOpenAccountPage} />
              ) : null}
            </div>
          ) : phase === "done" ? (
            <ol className="grid gap-2.5 rounded-xl border border-border/70 bg-muted/20 px-3.5 py-3 text-sm">
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <ChecklistBadge state="done" />
                <span>{verifiedAccountText}</span>
              </li>
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <ChecklistBadge state="done" />
                <span>
                  {exposeEnvironment
                    ? gt`Local relay helper ready`
                    : gt`Notification preferences saved`}
                </span>
              </li>
              <li className="flex items-start gap-2.5 text-foreground">
                <ChecklistBadge state="done" />
                <span>
                  {exposeEnvironment
                    ? gt`${{ computer }} is online and reachable`
                    : gt`${{ computer }} is ready`}
                </span>
              </li>
            </ol>
          ) : (
            <ol className="grid gap-2.5 rounded-xl border border-border/70 px-3.5 py-3 text-sm">
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <ChecklistBadge state="done" />
                <span>{verifiedAccountText}</span>
              </li>
              <li className="flex items-start gap-2.5 font-medium text-foreground">
                <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center">
                  {phase === "preparing" ? (
                    <Spinner size="sm" />
                  ) : (
                    <DownloadIcon aria-hidden className="size-3.5 text-foreground" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p aria-live="polite">
                    {phase === "preparing"
                      ? exposeEnvironment
                        ? gt`Checking local relay helper…`
                        : gt`Saving notification preferences…`
                      : phase === "confirming"
                        ? gt`Install local relay helper`
                        : installProgress
                          ? gt`Installing relay helper (${{ step: installProgress.step }} of ${{ total: installProgress.total }})`
                          : gt`Installing relay helper`}
                  </p>
                  {phase === "confirming" && installView.status === "confirming" ? (
                    <div className="mt-2 space-y-1 rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 font-normal">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-foreground">
                          <T>Bottega Relay Helper</T>
                        </span>
                        <span className="font-mono text-muted-foreground">
                          v{installView.version}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        <T>One-time local download; stops automatically on sign-out.</T>
                      </p>
                    </div>
                  ) : null}
                  {phase === "installing" && installProgress ? (
                    <div className="mt-2 space-y-1.5 font-normal">
                      <progress
                        aria-label={gt`Relay client installation progress`}
                        className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
                        max={installProgress.total}
                        value={installProgress.step}
                      />
                      <p className="text-xs tabular-nums text-muted-foreground">
                        {activeStage
                          ? gt`${{ stage: m(activeStage.label) }} · ${{ percent: installProgress.percent }}%`
                          : gt`${{ percent: installProgress.percent }}%`}
                      </p>
                    </div>
                  ) : null}
                </div>
              </li>
              <li className="flex items-start gap-2.5 text-muted-foreground">
                <ChecklistBadge state="todo" />
                <span>
                  {exposeEnvironment
                    ? gt`Bring ${{ computer }} online`
                    : gt`Finish setting up ${{ computer }}`}
                </span>
              </li>
            </ol>
          )}
        </DialogPanel>

        <DialogFooter>
          {phase === "configure" ? (
            <>
              <Button variant="ghost" onClick={onDismiss}>
                <T>Later</T>
              </Button>
              <DialogAction
                disabled={disabled || (!exposeEnvironment && !publishAgentActivity)}
                onClick={onTurnOn}
              >
                <T>Turn on</T>
              </DialogAction>
            </>
          ) : phase === "confirming" ? (
            <>
              <Button
                variant="ghost"
                onClick={() => respondToRelayClientInstallConfirmation(false)}
              >
                <T>Cancel</T>
              </Button>
              <DialogAction onClick={() => respondToRelayClientInstallConfirmation(true)}>
                <T>Download and continue</T>
              </DialogAction>
            </>
          ) : phase === "done" ? (
            <DialogAction onClick={onDismiss}>
              <T>Done</T>
            </DialogAction>
          ) : (
            <Button size="sm" variant="outline" onClick={onDismiss}>
              <T>Continue in background</T>
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
      {/* Base UI renders Root children while closed, so this keeps the account page mounted. */}
      {portals}
    </Dialog>
  );
}
