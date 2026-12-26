/**
 * [INPUT]: A provider instance, its live snapshot, how it runs (CLI, Antigravity, or Bottega's managed Codex), optional mode-switch callbacks, and the full provider settings as children.
 * [OUTPUT]: Until the provider can run, a focused setup screen reusing GuidedAgentSetup inline (no outer dialog card, duplicate header, status badge, or footer chrome) for guided providers, with legacy terminal and managed Codex fallbacks.
 * [POS]: Bottega's setup gate for every provider in the settings detail pane; the inherited panel wraps the editor with it.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { AntigravityAuthMethod } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { type ReactNode, useState } from "react";

import { ChatGptConnectionButton } from "../../components/settings/ChatGptConnectionButton";
import { ProviderAuthenticationSection } from "../../components/settings/ProviderAuthenticationSection";
import { Button } from "../../components/ui/button";
import { RefreshIcon } from "../../components/ui/refresh-icon";
import { resolveOnboardingProviderLoginCommand } from "../../onboarding/providerReadiness.logic";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { CommandTerminal } from "../notices/CommandTerminal";
import { GuidedAgentSetup } from "../onboarding/GuidedAgentSetup";
import {
  isTerminalSetupDriver,
  providerInstallCommand,
  providerSetupStep,
  type ProviderSetupStep,
} from "./providerSetupStep";
import { SetupGateLayout } from "./SetupGateLayout";

interface ProviderSetupGateProps {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly instanceId: ProviderInstanceId;
  readonly provider: ServerProvider | undefined;
  readonly displayName: string;
  readonly icon: ReactNode;
  readonly binaryPath: string | undefined;
  readonly antigravityAuthMethod: AntigravityAuthMethod;
  readonly managedCodex: boolean;
  readonly enabled: boolean;
  readonly readOnly: boolean;
  // Switches this Codex to Bottega's own copy and starts its ChatGPT sign-in, as onboarding does. Return an error string on save failure.
  readonly onUseBuiltInCodex?: (() => Promise<string | null | void> | void) | undefined;
  // Switches Antigravity to Gemini API key mode, unblocking the gate so the API key field appears.
  readonly onUseGeminiApiKey?: (() => void) | undefined;
  // Starts the ChatGPT sign-in of an instance that already uses Bottega's own Codex.
  readonly onStartManagedSignIn: () => void;
  readonly children: ReactNode;
}

function antigravityUsesGoogleSignIn(authMethod: AntigravityAuthMethod): boolean {
  return authMethod === "oauth-personal" || authMethod === "oauth-business";
}

function hasCustomCliBinaryPath(
  driver: ServerProvider["driver"],
  binaryPath: string | undefined,
): boolean {
  const trimmed = binaryPath?.trim() ?? "";
  if (!trimmed) return false;
  if (driver === "claudeAgent") return trimmed !== "claude";
  if (driver === "codex") return trimmed !== "codex";
  return false;
}

function shouldGateAntigravity(props: ProviderSetupGateProps): boolean {
  const provider = props.provider;
  if (
    props.readOnly ||
    !props.enabled ||
    provider === undefined ||
    !provider.enabled ||
    provider.setup === undefined ||
    !antigravityUsesGoogleSignIn(props.antigravityAuthMethod) ||
    provider.auth.status === "authenticated"
  ) {
    return false;
  }
  const usesCustomBinary = Boolean(props.binaryPath?.trim());
  if (!provider.installed && (usesCustomBinary || !provider.setup.canInstall)) {
    return false;
  }
  if (provider.installed && !provider.setup.canAuthenticate) {
    return false;
  }
  return true;
}

/** Settings of a provider that cannot run yet have no effect, so the pane shows only its next step. */
export function ProviderSetupGate(props: ProviderSetupGateProps) {
  const [showAll, setShowAll] = useState(false);
  if (showAll || props.readOnly || !props.enabled || !props.provider) {
    return props.children;
  }
  const leave = () => setShowAll(true);

  if (props.provider.driver === "antigravity") {
    if (!shouldGateAntigravity(props)) return props.children;
    return <GuidedGateStep {...props} provider={props.provider} onShowAll={leave} />;
  }

  const step = providerSetupStep(props.provider, { managedCodex: props.managedCodex });
  if (step === null) return props.children;

  if (props.managedCodex) {
    return <ManagedCodexStep {...props} provider={props.provider} onShowAll={leave} />;
  }

  // A missing Claude or Codex configured with a custom executable cannot be repaired by the default installer; show the binary-path editor instead.
  if (step === "install" && hasCustomCliBinaryPath(props.provider.driver, props.binaryPath)) {
    return props.children;
  }

  const canGuideStep =
    (step === "install" && props.provider.setup?.canInstall === true) ||
    (step === "signIn" && props.provider.setup?.canAuthenticate === true);
  if (canGuideStep) {
    return <GuidedGateStep {...props} provider={props.provider} onShowAll={leave} />;
  }

  // Copilot has no installer or terminal sign-in; keep the full editor reachable for binary path, environment variables, and the disable switch.
  if (props.provider.driver === "githubCopilot") {
    return props.children;
  }

  return <CliStep {...props} provider={props.provider} step={step} onShowAll={leave} />;
}

