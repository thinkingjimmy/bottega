/**
 * [INPUT]: The selected host, the Bottega account, and the goal and method the person chose.
 * [OUTPUT]: The connection guide: goal cards and steps that advance on live account, network, and device state.
 * [POS]: The unconnected and add-device views of Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  RelayConnectionRegistration,
  RelayConnectionTarget,
  connectionErrorText,
} from "@t3tools/client-runtime/connection";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { T, useGT, useMessages } from "gt-react";
import {
  InfoIcon,
  LaptopIcon,
  LockIcon,
  MonitorIcon,
  SmartphoneIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";

import { connectDeviceName } from "~/components/settings/ConnectionsSettings.logic";
import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { environmentCatalog } from "~/connection/catalog";
import { configuredHostedAppUrl } from "~/hostedPairing";
import { cn } from "~/lib/utils";
import {
  useEnvironment,
  useEnvironments,
  useRelayEnvironmentDiscovery,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { relayEnvironmentDiscovery } from "~/state/relay";
import { useAtomCommand } from "~/state/use-atom-command";
import { SharingSignIn, useSharingAccount } from "./AccessAccount";
import { incomingConnectProgress } from "./AccessOnboarding.logic";
import {
  type AccessGoal,
  type AccessMethod,
  type WifiGrant,
  resolveGuideSelection,
  sharingClientMetadata,
} from "./accessState";
import { AccessConfirmation, ApprovalBlock, type Confirmation } from "./parts/ConnectionRows";
import { PermissionChooser, STANDARD_GRANT } from "./parts/PermissionChooser";
import { type SetupStep, StepList, StepNotice, StepWaiting } from "./parts/StepList";
import type { SharingHost } from "./useSharingAccess";
import { WifiPairingCredential, WifiPairingInput } from "./WifiSharing";

const APP_STORE_URL = "https://apps.apple.com/app/id6838967669";
const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=app.getbottega.mobile";

function ConnectComputerPicker({
  localId,
  onConnected,
  onConnecting,
}: {
  readonly localId: EnvironmentId | null;
  readonly onConnected: (name: string) => void;
  readonly onConnecting?: (() => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const discovery = useRelayEnvironmentDiscovery();
  const environments = useRetainedRelayEnvironments();
  const { environments: savedEnvironments } = useEnvironments();
  const register = useAtomCommand(environmentCatalog.register, { reportFailure: false });
  const refresh = useAtomCommand(relayEnvironmentDiscovery.refresh);
  const [connecting, setConnecting] = useState<EnvironmentId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = useEnvironment(connecting);
  const recentCompleted = useRef<EnvironmentId | null>(null);
  const refreshComputers = useEffectEvent(refresh);
  const reportConnected = useEffectEvent(onConnected);
  const selectedId = selected?.environmentId;
  const connectedName = selected?.connection.phase === "connected" ? selected.label : null;
  const connectedIds = new Set(
    savedEnvironments
      .filter(
        ({ entry, connection }) =>
          entry.enabled && connection.phase === "connected" && !connection.awaitingApproval,
      )
      .map(({ environmentId }) => environmentId),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch the signed-in account's machines when the chooser opens.
  useEffect(() => {
    void refreshComputers();
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Wait for the registered route and any host approval to complete before announcing a connection.
  useEffect(() => {
    if (!selectedId || connectedName === null || recentCompleted.current === selectedId) return;
    recentCompleted.current = selectedId;
    reportConnected(connectedName);
  }, [selectedId, connectedName]);

  async function connect(environment: RelayClientEnvironmentRecord) {
    setError(null);
    setConnecting(environment.environmentId);
    onConnecting?.();
    const result = await register(
      new RelayConnectionRegistration({
        target: new RelayConnectionTarget({
          environmentId: environment.environmentId,
          label: environment.label,
        }),
      }),
    );
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        setError(
          thrownErrorMessage(squashAtomCommandFailure(result), m) ??
            gt("Could not connect environment"),
        );
      }
      setConnecting(null);
    }
  }

  const rows = [...environments.values()].filter(
    ({ environment }) => environment.environmentId !== localId,
  );
  return (
    <div className="flex flex-col gap-2.5">
      {rows.length ? (
        <ul className="divide-y divide-border/50 rounded-lg border border-border">
          {rows.map(({ environment, availability }) => {
            const alreadyConnected = connectedIds.has(environment.environmentId);
            return (
              <li key={environment.environmentId} className="flex items-center gap-3 px-3 py-2">
                <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-sm font-medium">{environment.label}</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full",
                      availability === "online" ? "bg-success" : "bg-muted-foreground/40",
                    )}
                  />
                  {availability === "online"
                    ? gt("Online")
                    : availability === "checking"
                      ? gt("Checking…")
                      : gt("Offline")}
                </span>
                {alreadyConnected ? (
                  <span className="text-xs text-muted-foreground">{gt("Connected")}</span>
                ) : (
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={
                      availability !== "online" ||
                      (connecting === environment.environmentId &&
                        selected?.connection.phase !== "error" &&
                        selected?.connection.phase !== "unsupported")
                    }
                    onClick={() => void connect(environment)}
                  >
                    {connecting === environment.environmentId && !selected?.connection.error
                      ? gt("Connecting…")
                      : gt("Connect")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : discovery.refreshing ? (
        <p className="text-sm text-muted-foreground">
          <T>Loading computers…</T>
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        <T>Don't see the other computer? Sign in to the same Bottega account there.</T>
      </p>
      <div>
        <Button
          size="xs"
          variant="ghost"
          disabled={discovery.refreshing}
          onClick={() => void refresh()}
        >
          <T>Refresh</T>
        </Button>
      </div>
      {error || selected?.connection.error ? (
        <p
          role="status"
          className={cn(
            "text-sm",
            selected?.connection.awaitingApproval ? "text-muted-foreground" : "text-destructive",
          )}
        >
          {error ?? (selected ? connectionErrorText(selected.connection, m) : null)}
        </p>
      ) : null}
    </div>
  );
}

function GoalCard({
  icon,
  title,
  detail,
  selected,
  disabled,
  onSelect,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly detail: string;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-start outline-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50",
        selected && "border-foreground ring-1 ring-foreground",
      )}
    >
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-md bg-muted [&_svg]:size-4",
          selected && "bg-primary text-primary-foreground",
        )}
      >
        {icon}
      </span>
      <span className="grid min-w-0">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

function QuietSwitch({
  disabled,
  onClick,
  children,
}: {
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button size="xs" variant="ghost-muted" disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

export function AccessOnboarding({
  host,
  remote,
  goal,
  route,
  showSignOut = false,
  onGoal,
  onRoute,
  onConnecting,
  onConnected,
}: {
  readonly host: SharingHost;
  readonly remote: boolean;
  readonly goal: AccessGoal;
  readonly route: AccessMethod;
  readonly showSignOut?: boolean;
  readonly onGoal: (goal: AccessGoal) => void;
  readonly onRoute: (route: AccessMethod) => void;
  readonly onConnecting?: (() => void) | undefined;
  readonly onConnected: (name: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const account = useSharingAccount();
  const searchTarget = useSettingsSearchTarget<HTMLDivElement>("access-onboarding");
  const [grant, setGrant] = useState<WifiGrant>(STANDARD_GRANT);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  // No environment means the hosted web app: nothing here can be controlled, only other computers.
  const hosted = host.environmentId === null;
  const computerName = host.environment?.label ?? gt("this computer");
  const desktopHere = Boolean(window.desktopBridge) && !remote;
  const target = desktopHere ? gt("this computer") : computerName;
  const accountAvailable = account.signInStatus !== "unavailable";
  const incomingBlocked = Boolean(host.pairingDenial);
  const {
    activeGoal,
    wifiPossible,
    activeMethod: method,
  } = resolveGuideSelection({
    goal,
    route,
    hosted,
    remote,
    incomingBlocked,
    accountAvailable,
    canChangeWifi: host.canChangeWifi,
    wifiEnabled: host.wifiEnabled,
  });
  const phone = activeGoal === "phone";
  const outbound = activeGoal === "control-computer";
  const toWifi =
    accountAvailable && wifiPossible ? (
      <QuietSwitch onClick={() => onRoute("wifi")}>
        <T>Use same Wi-Fi</T>
      </QuietSwitch>
    ) : null;
  const toAccount = accountAvailable ? (
    <QuietSwitch onClick={() => onRoute("connect")}>
      <T>Use an account instead</T>
    </QuietSwitch>
  ) : null;
  const signOutAction =
    showSignOut && account.signedIn && !remote ? (
      <QuietSwitch
        disabled={account.busy}
        onClick={() =>
          setConfirmation({
            title: gt("Sign out of your Bottega account?"),
            description: gt(
              "Devices connected through your account will disconnect, and other computers on the account will no longer appear here. Wi-Fi connections stay available.",
            ),
            action: gt("Sign out"),
            run: account.signOut,
          })
        }
      >
        <T>Sign out</T>
      </QuietSwitch>
    ) : null;
  const accountStepAside =
    toWifi || signOutAction ? (
      <span className="inline-flex flex-wrap items-center gap-1">
        {toWifi}
        {signOutAction}
      </span>
    ) : null;
  const showInstall = phone && !isHidden("mobile-store-links");
  const storeLinks = showInstall ? (
    <p className="text-muted-foreground">
      <T>Don’t have it? Search for “Bottega” or open</T>{" "}
      <a
        className="underline underline-offset-2"
        href={APP_STORE_URL}
        target="_blank"
        rel="noreferrer"
      >
        <T>App Store</T>
      </a>{" "}
      ·{" "}
      <a
        className="underline underline-offset-2"
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noreferrer"
      >
        <T>Google Play</T>
      </a>
    </p>
  ) : null;

  const heading = hosted
    ? [
        gt("Connect your computer"),
        gt(
          "The web app itself can’t be controlled. Sign in, then choose a computer on your account to control.",
        ),
      ]
    : phone
      ? [
          gt("Keep using {computer} from your phone", { computer: target }),
          gt("See what agents are doing, reply to them, and start new tasks. About a minute."),
        ]
      : outbound
        ? [
            gt("Control another computer from here"),
            gt("Once connected, that computer appears in the sidebar."),
          ]
        : [
            gt("Let another computer control {computer}", { computer: target }),
            gt("Use the projects, terminals, and agents here from another computer."),
          ];

  const goals = [
    {
      goal: "phone",
      icon: <SmartphoneIcon />,
      title: gt("Control from your phone"),
      detail: gt("Most common"),
    },
    {
      goal: "allow-computer",
      icon: <LaptopIcon />,
      title: gt("Let another computer control"),
      detail: gt("Desktop app or web"),
    },
    {
      goal: "control-computer",
      icon: <MonitorIcon />,
      title: gt("Control another computer"),
      detail: gt("Starting from this computer"),
    },
  ] as const;
  const goalBlocked = (option: AccessGoal) =>
    (incomingBlocked && option !== "control-computer") || (remote && option === "control-computer");

  const steps: SetupStep[] = [];
  const signInContent = (forOutbound: boolean): ReactNode => {
    if (account.signedIn && account.outOfComputers && !forOutbound)
      return (
        <>
          <StepNotice
            icon={<TriangleAlertIcon />}
            tone="warning"
            title={gt("Your account has no free computer slot")}
          >
            {gt(
              "Remove a computer you no longer use from your account, or use the same Wi-Fi this time.",
            )}
          </StepNotice>
          <div className="flex flex-wrap gap-2">
            {account.manage ? (
              <Button variant="outline" onClick={account.manage}>
                <T>Manage computers on your account</T>
              </Button>
            ) : null}
            {wifiPossible ? (
              <Button variant="outline" onClick={() => onRoute("wifi")}>
                <T>Use the same Wi-Fi</T>
              </Button>
            ) : null}
          </div>
        </>
      );
    if (account.signedIn && !forOutbound)
      return account.hostDenial ? (
        <StepNotice
          icon={<InfoIcon />}
          title={gt("Turn it on from {computer}", { computer: computerName })}
        >
          {account.hostDenial}
        </StepNotice>
      ) : (
        <>
          <p className="text-muted-foreground">
            {gt(
              "You’re signed in as {account}. One more step: let {computer} join the account so your other devices can find it.",
              {
                account: account.email ?? account.name ?? "Bottega",
                computer: target,
              },
            )}
          </p>
          <div>
            <Button size="lg" disabled={account.busy} onClick={() => account.activate(true)}>
              {account.busy
                ? gt("Connecting…")
                : gt("Let {computer} join the account", { computer: target })}
            </Button>
          </div>
          {account.error ? (
            <p role="alert" className="text-destructive">
              {account.error}
            </p>
          ) : null}
        </>
      );
    return (
      <>
        <p className="text-muted-foreground">
          {forOutbound
            ? gt(
                "Sign in with the same account as that computer to see it here. An account is created if you don’t have one.",
              )
            : gt(
                "{computer} joins your Bottega account, and devices signed in to the same account can find it from any network. An account is created if you don’t have one.",
                {
                  computer: target,
                },
              )}
        </p>
        <SharingSignIn linkHost={!forOutbound && !remote && !account.hostDenial} showProviders />
        {account.error ? (
          <p role="alert" className="text-destructive">
            {account.error}
          </p>
        ) : null}
      </>
    );
  };
  if (outbound) {
    if (method === "connect") {
      steps.push({
        id: "sign-in",
        title: account.signedIn ? gt("Bottega account") : gt("Sign in or sign up for Bottega"),
        state: account.signedIn ? "done" : "current",
        summary: account.email ?? account.name ?? undefined,
        aside: accountStepAside,
        content: signInContent(true),
      });
      steps.push({
        id: "choose",
        title: gt("Choose a computer"),
        state: account.signedIn ? "current" : "todo",
        content: (
          <ConnectComputerPicker
            localId={host.environmentId}
            onConnecting={onConnecting}
            onConnected={onConnected}
          />
        ),
      });
    } else {
      steps.push({
        id: "other-wifi",
        title: gt("Turn on same Wi-Fi access on that computer"),
        state: "current",
        aside: toAccount,
        content: (
          <p className="text-muted-foreground">
            <T>
              On that computer, open Settings → Sharing &amp; access → Add device, choose Let
              another computer control, then Use same Wi-Fi. It restarts once and then shows a
              pairing code.
            </T>
          </p>
        ),
      });
      steps.push({
        id: "pair",
        title: gt("Enter the pairing code it shows"),
        state: "current",
        content: <WifiPairingInput onConnecting={onConnecting} onConnected={onConnected} />,
      });
    }
  } else if (method === "connect") {
    const request = host.requests[0];
    const progress = incomingConnectProgress(
      account.active,
      host.configuration?.settings.requireConnectDeviceApproval,
      request !== undefined,
    );
    const needsApproval = progress.approval !== null;
    steps.push({
      id: "sign-in",
      title: account.signedIn ? gt("Bottega account") : gt("Sign in or sign up for Bottega"),
      state: progress.signIn,
      summary: gt("{account} · {computer} has joined", {
        account: account.email ?? account.name ?? "Bottega",
        computer: target,
      }),
      aside: accountStepAside,
      content: signInContent(false),
    });
    steps.push({
      id: "other-sign-in",
      title: phone ? gt("Connect from the Bottega app") : gt("Sign in on the other computer"),
      state: progress.otherSignIn,
      summary: request?.connectDeviceRequest
        ? gt("{device} signed in", {
            device: connectDeviceName(
              { client: sharingClientMetadata(request.connectDeviceRequest) },
              m,
            ),
          })
        : undefined,
      content: phone ? (
        <>
          <ol className="grid list-decimal gap-2.5 ps-5 marker:text-muted-foreground">
            <li>
              <p className="font-medium">{gt("Open the Bottega app on your phone")}</p>
              {storeLinks}
            </li>
            <li>
              <p className="font-medium">
                {gt("Sign in with {account}", {
                  account: account.email ?? account.name ?? "Bottega",
                })}
              </p>
              <p className="text-muted-foreground">
                {gt(
                  "Use the same account as this computer. Already signed in? Open Settings → Environments → +.",
                )}
              </p>
            </li>
            <li>
              <p className="font-medium">
                {gt("Choose {computer}, then tap Connect", {
                  computer: computerName,
                })}
              </p>
            </li>
          </ol>
          <StepWaiting>
            {needsApproval
              ? gt("Waiting for your phone to connect. This moves on by itself.")
              : gt("Waiting for your phone to connect. No confirmation needed here.")}
          </StepWaiting>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            {gt(
              "On the other computer, open the Bottega desktop app or {url} in a browser. Sign in with {account}, then choose {computer} in the computer list.",
              {
                url: configuredHostedAppUrl().replace(/^https?:\/\//u, ""),
                account: account.email ?? account.name ?? "Bottega",
                computer: computerName,
              },
            )}
          </p>
          <StepWaiting>
            {needsApproval
              ? gt("Waiting for the other computer to sign in. This moves on by itself.")
              : gt("Waiting for the other computer to connect. No confirmation needed here.")}
          </StepWaiting>
        </>
      ),
    });
    if (progress.approval !== null) {
      steps.push({
        id: "approve",
        title: gt("Confirm here"),
        state: progress.approval,
        content: request ? <ApprovalBlock host={host} request={request} framed={false} /> : null,
      });
    }
  } else {
    const on = host.wifiEnabled;
    steps.push({
      id: "wifi",
      title: gt("Turn on same Wi-Fi access"),
      state: on ? "done" : "current",
      summary: host.lanEndpoint ?? undefined,
      aside: host.canChangeWifi || on ? toAccount : null,
      content: host.pairingDenial ? (
        <StepNotice icon={<LockIcon />} title={gt("Managed by your organization")}>
          {host.pairingDenial}
        </StepNotice>
      ) : host.updatingWifi ? (
        <StepWaiting>
          {gt("Bottega is restarting. This usually takes a few seconds and moves on by itself.")}
        </StepWaiting>
      ) : host.canChangeWifi ? (
        <>
          <p className="text-muted-foreground">
            <T>
              Devices on the same network can then connect with a pairing code, no account needed.
              Bottega restarts once when you turn it on, and running tasks stop.
            </T>
          </p>
          {host.wifiError ? (
            <p role="alert" className="text-destructive">
              {host.wifiError}
            </p>
          ) : null}
          <div>
            <Button
              size="lg"
              disabled={!host.canWrite}
              onClick={() => void host.setWifiEnabled(true)}
            >
              <T>Restart and turn on</T>
            </Button>
          </div>
        </>
      ) : (
        <>
          <StepNotice
            icon={<InfoIcon />}
            title={gt("Turn it on from {computer}", { computer: computerName })}
          >
            {gt(
              "It can’t be turned on from the web app. On {computer}, open Settings → Sharing & access in the desktop app, or run bottega up --lan. This moves on by itself once it’s on.",
              {
                computer: computerName,
              },
            )}
          </StepNotice>
          {accountAvailable ? (
            <div>
              <Button size="lg" onClick={() => onRoute("connect")}>
                <T>Use an account instead</T>
              </Button>
            </div>
          ) : null}
        </>
      ),
    });
    steps.push({
      id: "pair",
      title: phone
        ? gt("Scan with your phone")
        : gt("Enter the pairing code on the other computer"),
      state: on ? "current" : "todo",
      content: (
        <>
          {storeLinks}
          <PermissionChooser
            subject={phone ? gt("Your phone") : gt("That computer")}
            grant={grant}
            held={host.scopes}
            withName
            onChange={setGrant}
          />
          <WifiPairingCredential host={host} grant={grant} showQr={phone} />
        </>
      ),
    });
  }

  return (
    <div
      id="access-onboarding"
      ref={searchTarget}
      tabIndex={-1}
      className="grid gap-5 outline-none"
    >
      <div className="grid gap-1.5">
        <h2 className="text-lg font-semibold">{heading[0]}</h2>
        <p className="text-sm text-muted-foreground">{heading[1]}</p>
        {!accountAvailable && !hosted ? (
          <p className="text-sm text-muted-foreground">
            <T>This build isn’t connected to Bottega accounts, so it uses the same Wi-Fi.</T>
          </p>
        ) : null}
      </div>
      {hosted ? null : (
        <div
          role="group"
          aria-label={gt("What do you want to do?")}
          className="grid gap-2 sm:grid-cols-3"
        >
          {goals.map((option) => (
            <GoalCard
              key={option.goal}
              icon={option.icon}
              title={option.title}
              detail={
                goalBlocked(option.goal)
                  ? incomingBlocked && option.goal !== "control-computer"
                    ? gt("Blocked by your organization")
                    : gt("Not available for another computer")
                  : option.detail
              }
              selected={activeGoal === option.goal}
              disabled={goalBlocked(option.goal)}
              onSelect={() => onGoal(option.goal)}
            />
          ))}
        </div>
      )}
      {incomingBlocked && !hosted ? (
        <StepNotice icon={<LockIcon />} title={gt("Only outgoing connections are allowed")}>
          {gt(
            "Your organization doesn’t allow other devices to control this computer. It can still control other computers.",
          )}
        </StepNotice>
      ) : null}
      <StepList steps={steps} />
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
