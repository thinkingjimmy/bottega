/**
 * [INPUT]: DeviceServiceState, deviceEnvironment commands, useHandleNewThread, Wizard primitives, and deviceSetup.logic.
 * [OUTPUT]: BottegaDeviceSetup — streamlined mode-selection, empty-environment, progress, and failure-recovery dialog.
 * [POS]: Bottega's redesigned device setup dialog invoked by apps/web/src/components/device/DeviceSetup.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useAtomMount } from "@effect/atom-react";
import { useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  RefreshCwIcon,
  SmartphoneIcon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { WizardFooter, WizardHeader, WizardPanel } from "~/components/ui/wizard";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { cn } from "~/lib/utils";
import { deviceEnvironment, deviceHostProbeAtom, NO_DEVICE_PROBE_ATOM } from "~/state/device";
import { readProjects } from "~/state/entities";
import { formatEnvironmentQueryError } from "~/state/query";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  buildDeviceSetupFixPrompt,
  deviceSetupReadiness,
  extractDeviceSetupError,
  hasNoAvailableSimulators,
  resolveDeviceSetupProjectRef,
  resolveDeviceSetupScreen,
  type DeviceControlMode,
  type DeviceSetupError,
  type DeviceSetupPendingAction,
} from "./deviceSetup.logic";

export interface BottegaDeviceSetupProps {
  readonly environmentId: EnvironmentId;
  readonly state: DeviceServiceState;
  readonly onComplete?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
}

export function BottegaDeviceSetup(props: BottegaDeviceSetupProps) {
  const gt = useGT();
  const m = useMessages();
  const canConfigure = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const configure = useAtomCommand(deviceEnvironment.configure, { reportFailure: false });
  const list = useAtomCommand(deviceEnvironment.list, { reportFailure: false });
  const { activeThread, activeDraftThread, defaultProjectRef, handleNewThread } =
    useHandleNewThread();
  const { copyToClipboard, isCopied } = useCopyToClipboard();

  const [mode, setMode] = useState<DeviceControlMode>("agent");
  const [pending, setPending] = useState<DeviceSetupPendingAction>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState(false);
  const [stillMissing, setStillMissing] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const enabled = props.state.hostStatus !== "disabled";
  const { busy } = deviceSetupReadiness(props.state);

  useAtomMount(enabled ? deviceHostProbeAtom(props.environmentId) : NO_DEVICE_PROBE_ATOM);

  const error = extractDeviceSetupError(props.state, {
    commandError,
    requestedAgentAccess: mode === "agent",
  });
  const screen = resolveDeviceSetupScreen({
    state: props.state,
    busy,
    pending,
    error,
    dismissedError,
  });

  const resolveTargetProject = (): ScopedProjectRef | null =>
    resolveDeviceSetupProjectRef({
      environmentId: props.environmentId,
      activeThreadProject: activeThread
        ? { environmentId: activeThread.environmentId, projectId: activeThread.projectId }
        : null,
      activeDraftProject: activeDraftThread
        ? {
            environmentId: activeDraftThread.environmentId,
            projectId: activeDraftThread.projectId,
          }
        : null,
      defaultProjectRef,
      projects: readProjects(),
    });

  const canOpenAgentDraft = resolveTargetProject() !== null;

  const completeIfReady = async (
    nextState: DeviceServiceState,
    selectedMode: DeviceControlMode,
  ) => {
    const nextError = extractDeviceSetupError(nextState, {
      commandError: null,
      requestedAgentAccess: selectedMode === "agent",
    });
    if (nextError !== null || !deviceSetupReadiness(nextState).ready) {
      setPending(null);
      return;
    }
    const completed = await configure({
      environmentId: props.environmentId,
      input: { onboardingCompleted: true },
    });
    setPending(null);
    if (completed._tag === "Failure") {
      setCommandError(formatEnvironmentQueryError(completed.cause, m));
      return;
    }
    props.onComplete?.();
  };

  const enableWithMode = async (
    selectedMode: DeviceControlMode,
    action: "enable" | "retry" = "enable",
  ) => {
    if (!readEnvironmentScope(props.environmentId, AuthSettingsWriteScope)) return;
    setCommandError(null);
    setDismissedError(false);
    setDetailOpen(false);
    setPending(action);
    const result = await configure({
      environmentId: props.environmentId,
      input: {
        enabled: true,
        agentAccessEnabled: selectedMode === "agent",
      },
    });
    if (result._tag === "Failure") {
      setCommandError(formatEnvironmentQueryError(result.cause, m));
      setPending(null);
      return;
    }
    await completeIfReady(result.value, selectedMode);
  };

  const recheckEmpty = async () => {
    setStillMissing(false);
    setCommandError(null);
    setPending("recheck");
    const result = await list({
      environmentId: props.environmentId,
      input: props.state.hostStatus === "disabled" ? { inspectOnly: true } : {},
    });
    setPending(null);
    if (result._tag === "Failure" || hasNoAvailableSimulators(result.value)) {
      setStillMissing(true);
    }
  };

  const recheckError = async () => {
    if (error?.hostId && props.state.supportsHostRetry && props.state.hostStatus !== "disabled") {
      setCommandError(null);
      setDismissedError(false);
      setDetailOpen(false);
      setPending("retry");
      const result = await list({
        environmentId: props.environmentId,
        input: { retryHostId: error.hostId },
      });
      if (result._tag === "Failure") {
        setCommandError(formatEnvironmentQueryError(result.cause, m));
        setPending(null);
        return;
      }
      await completeIfReady(result.value, mode);
      return;
    }
    await enableWithMode(mode, "retry");
  };

  const openAgentDraft = (prompt: string) => {
    const projectRef = resolveTargetProject();
    if (!projectRef) return;
    props.onDismiss?.();
    void handleNewThread(projectRef, { prompt });
  };

  const launchInstallThread = () => {
    openAgentDraft(
      gt`Check my system environment, install and configure an iOS Simulator or Android Emulator, and verify Bottega can detect it.`,
    );
  };

  const launchFixThread = (currentError: DeviceSetupError) => {
    const promptLead =
      currentError.kind === "remote" && currentError.hostLabel
        ? gt`Bottega could not connect to the remote device host ${{ host: currentError.hostLabel }}. Help me diagnose and fix the connection error below:`
        : currentError.kind === "agent"
          ? gt`Bottega failed to install or start the agent device tools. Help me diagnose and fix the error below:`
          : gt`Bottega failed to start the local device service. Help me diagnose and fix the error below:`;
    openAgentDraft(
      buildDeviceSetupFixPrompt({
        promptLead,
        detail: currentError.detail,
      }),
    );
  };

  if (screen === "no-tools") {
    return (
      <>
        <WizardHeader
          title={gt`No simulators detected`}
          description={gt`Let an agent install and set one up for you, or install either tool manually and check again.`}
        />
        <WizardPanel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PlatformGuideCard
              platform={gt`iOS Simulator`}
              contextLabel="macOS"
              description={gt`Install Xcode, then download an iOS Simulator runtime in Xcode Settings → Components.`}
            />
            <PlatformGuideCard
              platform={gt`Android Emulator`}
              contextLabel={gt`Emulator or phone`}
              description={gt`Create a virtual device in Android Studio → Device Manager, or connect a phone with USB debugging on.`}
            />
          </div>
          {stillMissing && pending !== "recheck" ? (
            <p role="status" className="text-xs leading-relaxed text-warning-foreground">
              {gt`Still no simulator tools detected. Ask an agent to install them, or check again after installing.`}
            </p>
          ) : null}
        </WizardPanel>
        <WizardFooter>
          <Button
            variant="outline"
            disabled={pending === "recheck"}
            onClick={() => void recheckEmpty()}
          >
            <RefreshCwIcon
              className={cn("size-3.5", pending === "recheck" && "animate-spin")}
              aria-hidden
            />
            {pending === "recheck" ? gt`Checking…` : gt`Check again`}
          </Button>
          <Button
            disabled={pending === "recheck" || !canOpenAgentDraft}
            onClick={launchInstallThread}
          >
            <BotIcon className="size-3.5" aria-hidden />
            {gt`Ask agent to install`}
          </Button>
        </WizardFooter>
      </>
    );
  }

  if (screen === "error" && error !== null) {
    const errorTitle =
      error.kind === "remote" && error.hostLabel
        ? gt`Couldn't connect to ${{ host: error.hostLabel }}`
        : error.kind === "agent"
          ? gt`Agent device tools failed to install`
          : gt`Couldn't start local device service`;
    const errorGuidance =
      error.kind === "remote"
        ? gt`Check that the remote host is online and reachable, then check again or ask an agent to help fix it.`
        : error.kind === "agent"
          ? gt`Your preference is saved. Check again, ask an agent to fix it, or go back to switch to manual preview.`
          : gt`Something went wrong while preparing the local component. Your preference is saved. Check again or ask an agent to help fix it.`;

    return (
      <>
        <WizardHeader
          title={gt`Set up simulators`}
          description={gt`Setup ran into an issue. Resolve it below to continue.`}
        />
        <WizardPanel>
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4.5 dark:border-destructive/30 dark:bg-destructive/10"
          >
            <div className="flex items-start gap-3">
              <div className="flex size-8.5 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                <CircleAlertIcon className="size-4" aria-hidden />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold tracking-tight text-foreground">{errorTitle}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{errorGuidance}</p>
              </div>
            </div>

            {error.detail ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    aria-expanded={detailOpen}
                    onClick={() => setDetailOpen((current) => !current)}
                    className="-mx-1.5 -my-1 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span>{detailOpen ? gt`Hide error details` : gt`View error details`}</span>
                    <ChevronDownIcon
                      className={cn(
                        "size-3.5 transition-transform duration-150",
                        detailOpen && "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>
                  {detailOpen ? (
                    <button
                      type="button"
                      onClick={() => copyToClipboard(error.detail ?? "")}
                      className="-mx-1.5 -my-1 inline-flex cursor-pointer items-center rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      {isCopied ? gt`Copied` : gt`Copy`}
                    </button>
                  ) : null}
                </div>
                {detailOpen ? (
                  <pre className="m-0 max-h-36 overflow-auto rounded-lg border border-border/70 bg-background px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                    {error.detail}
                  </pre>
                ) : null}
              </div>
            ) : null}
          </div>
        </WizardPanel>
        <WizardFooter
          leading={
            <Button
              variant="outline"
              onClick={() => {
                setCommandError(null);
                setDismissedError(true);
                setDetailOpen(false);
              }}
            >
              {gt`Back`}
            </Button>
          }
        >
          <Button variant="outline" disabled={!canConfigure} onClick={() => void recheckError()}>
            <RefreshCwIcon className="size-3.5" aria-hidden />
            {gt`Check again`}
          </Button>
          <Button disabled={!canOpenAgentDraft} onClick={() => launchFixThread(error)}>
            <BotIcon className="size-3.5" aria-hidden />
            {gt`Ask agent to fix`}
          </Button>
        </WizardFooter>
      </>
    );
  }

  if (screen === "progress") {
    const progressHeading =
      props.state.hostStatus === "installing"
        ? gt`Installing local device service…`
        : props.state.hostStatus === "starting"
          ? gt`Starting local device service…`
          : mode === "agent"
            ? gt`Enabling device service and agent tools…`
            : gt`Starting local device service…`;

    return (
      <>
        <WizardHeader
          title={gt`Set up simulators`}
          description={gt`Preparing your simulator environment.`}
        />
        <WizardPanel>
          <div role="status" className="flex flex-col gap-3 rounded-2xl bg-muted/60 p-4.5">
            <div className="flex items-center gap-2.5">
              <Spinner size="sm" />
              <span className="text-sm font-semibold text-foreground">{progressHeading}</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {gt`Everything runs locally in this environment and usually takes a few seconds.`}
            </p>
            <div className="h-1 w-full overflow-hidden rounded-full bg-border/80">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-foreground/80" />
            </div>
          </div>
        </WizardPanel>
        <WizardFooter>
          <Button disabled>
            <Spinner size="xs" />
            {gt`Setting up…`}
          </Button>
        </WizardFooter>
      </>
    );
  }

  return (
    <>
      <WizardHeader
        title={gt`Set up simulators`}
        description={gt`Choose how you want to use simulators. You can change permissions anytime in Settings.`}
      />
      <WizardPanel>
        <div
          role="radiogroup"
          aria-label={gt`Choose how to use simulators`}
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
          onKeyDown={(event) => {
            if (
              event.key === "ArrowLeft" ||
              event.key === "ArrowRight" ||
              event.key === "ArrowUp" ||
              event.key === "ArrowDown"
            ) {
              event.preventDefault();
              setMode((current) => (current === "agent" ? "manual" : "agent"));
            }
          }}
        >
          <ModeChoiceCard
            selected={mode === "agent"}
            title={gt`With agents`}
            description={gt`Both you and agents can boot, tap, and screenshot apps. Required tools install automatically.`}
            agentTag={gt`Agent`}
            visual="agent"
            onSelect={() => setMode("agent")}
          />
          <ModeChoiceCard
            selected={mode === "manual"}
            title={gt`Manual preview only`}
            description={gt`Only you control simulators in the panel. Agents cannot view screens or interact with devices.`}
            agentTag={gt`Agent`}
            visual="manual"
            onSelect={() => setMode("manual")}
          />
        </div>
      </WizardPanel>
      <WizardFooter>
        <Button disabled={!canConfigure} onClick={() => void enableWithMode(mode, "enable")}>
          {mode === "agent" ? gt`Enable with agents` : gt`Enable manual preview`}
        </Button>
      </WizardFooter>
    </>
  );
}

function ModeChoiceCard(props: {
  readonly selected: boolean;
  readonly title: string;
  readonly description: string;
  readonly agentTag: string;
  readonly visual: DeviceControlMode;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      onClick={props.onSelect}
      className={cn(
        "group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border text-left outline-none transition-[border-color,background-color,box-shadow,transform] duration-150 ease-out active:scale-99 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        props.selected
          ? "border-foreground bg-background shadow-md ring-1 ring-inset ring-foreground/80 dark:bg-card"
          : "border-border/60 bg-muted/65 hover:bg-muted dark:bg-muted/40 dark:hover:bg-muted/60",
      )}
    >
      <div
        className={cn(
          "relative flex h-28 w-full items-center justify-center",
          props.selected &&
            "bg-linear-to-b from-foreground/5 to-transparent dark:from-foreground/10",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "absolute top-3 right-3 flex size-5 items-center justify-center rounded-full border transition-colors duration-150",
            props.selected
              ? "border-foreground bg-foreground text-background"
              : "border-border bg-transparent",
          )}
        >
          {props.selected ? <CheckIcon className="size-3" strokeWidth={2.75} /> : null}
        </span>

        <div
          aria-hidden
          className={cn(
            "relative h-21 w-36 transition-opacity duration-150",
            props.selected ? "opacity-100" : "opacity-70 group-hover:opacity-85",
          )}
        >
          {props.visual === "agent" ? (
            <>
              <div className="absolute top-1.5 left-5 flex h-20 w-14 flex-col gap-1 rounded-xl border border-border/80 bg-background p-1.5 shadow-sm dark:bg-popover">
                <div className="mx-auto mb-0.5 h-0.5 w-3.5 rounded-full bg-border" />
                <div className="h-5 rounded-sm bg-muted" />
                <div className="h-1 w-2/3 rounded-full bg-border" />
                <div className="mt-auto h-3.5 rounded-sm bg-foreground" />
              </div>
              <div className="absolute top-7 right-2.5 inline-flex h-7 items-center gap-1 rounded-full bg-foreground px-2.5 text-2xs font-medium tracking-tight text-background shadow-md">
                <BotIcon className="size-3" />
                <span>{props.agentTag}</span>
              </div>
              <div className="absolute top-15 left-15 flex size-3 items-center justify-center rounded-full bg-success/20">
                <div className="size-1.5 rounded-full bg-success" />
              </div>
            </>
          ) : (
            <>
              <div className="absolute top-1.5 left-11 flex h-20 w-14 flex-col gap-1 rounded-xl border border-border/80 bg-background p-1.5 shadow-sm dark:bg-popover">
                <div className="mx-auto mb-0.5 h-0.5 w-3.5 rounded-full bg-border" />
                <div className="h-5 rounded-sm bg-muted" />
                <div className="h-1 w-2/3 rounded-full bg-border" />
                <div className="mt-auto h-3.5 rounded-sm bg-muted" />
              </div>
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                className="absolute top-12 left-20 drop-shadow-xs"
              >
                <path
                  d="M5.5 3.5L18.5 11.5L12.2 13L9.8 19.2L5.5 3.5Z"
                  className="fill-foreground stroke-background"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1 px-4.5 pt-1 pb-4.5">
        <span className="text-sm font-semibold tracking-tight text-foreground">{props.title}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">{props.description}</span>
      </div>
    </button>
  );
}

function PlatformGuideCard(props: {
  readonly platform: string;
  readonly contextLabel: string;
  readonly description: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-muted/60 p-4.5 dark:bg-muted/40">
      <div className="flex items-center justify-between gap-2">
        <div className="flex size-9 items-center justify-center rounded-lg border border-border/70 bg-background text-foreground">
          <SmartphoneIcon className="size-4.5" aria-hidden />
        </div>
        <span className="text-xs text-muted-foreground">{props.contextLabel}</span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold tracking-tight text-foreground">
          {props.platform}
        </span>
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">{props.description}</p>
      </div>
    </div>
  );
}
