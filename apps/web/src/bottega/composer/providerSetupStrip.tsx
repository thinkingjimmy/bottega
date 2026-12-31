/**
 * [INPUT]: Live ServerProvider, ComposerBannerStackItem, ProviderStatusBanner dismissal state, bottegaFeatures, AgentSetupDialog, GuidedAgentSetup, CodexSetupSection, and environment state hooks.
 * [OUTPUT]: canUseInPlaceProviderSetup, resolveChatProviderBannerStatus, and useChatProviderSetup (Option A docked composer strip + in-place AgentSetupDialog over Chat).
 * [POS]: apps/web/src/bottega/composer's in-place agent setup module; ChatView integrates with one hook call and keeps all setup state, computer scoping, and dialog routing here.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthProvidersManageScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  managedInstanceLocks,
  readCodexSetupMode,
} from "@t3tools/client-runtime/provider-instance-settings";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { mSource, msg, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import type { ComposerBannerStackItem } from "../../components/chat/ComposerBannerStack";
import {
  dismissProviderStatusBannerForSession,
  getProviderStatusDismissalKey,
  shouldShowProviderStatusBanner,
  useProviderStatusBannerDismissed,
} from "../../components/chat/ProviderStatusBanner";
import { CodexSetupSection } from "../../components/settings/CodexSetupSection";
import { isManagedCodexProvider } from "../../components/settings/CodexSetupSection.logic";
import { Button } from "../../components/ui/button";
import { usePersistEnvironmentProviderInstanceMutation } from "../../hooks/useSettings";
import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/utils";
import { resolveOnboardingProviderLoginCommand } from "../../onboarding/providerReadiness.logic";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { useEnvironments } from "../../state/environments";
import { useManagedPolicy } from "../../state/managedPolicy";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { incompatibleVersion } from "../notices/providerNotice.logic";
import { isTerminalDriver, type AgentAction } from "../onboarding/agentAction.logic";
import { AgentSetupDialog } from "../onboarding/AgentSetupDialog";
import { GuidedAgentSetup } from "../onboarding/GuidedAgentSetup";

export type InPlaceProviderSetupMode = "install" | "signIn";

interface ChatProviderSetupTarget {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
}

/**
 * Resolves the provider snapshot that should drive Chat's setup strip / status banner.
 * When the active or only enabled provider is missing or signed out (`isAvailable: false`),
 * `activeProviderStatus` is null; falling back to the unavailable/enabled guided entry lets
 * Option A dock its Install / Sign in strip directly onto the composer card.
 */
export function resolveChatProviderBannerStatus(input: {
  readonly activeProviderStatus: ServerProvider | null;
  readonly unavailableProviderInstanceId: ProviderInstanceId | null | undefined;
  readonly lockedProvider: string | null;
  readonly entries: ReadonlyArray<
    Pick<ProviderInstanceEntry, "instanceId" | "driverKind" | "enabled" | "snapshot">
  >;
  readonly canManageProviders: boolean;
}): ServerProvider | null {
  if (input.activeProviderStatus !== null) return input.activeProviderStatus;
  if (input.unavailableProviderInstanceId != null) {
    const unavailable = input.entries.find(
      (entry) => entry.instanceId === input.unavailableProviderInstanceId && entry.enabled,
    );
    if (unavailable !== undefined) return unavailable.snapshot;
  }
  return (
    input.entries.find(
      (entry) =>
        entry.enabled &&
        (input.lockedProvider === null || entry.driverKind === input.lockedProvider) &&
        canUseInPlaceProviderSetup(entry.snapshot, input.canManageProviders) !== null,
    )?.snapshot ?? null
  );
}

/**
 * Whether a provider status should dock onto the top of the composer card (Option A) and open
 * AgentSetupDialog in place over Chat, rather than floating a top notice banner or leaving Chat.
 */
