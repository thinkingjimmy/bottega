/**
 * [INPUT]: The selected Antigravity instance, its config, environment permissions, provider install/auth queries and commands, and AgentSetupDialogParts.
 * [OUTPUT]: OnboardingAntigravitySetup — Scheme A standard settings-aligned dialog content (header, body, footer) for installing and signing in to Antigravity CLI during onboarding.
 * [POS]: Rendered inside AgentSetupDialog when the user clicks Set up on the Antigravity CLI row in WelcomePage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  AntigravitySettings,
  type EnvironmentId,
  type ProviderAuthRespondInput,
  type ProviderAuthResponse,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { CircleAlertIcon, DownloadIcon, ExternalLinkIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { lazy, Suspense, useRef, useState } from "react";

import { isWebUrl } from "../../browser/webUrl";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { DialogAction, DialogFooter, DialogPanel } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { useCopyToClipboard, writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { m } from "../../i18n/messages";
import { ensureLocalApi } from "../../localApi";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  AgentDialogHeader,
  AgentSetupInfoCard,
  AgentSetupProgress,
  AgentSetupStatusBadge,
  AgentWaitingAuthCard,
} from "./AgentSetupDialogParts";

const ProviderAuthTerminal = lazy(() => import("../../components/settings/ProviderAuthTerminal"));

const decodeSettings = Schema.decodeUnknownOption(AntigravitySettings);

export function OnboardingAntigravitySetup({
  agent,
  environmentId,
  environmentLabel,
  provider,
  config,
  readOnly,
  onEnable,
}: {
  readonly agent: string;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly provider: ServerProvider;
  readonly config: unknown;
  readonly readOnly: boolean;
  readonly onEnable: () => void;
}) {
  const gt = useGT();
  const title = gt`Set up ${{ agent }}`;
  const settings = Option.getOrUndefined(decodeSettings(config));

  if (readOnly) {
    return (
      <>
        <AgentDialogHeader
          driver={provider.driver}
          agent={agent}
          title={title}
          description={gt`Provider setup is read-only on this connection.`}
        />
        <DialogPanel>
          <AgentSetupInfoCard
            title={gt`Setup unavailable`}
            description={gt`Connect with provider management permissions to install or sign in to Antigravity CLI.`}
          />
        </DialogPanel>
      </>
    );
  }

  if (provider.setup === undefined) {
    return (
      <>
        <AgentDialogHeader
          driver={provider.driver}
          agent={agent}
          title={title}
          description={gt`Update this environment to manage Antigravity.`}
        />
        <DialogPanel>
          <AgentSetupInfoCard
            title={gt`Update required`}
            description={gt`This environment runs an older server that cannot install Antigravity automatically.`}
          />
        </DialogPanel>
      </>
    );
  }

  return (
    <AntigravitySetupDialogContent
      key={`${environmentId}:${provider.instanceId}`}
      agent={agent}
      title={title}
      environmentId={environmentId}
      environmentLabel={environmentLabel}
      provider={provider}
      binaryPath={settings?.binaryPath}
      onEnable={onEnable}
    />
  );
}

function AntigravitySetupDialogContent({
  agent,
  title,
  environmentId,
  environmentLabel,
  provider,
  binaryPath,
  onEnable,
}: {
  readonly agent: string;
  readonly title: string;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly provider: ServerProvider;
  readonly binaryPath: string | undefined;
  readonly onEnable: () => void;
}) {
  const gt = useGT();
  const instanceId = provider.instanceId;
  const target = { environmentId, input: { instanceId } };
  const authQuery = useEnvironmentQuery(serverEnvironment.providerAuthState(target), useMessages());
  const installQuery = useEnvironmentQuery(
    serverEnvironment.providerInstallState(target),
    useMessages(),
  );
  const auth = authQuery.data;
  const installation = installQuery.data;

  const commandOptions = { reportFailure: false, reportDefect: false };
  const startInstall = useAtomCommand(serverEnvironment.startProviderInstall, commandOptions);
  const cancelInstall = useAtomCommand(serverEnvironment.cancelProviderInstall, commandOptions);
  const startAuth = useAtomCommand(serverEnvironment.startProviderAuth, commandOptions);
  const respondAuth = useAtomCommand(serverEnvironment.respondProviderAuth, commandOptions);
  const completeAuth = useAtomCommand(serverEnvironment.completeProviderAuth, commandOptions);
  const cancelAuth = useAtomCommand(serverEnvironment.cancelProviderAuth, commandOptions);

  const { copyToClipboard: copyErrorText, isCopied: isErrorCopied } = useCopyToClipboard();
  const [linkCopied, setLinkCopied] = useState(false);
  const [methodId, setMethodId] = useState("");
  const [draft, setDraft] = useState({ id: "", values: {} as Record<string, string> });
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const terminalQueue = useRef<ProviderAuthRespondInput[]>([]);
  const terminalSending = useRef(false);

  const interaction = auth?.interaction;
  const authActive =
    auth?.phase === "starting" || auth?.phase === "waiting" || auth?.phase === "verifying";
  const installActive =
    installation?.phase === "downloading" ||
    installation?.phase === "extracting" ||
    installation?.phase === "verifying";
  const usesCustomBinary = Boolean(binaryPath?.trim());
  const installed =
    provider.installed || (!usesCustomBinary && installation?.installedVersion != null);
  const queryError = authQuery.error ?? installQuery.error;
  const actionsDisabled = pendingLabel !== null || queryError !== null;
  const usesCredentials =
    provider.auth.type === "gemini-api-key" || provider.auth.type === "agent-platform";
  const needsExternalSetup = !authActive && provider.setup?.canAuthenticate === false;
  const draftId = `${auth?.flowId ?? ""}:${interaction?.id ?? ""}`;
  const values = draft.id === draftId ? draft.values : {};
  const url =
    interaction?.type === "browser" || interaction?.type === "deviceCode"
      ? interaction.url
      : auth?.authorizationUrl;

  async function runCommand<A, E>(
    label: string,
    request: () => Promise<AtomCommandResult<A, E>>,
    fallbackError: string,
  ): Promise<boolean> {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPendingLabel(label);
    setError(null);
    const settled = await settlePromise(request);
    pendingRef.current = false;
    setPendingLabel(null);
    if (settled._tag === "Failure") {
      setError(fallbackError);
      return false;
    }
    const result = settled.value;
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setError(
          failure instanceof Error
            ? (thrownErrorMessage(failure, m) ?? failure.message)
            : fallbackError,
        );
      }
      return false;
    }
    return true;
  }

  async function sendAuthResponse(response: ProviderAuthResponse) {
    if (!auth?.flowId || !interaction) return false;
    return runCommand(
      gt`Sending sign-in response`,
      () =>
        respondAuth({
          environmentId,
          input: { instanceId, flowId: auth.flowId!, interactionId: interaction.id, response },
        }),
      gt`Provider sign-in failed. Try again.`,
    );
  }

  async function openBrowser() {
    if (!url) return;
    if (!isWebUrl(url)) {
      setError(gt`This sign-in link is not a web address, so it was not opened.`);
      return;
    }
    const requiresConsent = interaction?.type === "browser" && interaction.requiresConsent;
    const pending = requiresConsent && !window.desktopBridge ? window.open("", "_blank") : null;
    if (pending) pending.opener = null;
    if (requiresConsent && !(await sendAuthResponse({ type: "browser", action: "accept" }))) {
      pending?.close();
      return;
    }
    const opened = await settlePromise(async () => {
      if (pending) pending.location.href = url;
      else await ensureLocalApi().shell.openExternal(url);
    });
    if (opened._tag === "Failure") {
      pending?.close();
      setError(gt`Could not open the sign-in page. Copy the link and open it in your browser.`);
      return;
    }
    setError(null);
  }

  function copySignInLink() {
    if (!url) return;
    const copied = writeTextToClipboard(url, {
      target: "Provider sign-in link",
      unavailableMessage: msg("Clipboard API is unavailable while copying Provider sign-in link."),
      failureMessage: msg("Failed to copy Provider sign-in link to the clipboard."),
    });
    void settlePromise(async () => {
      await copied;
      setLinkCopied(true);
      if (interaction?.type === "browser" && interaction.requiresConsent) {
        await sendAuthResponse({ type: "browser", action: "accept" });
      }
    }).then((result) => {
      if (result._tag === "Failure") {
        setError(gt`Could not copy the sign-in link.`);
      }
    });
  }

  function updateDraft(name: string, value: string) {
    setDraft({ id: draftId, values: { ...values, [name]: value } });
  }

  // Step 1: Installation (not yet installed or actively installing).
  const inInstallStep = !provider.installed || installActive;

  if (inInstallStep) {
    const installFailure =
      error ?? queryError ?? (installation?.phase === "failed" ? installation.message : null);

    if (installActive) {
      const phaseLabel =
        installation.phase === "downloading"
          ? gt`Downloading Antigravity CLI`
          : installation.phase === "extracting"
            ? gt`Extracting Antigravity…`
            : gt`Verifying downloaded runtime…`;
      const downloadDetail =
        installation.phase === "downloading"
          ? installation.totalBytes === null
            ? gt`${{ downloaded: (installation.downloadedBytes / 1_000_000).toFixed(1) }} MB`
            : gt`${{ downloaded: (installation.downloadedBytes / 1_000_000).toFixed(1) }} / ${{ total: (installation.totalBytes / 1_000_000).toFixed(1) }} MB`
          : undefined;
      return (
        <>
          <AgentDialogHeader
            driver={provider.driver}
            agent={agent}
            title={title}
            description={gt`Bottega downloads and manages Antigravity CLI on this computer, then signs in with your Google account.`}
          />
          <DialogPanel>
            <AgentSetupProgress
              label={phaseLabel}
              detail={downloadDetail}
              value={
                installation.phase === "downloading" ? installation.downloadedBytes : undefined
              }
              max={
                installation.phase === "downloading"
                  ? (installation.totalBytes ?? undefined)
                  : undefined
              }
              ariaLabel={gt`Antigravity download`}
              note={gt`Keep Bottega open while installing. Sign-in starts right after.`}
            />
          </DialogPanel>
          {installation.operationId ? (
            <DialogFooter>
              <Button
                variant="outline"
                disabled={actionsDisabled}
                onClick={() => {
                  const operationId = installation.operationId;
                  if (!operationId) return;
                  void runCommand(
                    gt`Cancelling installation`,
                    () => cancelInstall({ environmentId, input: { instanceId, operationId } }),
                    gt`Could not cancel installation.`,
                  );
                }}
              >
                <T>Cancel installation</T>
              </Button>
            </DialogFooter>
          ) : null}
        </>
      );
    }

    if (installFailure) {
      return (
        <>
          <AgentDialogHeader
            driver={provider.driver}
            agent={agent}
            title={title}
            description={gt`Could not download Antigravity CLI. Check your network or proxy settings and try again.`}
          />
          <DialogPanel>
            <Alert variant="error">
              <CircleAlertIcon />
              <AlertTitle>{gt`Could not download Antigravity CLI`}</AlertTitle>
              <AlertDescription>
                <code className="font-mono text-xs break-words whitespace-pre-wrap">
                  {installFailure}
                </code>
              </AlertDescription>
            </Alert>
          </DialogPanel>
          <DialogFooter className="sm:justify-start">
            <Button
              variant="ghost-muted"
              className="-ml-3"
              onClick={() => copyErrorText(installFailure)}
            >
              {isErrorCopied ? gt`Copied` : gt`Copy error`}
            </Button>
            <span className="flex-1" />
            {queryError ? (
              <DialogAction
                onClick={() => {
                  authQuery.refresh();
                  installQuery.refresh();
                }}
              >
                <T>Retry setup status</T>
              </DialogAction>
            ) : provider.setup?.canInstall ? (
              <DialogAction
                disabled={actionsDisabled || authActive}
                onClick={() =>
                  void runCommand(
                    gt`Starting installation`,
                    () => startInstall(target),
                    gt`Provider setup failed. Try again.`,
                  )
                }
              >
                <DownloadIcon className="size-3.5" />
                {gt`Retry installation`}
              </DialogAction>
            ) : null}
          </DialogFooter>
        </>
      );
    }

    const installMeta = usesCustomBinary
      ? provider.enabled
        ? gt`The configured Antigravity runtime is unavailable. Installing keeps your custom binary path.`
        : gt`The configured Antigravity runtime has not been checked yet.`
      : !provider.setup?.canInstall
        ? gt`Automatic installation is unavailable here. Set a binary path in Settings or use another environment.`
        : installation?.totalBytes
          ? gt`Managed local runtime · ~${{ size: Math.ceil(installation.totalBytes / 1_000_000) }} MB · Installed on this computer.`
          : gt`Managed local runtime · Installed on this computer.`;

    const installButtonLabel = installation?.installedVersion
      ? installation.version && installation.version !== installation.installedVersion
        ? gt`Update Antigravity`
        : gt`Reinstall Antigravity`
      : installation?.phase === "cancelled"
        ? gt`Retry installation`
        : installed
          ? gt`Install managed runtime`
          : gt`Install Antigravity`;

    return (
      <>
        <AgentDialogHeader
          driver={provider.driver}
          agent={agent}
          title={title}
          description={gt`Bottega downloads and manages Antigravity CLI on this computer, then signs in with your Google account.`}
        />
        <DialogPanel>
          <p className="sr-only" role="status">
            {pendingLabel ? `${pendingLabel}.` : null}
          </p>
          <AgentSetupInfoCard title={gt`Managed Antigravity CLI`} description={installMeta} />
        </DialogPanel>
        {provider.setup?.canInstall ? (
          <DialogFooter>
            <DialogAction
              disabled={actionsDisabled || authActive}
              onClick={() =>
                void runCommand(
                  gt`Starting installation`,
                  () => startInstall(target),
                  gt`Provider setup failed. Try again.`,
                )
              }
            >
              <DownloadIcon className="size-3.5" />
              {installButtonLabel}
            </DialogAction>
          </DialogFooter>
        ) : null}
      </>
    );
  }

  // Step 2: Installed — Sign in / Auth active / Auth failed.
  const authFailure = error ?? queryError ?? (auth?.phase === "failed" ? auth.message : null);
  const installedVersion = installation?.installedVersion ?? provider.version;
  const acceptsCallback = Boolean(
    url && (interaction?.type === "browser" ? interaction.acceptsCallback : !interaction),
  );

  if (authActive) {
    const waitingHeaderDesc =
      interaction?.type === "terminal"
        ? gt`Complete sign-in in the terminal below.`
        : interaction?.type === "credentials"
          ? gt`Enter your credentials below to connect Antigravity CLI.`
          : gt`Finish signing in with Google in your browser.`;
    const statusTitle =
      auth?.phase === "starting"
        ? (auth.message ?? (usesCredentials ? gt`Connecting…` : gt`Starting sign-in…`))
        : auth?.phase === "verifying"
          ? usesCredentials
            ? gt`Checking credentials and loading models…`
            : gt`Checking your account…`
          : gt`Waiting for browser sign-in…`;

    return (
      <>
        <AgentDialogHeader
          driver={provider.driver}
          agent={agent}
          title={title}
          description={waitingHeaderDesc}
        />
        <DialogPanel>
          {interaction?.type === "terminal" ? (
            <Suspense
              fallback={
                <p className="text-xs text-muted-foreground">
                  <T>Loading sign-in terminal…</T>
                </p>
              }
            >
              <ProviderAuthTerminal
                key={`${auth?.flowId}:${interaction.id}`}
                output={interaction.output}
                outputOffset={interaction.outputOffset}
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
                      interactionId: interaction.id,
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
          ) : interaction?.type === "credentials" ? (
            <form
              id={`antigravity-credentials-${instanceId}`}
              className="grid gap-3 text-sm"
              onSubmit={(event) => {
                event.preventDefault();
                void sendAuthResponse({ type: "credentials", values }).then((sent) => {
                  if (sent) setDraft({ id: "", values: {} });
                });
              }}
            >
              {interaction.fields.map((field) => (
                <label
                  key={field.name}
                  className="grid gap-1.5 text-xs font-medium text-foreground"
                >
                  {field.label}
                  <Input
                    size="sm"
                    type={field.secret ? "password" : "text"}
                    autoComplete="off"
                    value={values[field.name] ?? ""}
                    disabled={actionsDisabled}
                    maxLength={16_384}
                    onChange={(event) => updateDraft(field.name, event.target.value)}
                  />
                </label>
              ))}
            </form>
          ) : (
            <AgentWaitingAuthCard
              statusTitle={statusTitle}
              statusDescription={gt`Bottega will continue automatically once authorization completes.`}
              copyLink={
                url
                  ? {
                      onCopy: copySignInLink,
                      isCopied: linkCopied,
                      disabled: actionsDisabled,
                    }
                  : null
              }
              callback={
                acceptsCallback
                  ? {
                      inputId: `provider-callback-${instanceId}`,
                      ariaLabel: gt`Sign-in callback URL`,
                      value: values.callback ?? "",
                      disabled: actionsDisabled,
                      onChange: (next) => updateDraft("callback", next),
                      onSubmit: (event) => {
                        event.preventDefault();
                        if (!auth?.flowId || !values.callback?.trim()) return;
                        void runCommand(
                          gt`Completing sign-in`,
                          () =>
                            completeAuth({
                              environmentId,
                              input: {
                                instanceId,
                                flowId: auth.flowId!,
                                callbackUrl: values.callback!,
                              },
                            }),
                          gt`Provider sign-in failed. Try again.`,
                        ).then((sent) => {
                          if (sent) setDraft({ id: "", values: {} });
                        });
                      },
                    }
                  : null
              }
            >
              {interaction?.type === "deviceCode" ? (
                <p className="pt-1 text-xs text-muted-foreground">
                  <T>
                    Enter code{" "}
                    <code className="select-all font-mono text-foreground">
                      <Var>{interaction.userCode}</Var>
                    </code>{" "}
                    in your browser.
                  </T>
                </p>
              ) : null}
            </AgentWaitingAuthCard>
          )}
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter className="sm:justify-start">
          {auth?.flowId ? (
            <Button
              variant="ghost-muted"
              className="-ml-3"
              disabled={actionsDisabled}
              onClick={() =>
                void runCommand(
                  gt`Cancelling sign-in`,
                  () => cancelAuth({ environmentId, input: { instanceId, flowId: auth.flowId! } }),
                  gt`Could not cancel sign-in.`,
                )
              }
            >
              <T>Cancel sign-in</T>
            </Button>
          ) : null}
          <span className="flex-1" />
          {interaction?.type === "credentials" ? (
            <DialogAction
              type="submit"
              form={`antigravity-credentials-${instanceId}`}
              disabled={actionsDisabled}
            >
              <T>Connect</T>
            </DialogAction>
          ) : url ? (
            <Button variant="outline" disabled={actionsDisabled} onClick={() => void openBrowser()}>
              <ExternalLinkIcon className="size-3.5" />
              <T>Reopen browser</T>
            </Button>
          ) : null}
        </DialogFooter>
      </>
    );
  }

  if (authFailure) {
    return (
      <>
        <AgentDialogHeader
          driver={provider.driver}
          agent={agent}
          title={title}
          description={gt`Sign-in didn't finish. Check your network or account and try again.`}
        />
        <DialogPanel>
          <Alert variant="error">
            <CircleAlertIcon />
            <AlertTitle>{gt`Sign-in failed`}</AlertTitle>
            <AlertDescription>
              <code className="font-mono text-xs break-words whitespace-pre-wrap">
                {authFailure}
              </code>
            </AlertDescription>
          </Alert>
        </DialogPanel>
        <DialogFooter className="sm:justify-start">
          <Button
            variant="ghost-muted"
            className="-ml-3"
            onClick={() => copyErrorText(authFailure)}
          >
            {isErrorCopied ? gt`Copied` : gt`Copy error`}
          </Button>
          <span className="flex-1" />
          {queryError ? (
            <DialogAction
              onClick={() => {
                authQuery.refresh();
                installQuery.refresh();
              }}
            >
              <T>Retry setup status</T>
            </DialogAction>
          ) : (
            <DialogAction
              disabled={actionsDisabled || !provider.enabled || !auth}
              onClick={() => {
                setLinkCopied(false);
                void runCommand(
                  gt`Starting sign-in`,
                  () =>
                    startAuth({
                      environmentId,
                      input: {
                        instanceId,
                        ...(methodId && auth?.methods?.some((method) => method.id === methodId)
                          ? { methodId }
                          : {}),
                      },
                    }),
                  gt`Provider sign-in failed. Try again.`,
                );
              }}
            >
              {usesCredentials ? gt`Retry connection` : gt`Retry sign-in`}
            </DialogAction>
          )}
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <AgentDialogHeader
        driver={provider.driver}
        agent={agent}
        title={title}
        description={
          usesCredentials
            ? gt`Antigravity CLI is installed. Connect your credentials to load available models.`
            : gt`Antigravity CLI is installed. Sign in with your Google account to start chatting in Bottega.`
        }
      />
      <DialogPanel>
        <AgentSetupInfoCard
          title={usesCredentials ? gt`Credentials` : gt`Google account`}
          badge={
            <AgentSetupStatusBadge>
              {installedVersion ? gt`Installed v${{ version: installedVersion }}` : gt`Installed`}
            </AgentSetupStatusBadge>
          }
          description={
            needsExternalSetup
              ? gt`No in-app sign-in advertised. Follow the provider's docs to finish setup.`
              : usesCredentials
                ? gt`Connect on ${{ environment: environmentLabel }} to load models.`
                : gt`Sign in on ${{ environment: environmentLabel }} to load available models.`
          }
        >
          {(auth?.methods?.length ?? 0) > 1 ? (
            <div className="pt-1.5">
              <Select
                value={auth?.methods?.some((method) => method.id === methodId) ? methodId : ""}
                disabled={actionsDisabled}
                onValueChange={(value) => setMethodId(value ?? "")}
              >
                <SelectTrigger size="sm" aria-label={gt`Sign-in method`} className="w-full sm:w-52">
                  <SelectValue>
                    {auth?.methods?.find((method) => method.id === methodId)?.name ??
                      gt`Provider default`}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="">
                    <T>Provider default</T>
                  </SelectItem>
                  {auth?.methods?.map((method) => (
                    <SelectItem key={method.id} value={method.id}>
                      {method.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          ) : null}
        </AgentSetupInfoCard>
      </DialogPanel>
      <DialogFooter>
        {!provider.enabled ? (
          <DialogAction onClick={onEnable}>
            <T>Enable Antigravity</T>
          </DialogAction>
        ) : needsExternalSetup && provider.setup?.documentationUrl ? (
          <DialogAction
            render={<a href={provider.setup.documentationUrl} target="_blank" rel="noreferrer" />}
          >
            <ExternalLinkIcon className="size-3.5" />
            <T>Open docs</T>
          </DialogAction>
        ) : !needsExternalSetup && provider.setup?.canAuthenticate !== false ? (
          <DialogAction
            disabled={actionsDisabled || !auth}
            onClick={() => {
              setLinkCopied(false);
              void runCommand(
                gt`Starting sign-in`,
                () =>
                  startAuth({
                    environmentId,
                    input: {
                      instanceId,
                      ...(methodId && auth?.methods?.some((method) => method.id === methodId)
                        ? { methodId }
                        : {}),
                    },
                  }),
                gt`Provider sign-in failed. Try again.`,
              );
            }}
          >
            <ExternalLinkIcon className="size-3.5" />
            {usesCredentials ? gt`Connect` : gt`Sign in`}
          </DialogAction>
        ) : null}
      </DialogFooter>
    </>
  );
}
