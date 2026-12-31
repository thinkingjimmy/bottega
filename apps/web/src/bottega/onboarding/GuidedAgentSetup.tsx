/**
 * [INPUT]: Live ServerProvider, environment/platform/connection metadata, provider install/auth queries and commands, vendorInstallerNote, bottegaFeatures, guidedSetup.logic, providerAuthMethodLabel, providerSignIn, providerSignInRouting, and shared UI primitives.
 * [OUTPUT]: GuidedAgentSetup — composable, flat, step-less install and sign-in flow supporting both `dialog` (Welcome / Chat AgentSetupDialog) and `inline` (Settings ProviderSetupGate) surfaces.
 * [POS]: Unified Bottega agent setup experience for guided CLI providers across local and remote environments.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Option from "effect/Option";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { vendorInstallerNote } from "@t3tools/client-runtime/provider-install";
import { plaintextStorageQuestion } from "@t3tools/client-runtime/provider-sign-in";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentPlatformOs } from "@t3tools/contracts/environment";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type {
  ProviderAuthMethod,
  ProviderAuthRespondInput,
  ProviderAuthResponse,
  ProviderInstallState,
} from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { vendorCliInstallCommand } from "@t3tools/shared/vendorCliInstall";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  GlobeIcon,
  KeyRoundIcon,
  PackageIcon,
  ShieldCheckIcon,
  TerminalIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { isWebUrl } from "@t3tools/shared/url";
import { CommandBlock } from "../../components/CommandBlock";
import { ProviderAuthCredentialsForm } from "../../components/settings/ProviderAuthenticationSection";
import {
  isLocalConnection,
  readProviderAuthCallbackMode,
} from "../../components/settings/providerSignInRouting";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../components/ui/collapsible";
import { DialogAction, DialogFooter, DialogPanel } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../../components/ui/menu";
import { Spinner } from "../../components/ui/spinner";
import { useCopyToClipboard, writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { useStableCallback } from "../../hooks/useStableCallback";
import { ensureLocalApi } from "../../localApi";
import { cn } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { usePreparedConnection } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "~/textDirection";
import { CommandTerminal } from "../notices/CommandTerminal";
import { useRegisterDialogCloseHandler, type AgentSetupTerminal } from "./AgentSetupDialog";
import { AgentDialogHeader, AgentSetupProgress } from "./AgentSetupDialogParts";
import { resolveProviderAuthMethodName } from "./providerAuthMethodLabel";
import {
  isAuthRunning,
  isInstallRunning,
  ownInstallState,
  resolveGuidedPhase,
  resolveSignInView,
} from "./guidedSetup.logic";

const ProviderAuthTerminal = lazy(() => import("../../components/settings/ProviderAuthTerminal"));

export interface GuidedAgentSetupProps {
  readonly surface?: "dialog" | "inline";
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly agent: string;
  readonly provider: ServerProvider;
  readonly platformOs?: ExecutionEnvironmentPlatformOs | undefined;
  readonly readOnly?: boolean;
  /** Optional inline terminal fallback for CLI sign-in ("Sign in in terminal" in Other ways). */
  readonly terminal?: AgentSetupTerminal | undefined;
  /** Optional Codex switch to Bottega's built-in managed Codex. Return an error message on save failure. */
  readonly onSwitchToManagedCodex?: (() => Promise<string | null | void> | void) | undefined;
  /** Optional Antigravity switch to Gemini API key mode ("Use Gemini API key" in Other ways). */
  readonly onUseGeminiApiKey?: (() => void) | undefined;
  /** Optional recheck callback (e.g. after inline terminal sign-in finishes). */
  readonly onCheckAgain?: (() => Promise<unknown>) | undefined;
  /** Optional callback to turn on a disabled provider. */
  readonly onEnable?: (() => void) | undefined;
  /** Optional callback fired once auth reports succeeded while provider snapshot refreshes (e.g. Antigravity in Settings). */
  readonly onAuthSucceeded?: (() => void) | undefined;
}

function vendorDisplayName(driver: ProviderDriverKind, agent: string): string {
  if (driver === "claudeAgent") return "Anthropic";
  if (driver === "codex") return "OpenAI";
  return agent;
}

function installHostLabel(driver: ProviderDriverKind): string | null {
  if (driver === "claudeAgent") return "claude.ai";
  if (driver === "codex") return "chatgpt.com";
  if (driver === "antigravity") return "antigravity.google";
  return null;
}

function cliInstallCommandForDriver(
  driver: ProviderDriverKind,
  platformOs: ExecutionEnvironmentPlatformOs | undefined,
): string | null {
  if (driver === "claudeAgent") {
    return vendorCliInstallCommand("claudeAgent", platformOs ?? "darwin");
  }
  if (driver === "codex") {
    return vendorCliInstallCommand("codex", platformOs ?? "darwin");
  }
  return null;
}

function methodIcon(method: ProviderAuthMethod): ReactNode {
  if (method.type === "credentials" || /api|key|console/i.test(method.id)) {
    return <KeyRoundIcon className="size-3.5" />;
  }
  if (/sso/i.test(method.id)) {
    return <ShieldCheckIcon className="size-3.5" />;
  }
  return <GlobeIcon className="size-3.5" />;
}

function formatVersionLabel(version: string): string {
  return version.startsWith("v") ? version : `v${version}`;
}

function StepCircle({
  step,
  done = false,
  active = false,
}: {
  readonly step: number;
  readonly done?: boolean;
  readonly active?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold",
        done
          ? "bg-success text-white"
          : active
            ? "bg-primary text-primary-foreground"
            : "border border-border text-muted-foreground",
      )}
    >
      {done ? <CheckIcon className="size-3" /> : step}
    </span>
  );
}

export function GuidedAgentSetup(props: GuidedAgentSetupProps) {
  const gt = useGT();
  const surface = props.surface ?? "dialog";
  const { agent, provider, readOnly = false } = props;

  if (readOnly) {
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Set up ${{ agent }}`}
            description={gt`Provider setup is read-only on this connection.`}
          />
        }
        body={
          <p className="text-xs leading-relaxed text-muted-foreground">
            {gt`Connect with provider management permissions to install or sign in to ${{ agent }}.`}
          </p>
        }
      />
    );
  }

  if (provider.setup === undefined) {
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Set up ${{ agent }}`}
            description={gt`Update this environment to set up ${{ agent }}.`}
          />
        }
        body={
          <p className="text-xs leading-relaxed text-muted-foreground">
            {gt`This environment runs an older server that cannot install or sign in to ${{ agent }} automatically.`}
          </p>
        }
      />
    );
  }

  return (
    <GuidedAgentSetupContent
      key={`${props.environmentId}:${provider.instanceId}`}
      {...props}
      surface={surface}
    />
  );
}