type StepProps = ProviderSetupGateProps & {
  readonly provider: ServerProvider;
  readonly onShowAll: () => void;
};

/**
 * Reuses the exact GuidedAgentSetup inner content centered on the Settings right pane (no outer
 * dialog card, no duplicate header, no status badge, and no footer chrome).
 */
function GuidedGateStep(props: StepProps) {
  const { environmentId, environmentLabel, provider, displayName } = props;
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const os = serverConfig?.environment.platform.os;
  const loginCommand =
    serverConfig && os && isTerminalSetupDriver(provider.driver)
      ? resolveOnboardingProviderLoginCommand(provider, serverConfig.settings, os)
      : null;
  const terminal =
    loginCommand && serverConfig
      ? {
          environmentId,
          providerInstanceId: provider.instanceId,
          cwd: serverConfig.cwd,
          command: loginCommand,
          keybindings: serverConfig.keybindings,
        }
      : undefined;

  return (
    <section
      aria-label={displayName}
      // Stretches to fill the detail ScrollArea viewport so GuidedAgentSetup sits centered without overflow.
      className="flex w-full min-w-0 flex-1 items-center justify-center px-1 py-6 @min-[48rem]/providers:px-0 @min-[48rem]/providers:py-4"
    >
      <GuidedAgentSetup
        surface="inline"
        environmentId={environmentId}
        environmentLabel={environmentLabel}
        agent={displayName}
        provider={provider}
        platformOs={os}
        readOnly={props.readOnly}
        terminal={terminal}
        onSwitchToManagedCodex={
          provider.driver === "codex" && props.onUseBuiltInCodex
            ? async () => {
                const error = await props.onUseBuiltInCodex?.();
                if (!error) props.onShowAll();
                return error;
              }
            : undefined
        }
        onUseGeminiApiKey={provider.driver === "antigravity" ? props.onUseGeminiApiKey : undefined}
        onCheckAgain={() =>
          refreshProviders({ environmentId, input: { instanceId: provider.instanceId } })
        }
        onAuthSucceeded={
          provider.driver === "antigravity" && provider.auth.status === "unknown"
            ? props.onShowAll
            : undefined
        }
      />
    </section>
  );
}

/** Bottega's own Codex installs itself during the ChatGPT sign-in, whose flow lives in the full settings. */
function ManagedCodexStep(props: StepProps) {
  const gt = useGT();
  const messages = useMessages();
  const target = { environmentId: props.environmentId, input: { instanceId: props.instanceId } };
  const auth = useEnvironmentQuery(serverEnvironment.providerAuthState(target), messages).data;
  const installation = useEnvironmentQuery(
    serverEnvironment.providerInstallState(target),
    messages,
  ).data;
  const busy =
    auth?.phase === "starting" ||
    auth?.phase === "waiting" ||
    auth?.phase === "verifying" ||
    installation?.phase === "downloading" ||
    installation?.phase === "extracting" ||
    installation?.phase === "verifying";
  // A sign-in under way shows its own steps, with its cancel and troubleshooting, in the full
  // settings, and so does the picker of ChatGPT accounts already saved on this device.
  if (busy || auth?.methods?.length || !props.provider.setup?.canAuthenticate) {
    return props.children;
  }
  return (
    <SetupGateLayout
      displayName={props.displayName}
      icon={props.icon}
      title={gt`Sign in with ChatGPT`}
      description={gt`Bottega downloads Codex to ${{ environment: props.environmentLabel }} and keeps it up to date. You only need your ChatGPT account.`}
      actions={
        <ChatGptConnectionButton
          onClick={() => {
            props.onShowAll();
            props.onStartManagedSignIn();
          }}
        />
      }
      error={auth?.phase === "failed" ? auth.message : null}
    />
  );
}