export function canUseInPlaceProviderSetup(
  status: ServerProvider | null,
  canManageProviders: boolean,
): InPlaceProviderSetupMode | null {
  if (!canManageProviders || status === null || status.status === "disabled") return null;
  if (incompatibleVersion(status) !== null) return null;
  if (!status.installed) {
    return status.setup?.canInstall === true ? "install" : null;
  }
  if (
    status.auth.status === "unauthenticated" ||
    (status.driver === "antigravity" &&
      status.status !== "ready" &&
      status.auth.status === "unknown" &&
      status.auth.type !== "gemini-api-key" &&
      status.auth.type !== "agent-platform")
  ) {
    return status.setup?.canAuthenticate === true ? "signIn" : null;
  }
  return null;
}

/**
 * Option A: a compact single-row strip docked cleanly onto the top edge of the Composer card via
 * Bottega's native ComposerNoticeStrips, keeping scrollback unobstructed and the draft intact.
 */
function providerSetupComposerBannerItem(
  input: {
    readonly status: ServerProvider;
    readonly mode: InPlaceProviderSetupMode;
    readonly environmentLabel: string;
    readonly onSetup: () => void;
    readonly onDismiss: () => void;
  },
  resolve: MessageResolver = mSource,
): ComposerBannerStackItem {
  const providerName =
    input.status.displayName?.trim() || formatProviderDriverKindLabel(input.status.driver);
  const isInstall = input.mode === "install";
  return {
    id: `provider-setup:${input.status.instanceId}`,
    group: "attention",
    variant: "info",
    icon: (
      <span
        aria-hidden="true"
        className={cn("size-2 rounded-full", isInstall ? "bg-error" : "bg-warning")}
      />
    ),
    title: isInstall
      ? resolve(msg`${{ provider: providerName }} isn’t installed`)
      : resolve(msg`${{ provider: providerName }} is signed out`),
    description: isInstall
      ? resolve(msg`Install to continue on ${{ host: input.environmentLabel }}`)
      : resolve(msg`Sign in to continue on ${{ host: input.environmentLabel }}`),
    actions: (
      <Button size="xs" variant="ghost" onClick={input.onSetup}>
        {isInstall ? resolve(msg("Install")) : resolve(msg("Sign in"))}
      </Button>
    ),
    dismissLabel: resolve(msg`Dismiss ${{ provider: providerName }} notice`),
    onDismiss: input.onDismiss,
  };
}

/**
 * Owns Chat's in-place provider setup notice, dismissal, computer-scoped dialog state, and
 * fallback routing so inherited ChatView stays minimal.
 */
