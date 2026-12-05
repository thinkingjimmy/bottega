/**
 * [INPUT]: A provider instance, its live snapshot, how it runs (CLI or Bottega's managed Codex), and the full provider settings as children.
 * [OUTPUT]: Until the provider can run, a screen with only its next step: install it, or sign in. The official installer and sign-in command run in Bottega's terminal where Bottega knows them; managed Codex starts its ChatGPT sign-in; Antigravity keeps its own in-app flow.
 * [POS]: Bottega's setup gate for every provider in the settings detail pane; the inherited panel wraps the editor with it.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type {
  AntigravityAuthMethod,
  EnvironmentId,
  ProviderInstanceId,
  ServerProvider,
} from "@t3tools/contracts";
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
import { AntigravitySetupGate } from "./AntigravitySetupGate";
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
  // Switches this Codex to Bottega's own copy and starts its ChatGPT sign-in, as onboarding does.
  readonly onUseBuiltInCodex?: (() => void) | undefined;
  // Starts the ChatGPT sign-in of an instance that already uses Bottega's own Codex.
  readonly onStartManagedSignIn: () => void;
  readonly children: ReactNode;
}

/** Settings of a provider that cannot run yet have no effect, so the pane shows only its next step. */
export function ProviderSetupGate(props: ProviderSetupGateProps) {
  const [showAll, setShowAll] = useState(false);
  if (props.provider?.driver === "antigravity") {
    return (
      <AntigravitySetupGate
        environmentId={props.environmentId}
        environmentLabel={props.environmentLabel}
        instanceId={props.instanceId}
        provider={props.provider}
        displayName={props.displayName}
        icon={props.icon}
        binaryPath={props.binaryPath}
        authMethod={props.antigravityAuthMethod}
        enabled={props.enabled}
        readOnly={props.readOnly}
      >
        {props.children}
      </AntigravitySetupGate>
    );
  }
  const step = providerSetupStep(props.provider, { managedCodex: props.managedCodex });
  if (showAll || props.readOnly || !props.enabled || step === null || !props.provider) {
    return props.children;
  }
  const leave = () => setShowAll(true);
  return props.managedCodex ? (
    <ManagedCodexStep {...props} provider={props.provider} onShowAll={leave} />
  ) : (
    <CliStep {...props} provider={props.provider} step={step} onShowAll={leave} />
  );
}

type StepProps = ProviderSetupGateProps & {
  readonly provider: ServerProvider;
  readonly onShowAll: () => void;
};

function footerLabel(
  provider: ServerProvider,
  environmentLabel: string,
  gt: ReturnType<typeof useGT>,
) {
  return provider.installed && provider.version
    ? gt`Installed ${{ version: provider.version }} on ${{ environment: environmentLabel }}`
    : environmentLabel;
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
      footer={footerLabel(props.provider, props.environmentLabel, gt)}
      onShowAll={props.onShowAll}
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
          props.onShowAll();
          props.onUseBuiltInCodex?.();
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
      footer={footerLabel(provider, environmentLabel, gt)}
      onShowAll={props.onShowAll}
    />
  );
}