function CliStep(props: StepProps & { readonly step: ProviderSetupStep }) {
  const gt = useGT();
  const { environmentId, environmentLabel, provider, displayName } = props;
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [checking, setChecking] = useState(false);
  const checkAgain = () => {
    setChecking(true);
    void refreshProviders({ environmentId, input: { instanceId: provider.instanceId } }).then(() =>
      setChecking(false),
    );
  };
  const os = serverConfig?.environment.platform.os;
  const command =
    serverConfig && os
      ? props.step === "install"
        ? providerInstallCommand(provider.driver, os)
        : isTerminalSetupDriver(provider.driver)
          ? resolveOnboardingProviderLoginCommand(provider, serverConfig.settings, os)
          : null
      : null;
  const title =
    props.step === "install"
      ? gt`Install ${{ provider: displayName }}`
      : gt`Sign in to ${{ provider: displayName }}`;
  const terminal =
    command && serverConfig ? (
      <div className="w-full text-left">
        <CommandTerminal
          key={command}
          environmentId={environmentId}
          providerInstanceId={provider.instanceId}
          cwd={serverConfig.cwd}
          command={command}
          keybindings={serverConfig.keybindings}
          label={title}
          onCommandFinished={checkAgain}
        />
      </div>
    ) : null;
  const checkAgainButton = (
    <Button size="sm" variant="outline" disabled={!canRefresh || checking} onClick={checkAgain}>
      <RefreshIcon refreshing={checking} />
      {checking ? gt`Checking…` : gt`Check again`}
    </Button>
  );
  const builtInCodex =
    provider.driver === "codex" && props.onUseBuiltInCodex ? (
      <ChatGptConnectionButton
        onClick={() => {
          void Promise.resolve(props.onUseBuiltInCodex?.()).then((error) => {
            if (!error) props.onShowAll();
          });
        }}
      />
    ) : null;

  let description: string;
  let actions: ReactNode = null;
  let extra: ReactNode = terminal;
  if (props.step === "install") {
    if (builtInCodex) {
      description = gt`Continue with ChatGPT to use Bottega's built-in Codex, or run the official installer on ${{ environment: environmentLabel }}.`;
      actions = builtInCodex;
    } else if (terminal) {
      description = gt`Run the official installer on ${{ environment: environmentLabel }}. Bottega checks again when it finishes.`;
    } else {
      description =
        provider.message ??
        gt`Install it on ${{ environment: environmentLabel }}, then check again.`;
      actions = checkAgainButton;
    }
  } else if (terminal) {
    description = gt`Run the sign-in command. It opens your browser, and Bottega checks again when it finishes.`;
  } else if (provider.setup?.canAuthenticate || provider.driver === "acpRegistry") {
    description = gt`After you sign in, the other settings appear here.`;
    extra = (
      <div className="w-full text-left">
        <ProviderAuthenticationSection
          environmentId={environmentId}
          environmentLabel={environmentLabel}
          instanceId={props.instanceId}
          provider={provider}
          readOnly={props.readOnly}
        />
      </div>
    );
  } else {
    description =
      provider.message ??
      gt`Sign in from a terminal on ${{ environment: environmentLabel }}, then check again.`;
    actions = checkAgainButton;
  }

  return (
    <SetupGateLayout
      displayName={displayName}
      icon={props.icon}
      title={title}
      description={description}
      actions={actions}
      extra={extra}
      wide={extra !== null}
    />
  );
}