function GuidedSurface({
  surface,
  header,
  body,
  footer,
}: {
  readonly surface: "dialog" | "inline";
  readonly header: ReactNode;
  readonly body?: ReactNode;
  readonly footer?: ReactNode;
}) {
  if (surface === "inline") {
    return (
      <div data-slot="guided-setup-inline" className="flex w-full min-w-0 max-w-120 flex-col gap-4">
        {header}
        {body ? <div className="flex flex-col gap-3.5">{body}</div> : null}
        {footer ? <div className="flex flex-wrap items-center gap-2 pt-0.5">{footer}</div> : null}
      </div>
    );
  }

  return (
    <>
      {header}
      {body ? <DialogPanel>{body}</DialogPanel> : null}
      {footer ? <DialogFooter className="sm:justify-start">{footer}</DialogFooter> : null}
    </>
  );
}

function GuidedAgentSetupContent({
  surface,
  environmentId,
  environmentLabel,
  agent,
  provider,
  platformOs,
  terminal,
  onSwitchToManagedCodex,
  onUseGeminiApiKey,
  onCheckAgain,
  onEnable,
  onAuthSucceeded,
}: GuidedAgentSetupProps & { readonly surface: "dialog" | "inline" }) {
  const gt = useGT();
  const messages = useMessages();
  const instanceId = provider.instanceId;
  const target = { environmentId, input: { instanceId } };
  const callbackInputId = useId();
  const pasteCodeInputId = useId();
  const credentialsFormId = useId();

  const canInstallProvider = provider.setup?.canInstall === true;
  const authQuery = useEnvironmentQuery(serverEnvironment.providerAuthState(target), messages);
  const installQuery = useEnvironmentQuery(
    canInstallProvider ? serverEnvironment.providerInstallState(target) : null,
    messages,
  );
  const auth = authQuery.data;
  const rawInstall = canInstallProvider ? installQuery.data : null;

  const commandOptions = { reportFailure: false, reportDefect: false };
  const startInstall = useAtomCommand(serverEnvironment.startProviderInstall, commandOptions);
  const cancelInstall = useAtomCommand(serverEnvironment.cancelProviderInstall, commandOptions);
  const startAuth = useAtomCommand(serverEnvironment.startProviderAuth, commandOptions);
  const respondAuth = useAtomCommand(serverEnvironment.respondProviderAuth, commandOptions);
  const completeAuth = useAtomCommand(serverEnvironment.completeProviderAuth, commandOptions);
  const cancelAuth = useAtomCommand(serverEnvironment.cancelProviderAuth, commandOptions);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, commandOptions);

  const { copyToClipboard: copyErrorText, isCopied: isErrorCopied } = useCopyToClipboard();
  const [startedInstall, setStartedInstall] = useState<ProviderInstallState | null>(null);
  const [awaitingPostInstallRefresh, setAwaitingPostInstallRefresh] = useState(false);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");
  const [inlineTerminal, setInlineTerminal] = useState(false);
  const [terminalRun, setTerminalRun] = useState(0);
  const [draft, setDraft] = useState({ id: "", values: {} as Record<string, string> });
  const [openedFlowId, setOpenedFlowId] = useState<string | null>(null);
  const [copiedCodeFlowId, setCopiedCodeFlowId] = useState<string | null>(null);
  const [copiedLinkUrl, setCopiedLinkUrl] = useState<string | null>(null);
  const [troubleOpen, setTroubleOpen] = useState(false);
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const pendingRef = useRef(false);
  const closedRef = useRef(false);
  const ownedAuthFlowIdRef = useRef<string | null>(null);
  const autoSignInAfterInstallRef = useRef(false);
  const refreshedInstallOpRef = useRef<string | null>(null);
  const pendingAutoOpenRef = useRef(false);
  const lastAutoOpenedRef = useRef<string | null>(null);
  const terminalQueue = useRef<ProviderAuthRespondInput[]>([]);
  const terminalSending = useRef(false);
  const localConnection = isLocalConnection(Option.getOrNull(usePreparedConnection(environmentId)));

  const install = ownInstallState(startedInstall, rawInstall);
  const queryError = authQuery.error ?? (canInstallProvider ? installQuery.error : null);
  const actionsDisabled = pendingLabel !== null || queryError !== null;
  const installCommand = cliInstallCommandForDriver(provider.driver, platformOs);
  const installHost = installHostLabel(provider.driver);

  const phase = resolveGuidedPhase({
    provider,
    install,
    installError: error ?? queryError,
    auth,
    awaitingPostInstallRefresh,
  });
  const signInView = resolveSignInView({ driver: provider.driver, auth });

  const interaction = auth?.interaction;
  const flowId = auth?.flowId ?? null;
  const draftId = `${flowId ?? ""}:${interaction?.id ?? ""}`;
  const values = draft.id === draftId ? draft.values : {};
  const browserOpened = flowId !== null && openedFlowId === flowId;
  const deviceCodeCopied = flowId !== null && copiedCodeFlowId === flowId;

  function updateDraft(name: string, value: string) {
    setDraft({ id: draftId, values: { ...values, [name]: value } });
  }

  async function runCommand<A, E>(
    label: string,
    request: () => Promise<AtomCommandResult<A, E>>,
    fallbackError: string,
  ): Promise<{ readonly ok: true; readonly value: A } | { readonly ok: false }> {
    if (pendingRef.current) return { ok: false };
    pendingRef.current = true;
    setPendingLabel(label);
    setError(null);
    setSwitchError(null);
    const settled = await settlePromise(request);
    pendingRef.current = false;
    setPendingLabel(null);
    if (settled._tag === "Failure") {
      setError(fallbackError);
      return { ok: false };
    }
    const result = settled.value;
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setError(
          failure instanceof Error
            ? (thrownErrorMessage(failure, messages) ?? failure.message)
            : fallbackError,
        );
      }
      return { ok: false };
    }
    return { ok: true, value: result.value };
  }

  async function cancelActiveAuth(): Promise<boolean> {
    if (!auth?.flowId || !isAuthRunning(auth)) return true;
    const activeFlowId = auth.flowId;
    pendingAutoOpenRef.current = false;
    const res = await runCommand(
      gt`Cancelling sign-in`,
      () => cancelAuth({ environmentId, input: { instanceId, flowId: activeFlowId } }),
      gt`Could not cancel sign-in.`,
    );
    if (res.ok && ownedAuthFlowIdRef.current === activeFlowId) {
      ownedAuthFlowIdRef.current = null;
    }
    return res.ok;
  }

  async function handleStartInstall() {
    autoSignInAfterInstallRef.current = true;
    refreshedInstallOpRef.current = null;
    const res = await runCommand(
      gt`Starting installation`,
      () => startInstall(target),
      gt`Provider installation failed. Try again.`,
    );
    if (!res.ok) {
      autoSignInAfterInstallRef.current = false;
      return;
    }
    setStartedInstall(res.value);
  }

  async function handleStartSignIn(methodIdOverride?: string, cancelExisting = false) {
    if (cancelExisting) {
      const cancelled = await cancelActiveAuth();
      if (!cancelled) return;
    }
    const callbackMode = readProviderAuthCallbackMode(environmentId);
    const targetMethodId = methodIdOverride ?? selectedMethodId;
    const validMethod =
      targetMethodId && auth?.methods?.some((method) => method.id === targetMethodId)
        ? auth.methods.find((method) => method.id === targetMethodId)
        : undefined;
    setCopiedLinkUrl(null);
    setTroubleOpen(false);
    pendingAutoOpenRef.current = callbackMode === "server";
    lastAutoOpenedRef.current = null;
    const res = await runCommand(
      gt`Starting sign-in`,
      () =>
        startAuth({
          environmentId,
          input: {
            instanceId,
            callbackMode,
            ...(validMethod ? { methodId: validMethod.id } : {}),
          },
        }),
      gt`Provider sign-in failed. Try again.`,
    );
    if (!res.ok) {
      pendingAutoOpenRef.current = false;
      return;
    }
    const startedFlowId = res.value?.flowId ?? null;
    if (closedRef.current && startedFlowId !== null) {
      void cancelAuth({ environmentId, input: { instanceId, flowId: startedFlowId } });
      return;
    }
    ownedAuthFlowIdRef.current = startedFlowId;
    if (methodIdOverride !== undefined) {
      setSelectedMethodId(methodIdOverride);
    }
  }

  async function handleSelectMethod(nextMethodId: string) {
    setInlineTerminal(false);
    await handleStartSignIn(nextMethodId, isAuthRunning(auth));
  }

  async function handleBackFromCredentials() {
    await cancelActiveAuth();
    setSelectedMethodId("");
    setError(null);
  }

  async function handleSwitchToTerminal() {
    if (isAuthRunning(auth)) {
      const cancelled = await cancelActiveAuth();
      if (!cancelled) return;
    }
    setError(null);
    setTerminalRun((current) => current + 1);
    setInlineTerminal(true);
  }

  async function handleSwitchToManagedCodex() {
    if (!onSwitchToManagedCodex || pendingRef.current) return;
    if (isAuthRunning(auth)) {
      const cancelled = await cancelActiveAuth();
      if (!cancelled) return;
    }
    pendingRef.current = true;
    setPendingLabel(gt`Switching to built-in Codex`);
    setError(null);
    setSwitchError(null);
    const settled = await settlePromise(() => Promise.resolve(onSwitchToManagedCodex()));
    pendingRef.current = false;
    setPendingLabel(null);
    if (settled._tag === "Failure") {
      setSwitchError(gt`Could not save Codex setup.`);
      return;
    }
    if (typeof settled.value === "string" && settled.value.length > 0) {
      setSwitchError(settled.value);
    }
  }

  async function handleUseGeminiApiKey() {
    if (isAuthRunning(auth)) {
      const cancelled = await cancelActiveAuth();
      if (!cancelled) return;
    }
    onUseGeminiApiKey?.();
  }

  async function sendAuthResponse(response: ProviderAuthResponse) {
    if (!auth?.flowId || !interaction) return false;
    const res = await runCommand(
      gt`Sending sign-in response`,
      () =>
        respondAuth({
          environmentId,
          input: { instanceId, flowId: auth.flowId!, interactionId: interaction.id, response },
        }),
      gt`Provider sign-in failed. Try again.`,
    );
    return res.ok;
  }

  async function openBrowser(url: string, requiresConsent = false) {
    if (!isWebUrl(url)) {
      setError(gt`This sign-in link is not a web address, so it was not opened.`);
      return false;
    }
    const pending = requiresConsent && !window.desktopBridge ? window.open("", "_blank") : null;
    if (pending) pending.opener = null;
    if (requiresConsent && !(await sendAuthResponse({ type: "browser", action: "accept" }))) {
      pending?.close();
      return false;
    }
    const opened = await settlePromise(async () => {
      if (pending) pending.location.href = url;
      else await ensureLocalApi().shell.openExternal(url);
    });
    if (opened._tag === "Failure") {
      pending?.close();
      setError(gt`Could not open the sign-in page. Copy the link and open it in your browser.`);
      return false;
    }
    setError(null);
    return true;
  }

  function copySignInLink(url: string, requiresConsent = false) {
    const copied = writeTextToClipboard(url, {
      target: "Provider sign-in link",
      unavailableMessage: msg("Clipboard API is unavailable while copying Provider sign-in link."),
      failureMessage: msg("Failed to copy Provider sign-in link to the clipboard."),
    });
    void settlePromise(async () => {
      await copied;
      setCopiedLinkUrl(url);
      if (requiresConsent) {
        await sendAuthResponse({ type: "browser", action: "accept" });
      }
    }).then((result) => {
      if (result._tag === "Failure") {
        setError(gt`Could not copy the sign-in link.`);
      }
    });
  }

  function copyDeviceCode(userCode: string) {
    const copied = writeTextToClipboard(userCode, {
      target: "Device code",
      unavailableMessage: msg("Clipboard API is unavailable while copying Device code."),
      failureMessage: msg("Failed to copy Device code to the clipboard."),
    });
    void settlePromise(async () => {
      await copied;
      if (flowId !== null) setCopiedCodeFlowId(flowId);
    }).then((result) => {
      if (result._tag === "Failure") {
        setError(gt`Could not copy the one-time code.`);
      }
    });
  }

  async function handleSubmitCallbackUrl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const callbackUrl = values.callback?.trim();
    if (!auth?.flowId || !callbackUrl) return;
    const res = await runCommand(
      gt`Completing sign-in`,
      () =>
        completeAuth({
          environmentId,
          input: { instanceId, flowId: auth.flowId!, callbackUrl },
        }),
      gt`Provider sign-in failed. Try again.`,
    );
    if (res.ok) setDraft({ id: "", values: {} });
  }

  async function handleSubmitPasteCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = values.code?.trim();
    if (!auth?.flowId || !code || signInView.kind !== "pasteCode") return;
    if (signInView.via.type === "complete") {
      const res = await runCommand(
        gt`Completing sign-in`,
        () =>
          completeAuth({
            environmentId,
            input: { instanceId, flowId: auth.flowId!, callbackUrl: code },
          }),
        gt`Provider sign-in failed. Try again.`,
      );
      if (res.ok) setDraft({ id: "", values: {} });
      return;
    }
    const { interactionId, fieldName } = signInView.via;
    const res = await runCommand(
      gt`Completing sign-in`,
      () =>
        respondAuth({
          environmentId,
          input: {
            instanceId,
            flowId: auth.flowId!,
            interactionId,
            response: { type: "credentials", values: { [fieldName]: code } },
          },
        }),
      gt`Provider sign-in failed. Try again.`,
    );
    if (res.ok) setDraft({ id: "", values: {} });
  }

  const triggerPostInstallRefresh = useEffectEvent(async (operationId: string) => {
    refreshedInstallOpRef.current = operationId;
    setAwaitingPostInstallRefresh(true);
    await settlePromise(() => refreshProviders({ environmentId, input: { instanceId } }));
    setAwaitingPostInstallRefresh(false);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes provider status once when an installation finishes so sign-in can start automatically
  useEffect(() => {
    if (install?.phase === "failed" || install?.phase === "cancelled") {
      autoSignInAfterInstallRef.current = false;
      return;
    }
    if (
      !provider.installed &&
      install?.phase === "succeeded" &&
      install.operationId !== null &&
      refreshedInstallOpRef.current !== install.operationId
    ) {
      void triggerPostInstallRefresh(install.operationId);
    }
  }, [install?.operationId, install?.phase, provider.installed]);

  const triggerAutoSignIn = useEffectEvent(() => {
    autoSignInAfterInstallRef.current = false;
    setStartedInstall(null);
    void handleStartSignIn();
  });

  const cancelOwnedSignIn = useEffectEvent(() => {
    closedRef.current = true;
    autoSignInAfterInstallRef.current = false;
    const ownedFlowId = ownedAuthFlowIdRef.current;
    ownedAuthFlowIdRef.current = null;
    const ownedFlowDone =
      auth?.flowId === ownedFlowId &&
      (auth.phase === "succeeded" || auth.phase === "failed" || auth.phase === "cancelled");
    if (ownedFlowId !== null && provider.status !== "ready" && !ownedFlowDone) {
      void cancelAuth({ environmentId, input: { instanceId, flowId: ownedFlowId } });
    }
  });

  const handleDialogClose = useStableCallback(() => {
    cancelOwnedSignIn();
  });
  useRegisterDialogCloseHandler(surface === "dialog" ? handleDialogClose : null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels a dialog-started sign-in if the dialog unmounts (e.g. navigating to another computer) while sign-in is waiting or startAuth is still pending
  useEffect(() => {
    closedRef.current = false;
    return () => {
      if (surface === "dialog") cancelOwnedSignIn();
    };
  }, [surface]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- chains straight into sign-in once a user-initiated install completes and provider.installed flips true
  useEffect(() => {
    if (
      autoSignInAfterInstallRef.current &&
      provider.installed &&
      provider.auth.status !== "authenticated" &&
      provider.setup?.canAuthenticate &&
      !isAuthRunning(auth) &&
      pendingLabel === null &&
      !pendingRef.current
    ) {
      triggerAutoSignIn();
    }
  }, [
    auth,
    pendingLabel,
    provider.auth.status,
    provider.installed,
    provider.setup?.canAuthenticate,
  ]);

  const autoOpenBrowser = useEffectEvent((url: string, key: string) => {
    pendingAutoOpenRef.current = false;
    lastAutoOpenedRef.current = key;
    void openBrowser(url, false);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the external browser once after the user initiates local sign-in and the server emits its authorization URL
  useEffect(() => {
    if (
      phase !== "signIn" ||
      signInView.kind !== "localWaiting" ||
      signInView.requiresConsent ||
      !pendingAutoOpenRef.current
    ) {
      return;
    }
    const openKey = `${flowId ?? ""}:${signInView.url}`;
    if (lastAutoOpenedRef.current === openKey) return;
    autoOpenBrowser(signInView.url, openKey);
  }, [flowId, phase, signInView]);

  const notifyAuthSucceeded = useEffectEvent(() => {
    onAuthSucceeded?.();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- notifies host container (e.g. Settings gate) once auth succeeds
  useEffect(() => {
    if (auth?.phase === "succeeded") {
      notifyAuthSucceeded();
    }
  }, [auth?.phase]);

  const PrimaryAction = surface === "dialog" ? DialogAction : Button;

  // Build "Other ways" floating Menu items for sign-in states.
  const activeMethodId = selectedMethodId || auth?.methods?.[0]?.id || "";
  const alternativeMethods = (auth?.methods ?? []).filter((method) => method.id !== activeMethodId);
  const showManagedCodexOption =
    !isHidden("codex-chatgpt-managed") &&
    provider.driver === "codex" &&
    onSwitchToManagedCodex !== undefined;
  const showGeminiApiKeyOption =
    provider.driver === "antigravity" && onUseGeminiApiKey !== undefined;
  const hasMethodChoices =
    alternativeMethods.length > 0 || showManagedCodexOption || showGeminiApiKeyOption;
  const hasTerminalFallback = terminal !== undefined;
  const otherWaysMenu =
    hasMethodChoices || hasTerminalFallback ? (
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="ghost-muted"
              size="default"
              className="-ms-2.5 [&[data-popup-open]_svg]:rotate-180"
              disabled={actionsDisabled}
            />
          }
        >
          <span>{gt`Other ways`}</span>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 opacity-75 transition-transform duration-150"
          />
        </MenuTrigger>
        <MenuPopup side="bottom" align="start" sideOffset={6} className="min-w-56">
          {alternativeMethods.map((method) => (
            <MenuItem key={method.id} onClick={() => void handleSelectMethod(method.id)}>
              {methodIcon(method)}
              <span>
                {provider.driver === "codex" && method.id === "apiKey"
                  ? gt`Use OpenAI API key`
                  : resolveProviderAuthMethodName(provider.driver, method, messages)}
              </span>
            </MenuItem>
          ))}
          {showManagedCodexOption ? (
            <MenuItem onClick={() => void handleSwitchToManagedCodex()}>
              <PackageIcon className="size-3.5" />
              <span>{gt`Bottega built-in Codex`}</span>
            </MenuItem>
          ) : null}
          {showGeminiApiKeyOption ? (
            <MenuItem onClick={() => void handleUseGeminiApiKey()}>
              <KeyRoundIcon className="size-3.5" />
              <span>{gt`Use Gemini API key`}</span>
            </MenuItem>
          ) : null}
          {hasMethodChoices && hasTerminalFallback ? <MenuSeparator /> : null}
          {hasTerminalFallback ? (
            <MenuItem onClick={() => void handleSwitchToTerminal()}>
              <TerminalIcon className="size-3.5" />
              <span>{gt`Sign in in terminal`}</span>
            </MenuItem>
          ) : null}
        </MenuPopup>
      </Menu>
    ) : null;

  const builtInCodexButton = showManagedCodexOption ? (
    <Button
      variant="ghost-muted"
      className="-ms-2.5"
      disabled={actionsDisabled}
      onClick={() => void handleSwitchToManagedCodex()}
    >
      <PackageIcon aria-hidden className="size-3.5" />
      {gt`Use built-in Codex`}
    </Button>
  ) : null;

  // Surface-specific Cancel button: ONLY shown in inline Settings mode (never in dialog mode; × is the sole dialog exit).
  const cardCancelAuthButton =
    surface === "inline" && auth?.flowId && isAuthRunning(auth) ? (
      <Button
        variant="ghost-muted"
        size="default"
        className={otherWaysMenu ? undefined : "-ms-2.5"}
        disabled={actionsDisabled}
        onClick={() => void cancelActiveAuth()}
      >
        {gt`Cancel`}
      </Button>
    ) : null;

  // Inline terminal fallback (chosen via "Other ways -> Sign in in terminal").
  if (inlineTerminal && terminal) {
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Run ${{ agent }}'s own sign-in in this terminal. Bottega checks again when it finishes.`}
          />
        }
        body={
          <CommandTerminal
            key={terminalRun}
            environmentId={terminal.environmentId}
            providerInstanceId={terminal.providerInstanceId}
            cwd={terminal.cwd}
            command={terminal.command}
            keybindings={terminal.keybindings}
            label={gt`Sign in to ${{ agent }}`}
            onCommandFinished={() => {
              void (onCheckAgain
                ? onCheckAgain()
                : refreshProviders({ environmentId, input: { instanceId } }));
            }}
          />
        }
        footer={
          <Button
            variant="ghost-muted"
            className="-ms-2.5"
            onClick={() => setInlineTerminal(false)}
          >
            {gt`Back`}
          </Button>
        }
      />
    );
  }

  // 1. INSTALLING
  if (phase === "installing") {
    const isAntigravity = provider.driver === "antigravity";
    const phaseLabel =
      install?.phase === "downloading"
        ? isAntigravity
          ? gt`Downloading ${{ agent }}`
          : gt`Running the official installer…`
        : install?.phase === "extracting"
          ? gt`Extracting ${{ agent }}…`
          : install?.phase === "verifying" || awaitingPostInstallRefresh
            ? gt`Verifying installation…`
            : gt`Installing ${{ agent }}…`;
    const detail =
      install?.phase === "downloading" && install.totalBytes !== null
        ? gt`${{ downloaded: (install.downloadedBytes / 1_000_000).toFixed(1) }} / ${{ total: (install.totalBytes / 1_000_000).toFixed(1) }} MB`
        : install?.phase === "downloading" && install.downloadedBytes > 0
          ? gt`${{ downloaded: (install.downloadedBytes / 1_000_000).toFixed(1) }} MB`
          : (installHost ?? undefined);
    const cardCancelInstall =
      surface === "inline" && isInstallRunning(install) && install?.operationId ? (
        <Button
          variant="ghost-muted"
          className="-ms-2.5"
          disabled={actionsDisabled}
          onClick={() => {
            const operationId = install.operationId;
            if (!operationId) return;
            autoSignInAfterInstallRef.current = false;
            void runCommand(
              gt`Cancelling installation`,
              () => cancelInstall({ environmentId, input: { instanceId, operationId } }),
              gt`Could not cancel installation.`,
            );
          }}
        >
          {gt`Cancel installation`}
        </Button>
      ) : null;

    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Installing ${{ agent }}`}
            description={
              installCommand !== null
                ? gt`Running ${{ vendor: vendorDisplayName(provider.driver, agent) }}'s official installer on ${{ host: environmentLabel }}.`
                : gt`Downloading and setting up ${{ agent }} on ${{ host: environmentLabel }}.`
            }
          />
        }
        body={
          <AgentSetupProgress
            label={phaseLabel}
            detail={detail}
            value={
              install?.phase === "downloading" && install.totalBytes !== null
                ? install.downloadedBytes
                : undefined
            }
            max={install?.phase === "downloading" ? (install.totalBytes ?? undefined) : undefined}
            ariaLabel={gt`${{ agent }} installation`}
            note={gt`Keep Bottega open while installing. Sign-in starts right after.`}
          />
        }
        footer={cardCancelInstall}
      />
    );
  }

  // 2. INSTALL ERROR
  if (phase === "installError") {
    const installFailure =
      error ??
      queryError ??
      (install?.phase === "failed" ? install.message : null) ??
      gt`Installation failed.`;
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Install ${{ agent }}`}
            description={gt`Installation didn't finish. Check your network or proxy settings and try again.`}
          />
        }
        body={
          <>
            <Alert variant="error" controlAlignment="first-line">
              <CircleAlertIcon />
              <AlertTitle>{gt`Could not install ${{ agent }}`}</AlertTitle>
              <AlertDescription>
                <code className="font-mono text-xs break-words whitespace-pre-wrap">
                  {installFailure}
                </code>
              </AlertDescription>
              <AlertAction>
                <span className="contents [&_svg]:text-muted-foreground">
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    onClick={() => copyErrorText(installFailure)}
                  >
                    {isErrorCopied ? (
                      <CheckIcon className="size-3" />
                    ) : (
                      <CopyIcon className="size-3" />
                    )}
                    {isErrorCopied ? gt`Copied` : gt`Copy error`}
                  </Button>
                </span>
              </AlertAction>
            </Alert>
            {switchError ? (
              <p role="alert" className="text-xs text-destructive">
                {switchError}
              </p>
            ) : null}
          </>
        }
        footer={
          <>
            {builtInCodexButton}
            <span className="flex-1" />
            {queryError ? (
              <PrimaryAction
                onClick={() => {
                  authQuery.refresh();
                  if (canInstallProvider) installQuery.refresh();
                }}
              >
                {gt`Retry setup status`}
              </PrimaryAction>
            ) : (
              <PrimaryAction
                disabled={actionsDisabled || !provider.setup?.canInstall}
                onClick={() => void handleStartInstall()}
              >
                {gt`Retry installation`}
              </PrimaryAction>
            )}
          </>
        }
      />
    );
  }

  // 3. INSTALL READY (do not auto-start; let user review command and click Install)
  if (phase === "installReady") {
    const installerNote = vendorInstallerNote(provider, install);
    const installerNoteText = installerNote === null ? null : messages(installerNote);
    const installDescription =
      installCommand !== null
        ? gt`Bottega runs ${{ vendor: vendorDisplayName(provider.driver, agent) }}'s official installer on ${{ host: environmentLabel }}, then opens sign-in automatically. Review the command below or click Install to start.`
        : install?.totalBytes
          ? gt`Bottega downloads and manages ${{ agent }} (~${{ size: Math.ceil(install.totalBytes / 1_000_000) }} MB) on ${{ host: environmentLabel }}, then guides you through sign-in.`
          : gt`Bottega downloads and manages ${{ agent }} on ${{ host: environmentLabel }}, then guides you through sign-in.`;

    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Install ${{ agent }}`}
            description={installDescription}
          />
        }
        body={
          installCommand !== null || installerNoteText !== null || switchError !== null ? (
            <>
              {installCommand !== null ? (
                <CommandBlock command={installCommand} className="text-xs" />
              ) : null}
              {installerNoteText !== null ? (
                <p
                  dir={textDirection(installerNoteText)}
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  {installerNoteText}
                </p>
              ) : null}
              {switchError ? (
                <p role="alert" className="text-xs text-destructive">
                  {switchError}
                </p>
              ) : null}
            </>
          ) : undefined
        }
        footer={
          <>
            {builtInCodexButton}
            <span className="flex-1" />
            <PrimaryAction
              disabled={actionsDisabled || !provider.setup?.canInstall}
              onClick={() => void handleStartInstall()}
            >
              <DownloadIcon aria-hidden className="size-3.5" />
              {gt`Install ${{ agent }}`}
            </PrimaryAction>
          </>
        }
      />
    );
  }

  // 4. VERIFYING
  if (phase === "verifying") {
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Connecting ${{ agent }}`}
            description={gt`Verifying your account and loading available models.`}
          />
        }
        body={
          <div className="space-y-1.5">
            <div
              role="status"
              className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
            >
              <Spinner className="size-3.5" />
              <span>{auth?.message ?? gt`Checking your account…`}</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {gt`This usually takes a few seconds.`}
            </p>
          </div>
        }
        footer={cardCancelAuthButton}
      />
    );
  }

  // 5. SIGN-IN VIEWS
  if (signInView.kind === "starting") {
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Preparing sign-in on ${{ host: environmentLabel }}.`}
          />
        }
        body={
          <div
            role="status"
            className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
          >
            <Spinner className="size-3.5" />
            <span>{signInView.message ?? gt`Starting sign-in…`}</span>
          </div>
        }
        footer={cardCancelAuthButton}
      />
    );
  }

  if (signInView.kind === "localWaiting") {
    const linkCopied = copiedLinkUrl === signInView.url;
    const callbackUrl = values.callback ?? "";
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Finish signing in with ${{ agent }} in your browser. Because ${{ host: environmentLabel }} is on this machine, Bottega continues automatically.`}
          />
        }
        body={
          <>
            <div className="flex flex-col items-start gap-1">
              <div
                role="status"
                className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
              >
                <Spinner className="size-3.5" />
                <span>{gt`Waiting for browser sign-in…`}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {gt`Bottega will continue automatically once authorization completes.`}
              </p>
            </div>

            <div className="w-full overflow-hidden rounded-xl border border-border/75 bg-muted/40">
              <Collapsible open={troubleOpen} onOpenChange={setTroubleOpen}>
                <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground data-panel-open:text-foreground">
                  <span>{gt`Having trouble?`}</span>
                  <ChevronRightIcon
                    aria-hidden
                    className={cn(
                      "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
                      troubleOpen && "rotate-90",
                    )}
                  />
                </CollapsibleTrigger>
                <CollapsiblePanel>
                  <div className="space-y-3 border-t border-border/65 px-3 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-medium text-foreground">
                          {gt`Sign-in page didn't open`}
                        </p>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {gt`Copy the link and open it in any browser.`}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actionsDisabled}
                        onClick={() => copySignInLink(signInView.url, signInView.requiresConsent)}
                      >
                        {linkCopied ? (
                          <CheckIcon className="size-3.5" />
                        ) : (
                          <CopyIcon className="size-3.5" />
                        )}
                        {linkCopied ? gt`Copied` : gt`Copy link`}
                      </Button>
                    </div>

                    {signInView.acceptsCallbackUrl ? (
                      <>
                        <div aria-hidden className="h-px bg-border/65" />
                        <form
                          className="space-y-2"
                          onSubmit={(event) => void handleSubmitCallbackUrl(event)}
                        >
                          <div className="space-y-0.5">
                            <label
                              htmlFor={callbackInputId}
                              className="block text-xs font-medium text-foreground"
                            >
                              {gt`Signed in, but didn't return to Bottega`}
                            </label>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {gt`Paste the full URL from the final localhost page below:`}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <Input
                                id={callbackInputId}
                                size="sm"
                                type="url"
                                autoComplete="off"
                                aria-label={gt`Sign-in callback URL`}
                                placeholder="http://localhost:54321/callback?code=..."
                                value={callbackUrl}
                                maxLength={16_384}
                                disabled={actionsDisabled}
                                onChange={(event) => updateDraft("callback", event.target.value)}
                              />
                            </div>
                            <Button
                              type="submit"
                              size="sm"
                              variant={callbackUrl.trim() ? "default" : "outline"}
                              disabled={actionsDisabled || !callbackUrl.trim()}
                            >
                              {gt`Connect`}
                            </Button>
                          </div>
                        </form>
                      </>
                    ) : null}
                  </div>
                </CollapsiblePanel>
              </Collapsible>
            </div>

            {(error ?? switchError) ? (
              <p role="alert" className="text-xs text-destructive">
                {error ?? switchError}
              </p>
            ) : null}
          </>
        }
        footer={
          <>
            {otherWaysMenu}
            {cardCancelAuthButton}
            <span className="flex-1" />
            <Button
              variant="outline"
              disabled={actionsDisabled}
              onClick={() => void openBrowser(signInView.url, signInView.requiresConsent)}
            >
              {gt`Reopen browser`}
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </Button>
          </>
        }
      />
    );
  }

  if (signInView.kind === "pasteCode") {
    const site = signInView.host ?? "claude.ai";
    const linkCopied = copiedLinkUrl === signInView.url;
    const pastedCode = values.code ?? "";
    const step2Active = browserOpened || linkCopied || pastedCode.trim().length > 0;

    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Because ${{ host: environmentLabel }} is remote, sign in on ${{ site }} and paste the one-time code back here.`}
          />
        }
        body={
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <StepCircle step={1} done={browserOpened} active={!browserOpened} />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="text-sm font-medium text-foreground">
                  {gt`Open ${{ site }} and sign in`}
                </p>
                {browserOpened ? (
                  <p className="text-xs text-muted-foreground">
                    {gt`Opened in your browser.`}{" "}
                    <button
                      type="button"
                      className="cursor-pointer text-foreground underline underline-offset-2"
                      onClick={() => void openBrowser(signInView.url)}
                    >
                      {gt`Open again`}
                    </button>
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Button
                      size="sm"
                      disabled={actionsDisabled}
                      onClick={() => {
                        void openBrowser(signInView.url).then((opened) => {
                          if (opened && flowId !== null) setOpenedFlowId(flowId);
                        });
                      }}
                    >
                      {gt`Open ${{ site }}`}
                      <ExternalLinkIcon aria-hidden className="size-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionsDisabled}
                      onClick={() => copySignInLink(signInView.url)}
                    >
                      {linkCopied ? gt`Copied` : gt`Copy link`}
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div aria-hidden className="h-px bg-border/65" />

            <div
              className={cn(
                "flex items-start gap-2.5 transition-opacity",
                !step2Active && "opacity-60",
              )}
            >
              <StepCircle step={2} active={step2Active} />
              <form
                className="flex min-w-0 flex-1 flex-col gap-1.5"
                onSubmit={(event) => void handleSubmitPasteCode(event)}
              >
                <label htmlFor={pasteCodeInputId} className="text-sm font-medium text-foreground">
                  {gt`Paste the code shown on ${{ site }}`}
                </label>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {gt`Sent over your connection to ${{ agent }} on ${{ host: environmentLabel }} (through the Bottega relay if connected via Bottega Connect), never stored or logged by Bottega.`}
                </p>
                <div className="flex items-center gap-2 pt-0.5">
                  <div className="min-w-0 flex-1">
                    <Input
                      id={pasteCodeInputId}
                      size="sm"
                      type={signInView.secret ? "password" : "text"}
                      autoComplete="off"
                      placeholder={gt`One-time code from ${{ site }}`}
                      value={pastedCode}
                      maxLength={4_096}
                      disabled={actionsDisabled}
                      onChange={(event) => updateDraft("code", event.target.value)}
                    />
                  </div>
                  <Button type="submit" size="sm" disabled={actionsDisabled || !pastedCode.trim()}>
                    {gt`Finish`}
                  </Button>
                </div>
              </form>
            </div>

            {(error ?? switchError) ? (
              <p role="alert" className="text-xs text-destructive">
                {error ?? switchError}
              </p>
            ) : null}
          </div>
        }
        footer={
          otherWaysMenu || cardCancelAuthButton ? (
            <>
              {otherWaysMenu}
              {cardCancelAuthButton}
            </>
          ) : null
        }
      />
    );
  }

  if (signInView.kind === "deviceCode") {
    const site =
      signInView.host ?? (provider.driver === "githubCopilot" ? "github.com" : "auth.openai.com");
    const linkCopied = copiedLinkUrl === signInView.url;

    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Because ${{ host: environmentLabel }} is remote, copy this one-time code and enter it at ${{ site }}.`}
          />
        }
        body={
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <StepCircle step={1} done={deviceCodeCopied} active={!deviceCodeCopied} />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="text-sm font-medium text-foreground">{gt`Copy your one-time code`}</p>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border/75 bg-muted/50 px-3 py-2.5">
                  <code className="select-all font-mono text-xl font-semibold tracking-widest text-foreground">
                    {signInView.userCode}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionsDisabled}
                    onClick={() => copyDeviceCode(signInView.userCode)}
                  >
                    {deviceCodeCopied ? (
                      <>
                        <CheckIcon className="size-3.5" />
                        {gt`Copied`}
                      </>
                    ) : (
                      gt`Copy code`
                    )}
                  </Button>
                </div>
              </div>
            </div>

            <div aria-hidden className="h-px bg-border/65" />

            <div
              className={cn(
                "flex items-start gap-2.5 transition-opacity",
                !deviceCodeCopied && "opacity-60",
              )}
            >
              <StepCircle step={2} active={deviceCodeCopied} />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="text-sm font-medium text-foreground">{gt`Enter it at ${{ site }}`}</p>
                {provider.driver === "codex" ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {gt`First time using remote sign-in? Turn on device code sign-in in ChatGPT Security settings.`}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button
                    size="sm"
                    disabled={actionsDisabled}
                    onClick={() => void openBrowser(signInView.url)}
                  >
                    {gt`Open ${{ site }}`}
                    <ExternalLinkIcon aria-hidden className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionsDisabled}
                    onClick={() => copySignInLink(signInView.url)}
                  >
                    {linkCopied ? gt`Copied` : gt`Copy link`}
                  </Button>
                </div>
              </div>
            </div>

            {(error ?? switchError) ? (
              <p role="alert" className="text-xs text-destructive">
                {error ?? switchError}
              </p>
            ) : null}
          </div>
        }
        footer={
          otherWaysMenu || cardCancelAuthButton ? (
            <>
              {otherWaysMenu}
              {cardCancelAuthButton}
            </>
          ) : null
        }
      />
    );
  }

  if (signInView.kind === "deviceBlocked") {
    const apiKeyMethod = auth?.methods?.find(
      (method) => method.id === "apiKey" || method.type === "credentials",
    );
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`ChatGPT declined remote device code login for this account.`}
          />
        }
        body={
          <>
            <Alert variant="warning">
              <TriangleAlertIcon />
              <AlertTitle>{gt`Device code sign-in is turned off in ChatGPT`}</AlertTitle>
              <AlertDescription>
                {gt`Turn it on in ChatGPT Security settings and retry, or switch below:`}
              </AlertDescription>
            </Alert>
            <div className="flex flex-col gap-2">
              {apiKeyMethod ? (
                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => void handleSelectMethod(apiKeyMethod.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/75 bg-background px-3.5 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-60"
                >
                  <div>
                    <div className="text-sm font-medium text-foreground">
                      {gt`Use OpenAI API key`}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {gt`Connect directly with an API key.`}
                    </div>
                  </div>
                  <ArrowRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ) : null}
              {showManagedCodexOption ? (
                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => void handleSwitchToManagedCodex()}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/75 bg-background px-3.5 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-60"
                >
                  <div>
                    <div className="text-sm font-medium text-foreground">
                      {gt`Use Bottega's built-in Codex`}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {gt`Signs in with ChatGPT without needing device code login.`}
                    </div>
                  </div>
                  <ArrowRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ) : null}
            </div>
            {switchError ? (
              <p role="alert" className="text-xs text-destructive">
                {switchError}
              </p>
            ) : null}
          </>
        }
        footer={
          <>
            {otherWaysMenu}
            <span className="flex-1" />
            <Button
              variant="outline"
              disabled={actionsDisabled}
              onClick={() => void handleStartSignIn("chatgpt")}
            >
              {gt`Try device code again`}
            </Button>
          </>
        }
      />
    );
  }

  if (signInView.kind === "credentials") {
    const hasSecretField = signInView.fields.some((field) => field.secret);
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={
              hasSecretField
                ? gt`Enter your API key to connect ${{ agent }} on ${{ host: environmentLabel }}.`
                : gt`Enter your credentials below.`
            }
          />
        }
        body={
          <div className="space-y-1.5">
            <ProviderAuthCredentialsForm
              key={draftId}
              formId={credentialsFormId}
              hideSubmitButton
              fields={signInView.fields}
              disabled={actionsDisabled}
              onSubmit={(submittedValues) =>
                sendAuthResponse({ type: "credentials", values: submittedValues })
              }
            />
            {hasSecretField ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {localConnection
                  ? gt`Saved only in the provider's local auth file on ${{ host: environmentLabel }}. Bottega never stores or logs your key.`
                  : gt`Sent over your connection to ${{ host: environmentLabel }} (through the Bottega relay if connected via Bottega Connect) and saved only in the provider's auth file there. Bottega never stores or logs your key.`}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        }
        footer={
          <>
            <Button
              variant="ghost-muted"
              className="-ms-2.5"
              disabled={actionsDisabled}
              onClick={() => void handleBackFromCredentials()}
            >
              {gt`Back`}
            </Button>
            <span className="flex-1" />
            <PrimaryAction type="submit" form={credentialsFormId} disabled={actionsDisabled}>
              {hasSecretField ? gt`Connect` : gt`Continue`}
            </PrimaryAction>
          </>
        }
      />
    );
  }

  if (signInView.kind === "plaintextStorage") {
    const storageQuestion = messages(plaintextStorageQuestion(agent, environmentLabel));
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Choose how to save your sign-in below.`}
          />
        }
        body={
          <div className="space-y-2">
            <p className="text-sm leading-relaxed text-muted-foreground">{storageQuestion}</p>
            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        }
        footer={
          <>
            {cardCancelAuthButton}
            <Button
              variant="ghost-muted"
              className={cardCancelAuthButton ? undefined : "-ms-2.5"}
              disabled={actionsDisabled}
              onClick={() => void sendAuthResponse({ type: "plaintextStorage", allow: false })}
            >
              <T>Don't save</T>
            </Button>
            <span className="flex-1" />
            <PrimaryAction
              disabled={actionsDisabled}
              onClick={() => void sendAuthResponse({ type: "plaintextStorage", allow: true })}
            >
              <T>Save without encryption</T>
            </PrimaryAction>
          </>
        }
      />
    );
  }

  if (signInView.kind === "terminalInteraction") {
    const terminalInteraction = signInView.interaction;
    return (
      <GuidedSurface
        surface={surface}
        header={
          <AgentDialogHeader
            surface={surface}
            driver={provider.driver}
            agent={agent}
            title={gt`Sign in to ${{ agent }}`}
            description={gt`Complete sign-in in the terminal below.`}
          />
        }
        body={
          <>
            <Suspense
              fallback={
                <p className="text-xs text-muted-foreground">
                  <T>Loading sign-in terminal…</T>
                </p>
              }
            >
              <ProviderAuthTerminal
                key={`${flowId ?? ""}:${terminalInteraction.id}`}
                output={terminalInteraction.output}
                outputOffset={terminalInteraction.outputOffset}
                onResponse={(response) => {
                  if (!auth?.flowId) return;
                  for (
                    let offset = 0;
                    offset < Math.max(1, response.data.length);
                    offset += 4_096
                  ) {
                    terminalQueue.current.push({
                      instanceId,
                      flowId: auth.flowId,
                      interactionId: terminalInteraction.id,
                      response: {
                        ...response,
                        data: response.data.slice(offset, offset + 4_096),
                      },
                    });
                  }
                  if (terminalSending.current) return;
                  terminalSending.current = true;
                  void settlePromise(async () => {
                    while (terminalQueue.current.length > 0) {
                      const input = terminalQueue.current.shift()!;
                      const result = await respondAuth({ environmentId, input });
                      if (result._tag !== "Success") {
                        terminalQueue.current = [];
                        if (!isAtomCommandInterrupted(result)) {
                          setError(gt`The provider sign-in terminal is no longer available.`);
                        }
                        break;
                      }
                    }
                  }).then((settled) => {
                    terminalSending.current = false;
                    if (settled._tag === "Failure") {
                      terminalQueue.current = [];
                      setError(gt`Could not send input to the provider sign-in terminal.`);
                    }
                  });
                }}
              />
            </Suspense>
            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </>
        }
        footer={cardCancelAuthButton}
      />
    );
  }

  // Default: localReady (with optional auth error alert).
  const authFailure = error ?? queryError ?? signInView.error;
  const usesAntigravityCredentials =
    provider.driver === "antigravity" &&
    (provider.auth.type === "gemini-api-key" || provider.auth.type === "agent-platform");
  const signInCta = authFailure
    ? gt`Retry sign-in`
    : provider.driver === "antigravity" && !usesAntigravityCredentials
      ? gt`Sign in with Google`
      : gt`Sign in`;
  const readyDescription = provider.version
    ? gt`${{ agent }} ${{ version: formatVersionLabel(provider.version) }} is installed on ${{ host: environmentLabel }}. Sign in to start chatting.`
    : gt`${{ agent }} is installed on ${{ host: environmentLabel }}. Sign in to start chatting.`;

  return (
    <GuidedSurface
      surface={surface}
      header={
        <AgentDialogHeader
          surface={surface}
          driver={provider.driver}
          agent={agent}
          title={gt`Sign in to ${{ agent }}`}
          description={
            authFailure
              ? gt`Sign-in didn't finish. Check your network or account and try again.`
              : readyDescription
          }
        />
      }
      body={
        authFailure || switchError ? (
          <>
            {authFailure ? (
              <Alert variant="error" controlAlignment="first-line">
                <CircleAlertIcon />
                <AlertTitle>{gt`Sign-in failed`}</AlertTitle>
                <AlertDescription>
                  <code className="font-mono text-xs break-words whitespace-pre-wrap">
                    {authFailure}
                  </code>
                </AlertDescription>
                <AlertAction>
                  <span className="contents [&_svg]:text-muted-foreground">
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      onClick={() => copyErrorText(authFailure)}
                    >
                      {isErrorCopied ? (
                        <CheckIcon className="size-3" />
                      ) : (
                        <CopyIcon className="size-3" />
                      )}
                      {isErrorCopied ? gt`Copied` : gt`Copy error`}
                    </Button>
                  </span>
                </AlertAction>
              </Alert>
            ) : null}
            {switchError ? (
              <p role="alert" className="text-xs text-destructive">
                {switchError}
              </p>
            ) : null}
          </>
        ) : undefined
      }
      footer={
        <>
          {otherWaysMenu}
          <span className="flex-1" />
          {queryError ? (
            <PrimaryAction
              onClick={() => {
                authQuery.refresh();
                installQuery.refresh();
              }}
            >
              {gt`Retry setup status`}
            </PrimaryAction>
          ) : !provider.enabled && onEnable ? (
            <PrimaryAction disabled={actionsDisabled} onClick={onEnable}>
              {gt`Turn on ${{ agent }}`}
            </PrimaryAction>
          ) : (
            <PrimaryAction
              disabled={actionsDisabled || !provider.setup?.canAuthenticate}
              onClick={() => void handleStartSignIn()}
            >
              {signInCta}
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </PrimaryAction>
          )}
        </>
      }
    />
  );
}
