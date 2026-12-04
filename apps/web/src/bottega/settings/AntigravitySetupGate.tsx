/**
 * [INPUT]: An Antigravity instance, its live provider snapshot, and the full provider settings as children.
 * [OUTPUT]: A focused screen with the one next setup step (install, then Google sign-in) until the provider is ready.
 * [POS]: Bottega's setup gate in the provider settings detail pane; the inherited panel wraps the editor with it.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type {
  AntigravityAuthMethod,
  EnvironmentId,
  ProviderInstanceId,
  ServerProvider,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LoaderIcon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { isWebUrl } from "../../browser/webUrl";
import { ProviderSetupSection } from "../../components/settings/ProviderSetupSection";
import { Button } from "../../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../components/ui/collapsible";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty";
import { Input } from "../../components/ui/input";
import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";
import { m } from "../../i18n/messages";
import { ensureLocalApi } from "../../localApi";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

interface AntigravitySetupGateProps {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly instanceId: ProviderInstanceId;
  readonly provider: ServerProvider | undefined;
  readonly displayName: string;
  readonly icon: ReactNode;
  readonly binaryPath: string | undefined;
  readonly authMethod: AntigravityAuthMethod;
  readonly enabled: boolean;
  readonly readOnly: boolean;
  readonly children: ReactNode;
}

/** Google sign-in is the only method the focused screen draws; API keys keep the full settings. */
function antigravityUsesGoogleSignIn(authMethod: AntigravityAuthMethod): boolean {
  return authMethod === "oauth-personal" || authMethod === "oauth-business";
}

export function isAntigravitySignedIn(provider: ServerProvider | undefined): boolean {
  return provider?.auth.status === "authenticated";
}

/**
 * Settings for an Antigravity that cannot run yet have no effect, so the pane shows only the next
 * step. "Show all settings" leaves the gate for the binary path, the device, and other fixes.
 */
export function AntigravitySetupGate(props: AntigravitySetupGateProps) {
  const [showAll, setShowAll] = useState(false);
  const gated =
    !showAll &&
    !props.readOnly &&
    props.enabled &&
    props.provider !== undefined &&
    props.provider.enabled &&
    props.provider.setup !== undefined &&
    antigravityUsesGoogleSignIn(props.authMethod) &&
    !isAntigravitySignedIn(props.provider);
  if (!gated || props.provider === undefined) return props.children;
  return (
    <AntigravitySetupFocus
      {...props}
      provider={props.provider}
      onShowAll={() => setShowAll(true)}
    />
  );
}