export function useChatProviderSetup(input: {
  readonly environmentId: EnvironmentId | undefined;
  readonly environmentLabel: string;
  readonly activeProviderStatus: ServerProvider | null;
  readonly unavailableProviderInstanceId: ProviderInstanceId | null | undefined;
  readonly lockedProvider: string | null;
  readonly entries: ReadonlyArray<
    Pick<ProviderInstanceEntry, "instanceId" | "driverKind" | "enabled" | "snapshot">
  >;
  readonly providerStatuses: ReadonlyArray<ServerProvider>;
}) {
  const messages = useMessages();
  const canManageProviders = useEnvironmentScope(
    input.environmentId ?? null,
    AuthProvidersManageScope,
  );
  const bannerStatus = resolveChatProviderBannerStatus({
    activeProviderStatus: input.activeProviderStatus,
    unavailableProviderInstanceId: input.unavailableProviderInstanceId,
    lockedProvider: input.lockedProvider,
    entries: input.entries,
    canManageProviders,
  });
  const dismissalKey = getProviderStatusDismissalKey(input.environmentId, bannerStatus);
  const dismissed = useProviderStatusBannerDismissed(dismissalKey);
  const visibleStatus = shouldShowProviderStatusBanner(bannerStatus, dismissed)
    ? bannerStatus
    : null;
  const setupMode = canUseInPlaceProviderSetup(visibleStatus, canManageProviders);

  const [setupTarget, setSetupTarget] = useState<ChatProviderSetupTarget | null>(null);
  // Close the setup dialog if Chat navigates to a thread on another computer so it never switches environments mid-flow.
  if (setupTarget !== null && setupTarget.environmentId !== input.environmentId) {
    setSetupTarget(null);
  }
  const activeSetupTarget =
    setupTarget !== null && setupTarget.environmentId === input.environmentId ? setupTarget : null;

  const composerBannerItems: ReadonlyArray<ComposerBannerStackItem> =
    visibleStatus !== null && setupMode !== null && input.environmentId !== undefined
      ? [
          providerSetupComposerBannerItem(
            {
              status: visibleStatus,
              mode: setupMode,
              environmentLabel: input.environmentLabel,
              onSetup: () =>
                setSetupTarget({
                  environmentId: input.environmentId!,
                  instanceId: visibleStatus.instanceId,
                }),
              onDismiss: () => dismissProviderStatusBannerForSession(dismissalKey),
            },
            messages,
          ),
        ]
      : [];

  const openInPlace = (instanceId: ProviderInstanceId): boolean => {
    if (input.environmentId === undefined) return false;
    const target =
      input.providerStatuses.find((candidate) => candidate.instanceId === instanceId) ?? null;
    if (canUseInPlaceProviderSetup(target, canManageProviders) === null) return false;
    setSetupTarget({ environmentId: input.environmentId, instanceId });
    return true;
  };

  const renderDialog = (onClosed: () => void): ReactNode =>
    activeSetupTarget !== null ? (
      <ChatProviderSetupDialog
        key={`${activeSetupTarget.environmentId}:${activeSetupTarget.instanceId}`}
        environmentId={activeSetupTarget.environmentId}
        instanceId={activeSetupTarget.instanceId}
        onClose={() => {
          setSetupTarget(null);
          onClosed();
        }}
      />
    ) : null;

  return {
    dismissalKey,
    timelineProviderStatus: setupMode !== null ? null : visibleStatus,
    composerBannerItems,
    openInPlace,
    renderDialog,
  };
}

/**
 * Opens the unified AgentSetupDialog directly over Chat so users install or sign in to an agent
 * without navigating away or losing their unsent composer draft. Auto-closes once ready.
 */
function ChatProviderSetupDialog({
  environmentId,
  instanceId,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const { environments } = useEnvironments();
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const managedPolicy = useManagedPolicy(environmentId);
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  const [autoStartManaged, setAutoStartManaged] = useState(false);
  const [managedSaveError, setManagedSaveError] = useState<string | null>(null);

  const provider = providers.find((candidate) => candidate.instanceId === instanceId) ?? null;

  const closeOnceReady = useEffectEvent(() => {
    onClose();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-closes the in-place dialog as soon as setup succeeds and the agent is ready
  useEffect(() => {
    if (provider === null || provider.status === "ready") {
      closeOnceReady();
    }
  }, [provider]);

  if (provider === null || provider.status === "ready") return null;

  const environmentLabel =
    environments.find((candidate) => candidate.environmentId === environmentId)?.label ??
    gt`this computer`;
  const agentName = provider.displayName?.trim() || formatProviderDriverKindLabel(provider.driver);
  const instanceConfig = serverConfig?.settings.providerInstances[instanceId];
  const rawConfig =
    instanceConfig?.config !== null && typeof instanceConfig?.config === "object"
      ? instanceConfig.config
      : {};
  const codexSetupMode = provider.driver === "codex" ? readCodexSetupMode(rawConfig) : "existing";
  const codexSetupModeLocked = Boolean(
    managedInstanceLocks(managedPolicy, provider.driver, m)?.configKeys.has("setupMode"),
  );
  const os = serverConfig?.environment.platform.os;
  const loginCommand =
    canOperateTerminal && serverConfig && os && isTerminalDriver(provider.driver)
      ? resolveOnboardingProviderLoginCommand(provider, serverConfig.settings, os)
      : null;
  const terminal =
    loginCommand && serverConfig
      ? {
          environmentId,
          providerInstanceId: instanceId,
          cwd: serverConfig.cwd,
          command: loginCommand,
          keybindings: serverConfig.keybindings,
        }
      : undefined;

  const useManagedCodex =
    provider.driver === "codex" && (codexSetupMode === "managed" || autoStartManaged);
  const managedProviderReady = codexSetupMode === "managed" && isManagedCodexProvider(provider);
  const action: AgentAction = useManagedCodex
    ? { label: "setUp", tone: "none", opens: "setup" }
    : {
        label: provider.installed ? "signIn" : "install",
        tone: provider.installed ? "warn" : "none",
        opens: "guided",
      };

  const switchToManagedCodex = async (): Promise<string | null> => {
    if (!serverConfig || !canManageProviders || codexSetupModeLocked) return null;
    const base = instanceConfig ?? { driver: provider.driver, config: {} };
    const result = await persistProviderInstance({
      operation: "upsert",
      instanceId,
      instance: {
        ...base,
        enabled: true,
        config: { ...rawConfig, enabled: true, setupMode: "managed" },
      },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        const title = gt`Could not save Codex setup.`;
        return cause instanceof Error ? `${title} ${cause.message}` : title;
      }
      return null;
    }
    setManagedSaveError(null);
    setAutoStartManaged(true);
    return null;
  };

  return (
    <AgentSetupDialog
      key={`${instanceId}:${action.opens}`}
      driver={provider.driver}
      agent={agentName}
      action={action}
      reason={provider.message ?? null}
      setupPanel={
        useManagedCodex ? (
          <CodexSetupSection
            environmentId={environmentId}
            instanceId={instanceId}
            provider={managedProviderReady ? provider : undefined}
            mode="managed"
            autoStart={autoStartManaged}
            onAutoStartConsumed={() => setAutoStartManaged(false)}
            enabled={provider.enabled}
            readOnly={!canManageProviders}
            presentation="onboarding"
            externalError={managedSaveError}
            onModeChange={(setupMode) => {
              if (!serverConfig || !canManageProviders) return;
              setManagedSaveError(null);
              const base = instanceConfig ?? { driver: provider.driver, config: {} };
              void persistProviderInstance({
                operation: "upsert",
                instanceId,
                instance: {
                  ...base,
                  enabled: true,
                  config: { ...rawConfig, enabled: true, setupMode },
                },
              }).then((result) => {
                if (result._tag === "Failure") {
                  if (!isAtomCommandInterrupted(result)) {
                    const cause = squashAtomCommandFailure(result);
                    const title = gt`Could not save Codex setup.`;
                    setManagedSaveError(
                      cause instanceof Error ? `${title} ${cause.message}` : title,
                    );
                  }
                  return;
                }
                if (setupMode === "existing") {
                  setAutoStartManaged(false);
                }
              });
            }}
          />
        ) : (
          <GuidedAgentSetup
            surface="dialog"
            environmentId={environmentId}
            environmentLabel={environmentLabel}
            agent={agentName}
            provider={provider}
            platformOs={os}
            readOnly={!canManageProviders}
            terminal={terminal}
            onSwitchToManagedCodex={
              provider.driver === "codex" &&
              canManageProviders &&
              !codexSetupModeLocked &&
              !isHidden("codex-chatgpt-managed")
                ? switchToManagedCodex
                : undefined
            }
            onCheckAgain={() =>
              refreshProviders({ environmentId, input: { instanceId, refreshModels: true } })
            }
            onAuthSucceeded={onClose}
          />
        )
      }
      onCheckAgain={() =>
        refreshProviders({ environmentId, input: { instanceId, refreshModels: true } })
      }
      onClose={onClose}
    />
  );
}