function AntigravitySetupFocus({
  environmentId,
  environmentLabel,
  instanceId,
  provider,
  displayName,
  icon,
  binaryPath,
  authMethod,
  children,
  onShowAll,
}: AntigravitySetupGateProps & {
  readonly provider: ServerProvider;
  readonly onShowAll: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const target = { environmentId, input: { instanceId } };
  const authQuery = useEnvironmentQuery(serverEnvironment.providerAuthState(target), messages);
  const installQuery = useEnvironmentQuery(
    serverEnvironment.providerInstallState(target),
    messages,
  );
  const commandOptions = { reportFailure: false, reportDefect: false };
  const startInstall = useAtomCommand(serverEnvironment.startProviderInstall, commandOptions);
  const cancelInstall = useAtomCommand(serverEnvironment.cancelProviderInstall, commandOptions);
  const startAuth = useAtomCommand(serverEnvironment.startProviderAuth, commandOptions);
  const respondAuth = useAtomCommand(serverEnvironment.respondProviderAuth, commandOptions);
  const completeAuth = useAtomCommand(serverEnvironment.completeProviderAuth, commandOptions);
  const cancelAuth = useAtomCommand(serverEnvironment.cancelProviderAuth, commandOptions);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");

  const auth = authQuery.data;
  const installation = installQuery.data;
  const interaction = auth?.interaction;
  const installActive =
    installation?.phase === "downloading" ||
    installation?.phase === "extracting" ||
    installation?.phase === "verifying";
  const usesCustomBinary = Boolean(binaryPath?.trim());
  const installed =
    provider.installed || (!usesCustomBinary && installation?.installedVersion != null);
  const authActive =
    auth?.phase === "starting" || auth?.phase === "waiting" || auth?.phase === "verifying";
  const url =
    interaction?.type === "browser" || interaction?.type === "deviceCode"
      ? interaction.url
      : auth?.authorizationUrl;
  const acceptsCallback =
    url !== null &&
    url !== undefined &&
    (interaction?.type === "browser" ? interaction.acceptsCallback : !interaction);

  async function run(request: () => Promise<AtomCommandResult<unknown, unknown>>) {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    const settled = await settlePromise(request);
    pendingRef.current = false;
    setPending(false);
    if (settled._tag === "Failure") {
      setError(gt`Provider setup failed. Try again.`);
      return false;
    }
    if (settled.value._tag === "Success") return true;
    if (!isAtomCommandInterrupted(settled.value)) {
      const failure = squashAtomCommandFailure(settled.value);
      setError(
        failure instanceof Error
          ? (thrownErrorMessage(failure, m) ?? failure.message)
          : gt`Provider setup failed. Try again.`,
      );
    }
    return false;
  }

  async function acceptBrowserConsent() {
    if (interaction?.type !== "browser" || !interaction.requiresConsent || !auth?.flowId) {
      return true;
    }
    return run(() =>
      respondAuth({
        environmentId,
        input: {
          instanceId,
          flowId: auth.flowId!,
          interactionId: interaction.id,
          response: { type: "browser", action: "accept" },
        },
      }),
    );
  }

  async function openBrowser() {
    if (!url) return;
    if (!isWebUrl(url)) {
      setError(gt`This sign-in link is not a web address, so it was not opened.`);
      return;
    }
    const requiresConsent = interaction?.type === "browser" && interaction.requiresConsent;
    // Reserve the tab before awaiting consent; browsers block later opens.
    const reserved = requiresConsent && !window.desktopBridge ? window.open("", "_blank") : null;
    if (reserved) reserved.opener = null;
    try {
      if (!(await acceptBrowserConsent())) {
        reserved?.close();
        return;
      }
      if (reserved) reserved.location.href = url;
      else await ensureLocalApi().shell.openExternal(url);
    } catch {
      reserved?.close();
      setError(gt`Could not open the sign-in page. Copy the link and open it in your browser.`);
    }
  }

  const fallback = (
    <div className="w-full text-left">
      <ProviderSetupSection
        environmentId={environmentId}
        environmentLabel={environmentLabel}
        instanceId={instanceId}
        provider={provider}
        binaryPath={binaryPath}
        authMethod={authMethod}
        enabled
        readOnly={false}
        onEnable={() => undefined}
        presentation="onboarding"
      />
    </div>
  );

  const busyIcon = <LoaderIcon className="animate-spin" />;
  let media: ReactNode = icon;
  let title: string;
  let description: ReactNode;
  let actions: ReactNode = null;
  let extra: ReactNode = null;

  if (authQuery.error || installQuery.error) {
    // The full settings show the query error with its retry action.
    return children;
  }
  if (installActive) {
    media = busyIcon;
    title = gt`Installing ${{ provider: displayName }}`;
    description = (
      <span className="tabular-nums">
        {installation.phase === "downloading" && installation.totalBytes
          ? gt`Downloading ${{ downloaded: (installation.downloadedBytes / 1_000_000).toFixed(1) }} MB of ${{ total: (installation.totalBytes / 1_000_000).toFixed(1) }} MB.`
          : installation.phase === "extracting"
            ? gt`Extracting Antigravity.`
            : gt`Checking the downloaded runtime.`}
      </span>
    );
    extra =
      installation.phase === "downloading" && installation.totalBytes ? (
        <progress
          aria-label={gt`Antigravity download`}
          className="block h-1 w-64 appearance-none overflow-hidden rounded-full bg-muted forced-colors:border [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
          value={installation.downloadedBytes}
          max={installation.totalBytes}
        />
      ) : null;
    actions = installation.operationId ? (
      <Button
        size="sm"
        variant="ghost-muted"
        disabled={pending}
        onClick={() => {
          const operationId = installation.operationId;
          if (!operationId) return;
          void run(() => cancelInstall({ environmentId, input: { instanceId, operationId } }));
        }}
      >
        <T>Cancel installation</T>
      </Button>
    ) : null;
  } else if (!installed) {
    if (usesCustomBinary || !provider.setup?.canInstall) return children;
    title = gt`Install ${{ provider: displayName }}`;
    description = gt`Bottega downloads it to ${{ environment: environmentLabel }} and keeps it up to date.`;
    actions = (
      <Button
        disabled={pending || installation === null}
        onClick={() => void run(() => startInstall(target))}
      >
        <DownloadIcon />
        {installation?.phase === "failed" || installation?.phase === "cancelled"
          ? gt`Retry installation`
          : gt`Install`}
      </Button>
    );
    if (installation?.phase === "failed" && installation.message) {
      extra = <p className="text-xs text-destructive">{installation.message}</p>;
    }
  } else if (provider.auth.status === "unknown" && auth?.phase === "succeeded") {
    // Signed in; the provider snapshot reports it on its next refresh.
    return children;
  } else if (
    (auth?.methods?.length ?? 0) > 1 ||
    (authActive && interaction != null && interaction.type !== "browser")
  ) {
    // Method pickers, terminals, credentials and device codes keep the full sign-in controls.
    title = gt`Sign in to ${{ provider: displayName }}`;
    description = gt`After you sign in, the other settings appear here.`;
    extra = fallback;
  } else if (auth?.phase === "verifying") {
    media = busyIcon;
    title = gt`Checking your account…`;
    description = gt`This usually takes a few seconds.`;
  } else if (authActive) {
    media = busyIcon;
    title = gt`Finish signing in in your browser`;
    description =
      auth?.phase === "starting"
        ? (auth.message ?? gt`Starting sign-in…`)
        : gt`The sign-in page is open in your browser. This page continues when you finish.`;
    actions = (
      <>
        {url ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => void openBrowser()}>
            <ExternalLinkIcon />
            <T>Open again</T>
          </Button>
        ) : null}
        {auth?.flowId ? (
          <Button
            size="sm"
            variant="ghost-muted"
            disabled={pending}
            onClick={() =>
              void run(() =>
                cancelAuth({ environmentId, input: { instanceId, flowId: auth.flowId! } }),
              )
            }
          >
            <T>Cancel</T>
          </Button>
        ) : null}
      </>
    );
    extra = url ? (
      <Collapsible className="w-full">
        <CollapsibleTrigger className="group mx-auto flex items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 transition-transform group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
          <T>Sign-in page not opening or stuck?</T>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="grid gap-3 pt-3 text-left text-xs text-muted-foreground">
            <div className="flex items-center justify-between gap-3">
              <T>Open the sign-in link in another browser.</T>
              <Button
                size="xs"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  // Copy during the click to keep clipboard activation; consent is recorded after.
                  const copied = writeTextToClipboard(url, {
                    target: "Provider sign-in link",
                    unavailableMessage: msg(
                      "Clipboard API is unavailable while copying Provider sign-in link.",
                    ),
                    failureMessage: msg("Failed to copy Provider sign-in link to the clipboard."),
                  });
                  void (async () => {
                    await copied;
                    await acceptBrowserConsent();
                  })().catch(() => setError(gt`Could not copy the sign-in link.`));
                }}
              >
                <CopyIcon />
                <T>Copy link</T>
              </Button>
            </div>
            {acceptsCallback ? (
              <form
                className="grid gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!auth?.flowId || !callbackUrl.trim()) return;
                  void run(() =>
                    completeAuth({
                      environmentId,
                      input: { instanceId, flowId: auth.flowId!, callbackUrl },
                    }),
                  ).then((sent) => {
                    if (sent) setCallbackUrl("");
                  });
                }}
              >
                <label htmlFor={`antigravity-callback-${instanceId}`}>
                  <T>If the final localhost page does not load, paste its full URL here.</T>
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id={`antigravity-callback-${instanceId}`}
                    size="sm"
                    type="url"
                    autoComplete="off"
                    maxLength={16_384}
                    value={callbackUrl}
                    disabled={pending}
                    onChange={(event) => setCallbackUrl(event.target.value)}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={pending || !callbackUrl.trim()}
                  >
                    <T>Continue</T>
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    ) : null;
  } else {
    title = gt`Sign in with Google`;
    description = gt`Sign in to use ${{ provider: displayName }}. The other settings appear after you sign in.`;
    actions = (
      <Button
        disabled={pending || auth === null || !provider.setup?.canAuthenticate}
        onClick={() => void run(() => startAuth({ environmentId, input: { instanceId } }))}
      >
        {auth?.phase === "failed" || auth?.phase === "cancelled" ? gt`Retry sign-in` : gt`Sign in`}
      </Button>
    );
    if (auth?.phase === "failed" && auth.message) {
      extra = <p className="text-xs text-destructive">{auth.message}</p>;
    }
  }

  return (
    <section
      aria-label={displayName}
      className="flex flex-col @min-[48rem]/providers:min-h-[max(29rem,calc(min(44rem,100dvh-11rem)-2.5rem))]"
    >
      <h2 className="flex min-h-7 items-center gap-2 text-base font-semibold text-foreground">
        {icon}
        {displayName}
      </h2>
      <Empty size="compact" className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">{media}</EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
          {extra}
          {error ? (
            <p role="alert" className="text-xs text-destructive [overflow-wrap:anywhere]">
              {error}
            </p>
          ) : null}
        </EmptyContent>
      </Empty>
      <p className="text-center text-xs text-muted-foreground">
        {installed && provider.version
          ? gt`Installed ${{ version: provider.version }} on ${{ environment: environmentLabel }}`
          : environmentLabel}
        {" · "}
        <Button size="xs" variant="link" onClick={onShowAll}>
          <T>Show all settings</T>
        </Button>
      </p>
    </section>
  );
}
