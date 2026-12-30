/**
 * [INPUT]: Clerk auth/load-failure state, primary host cloud link state, environments, relay discovery, host incoming access snapshot, active Settings route, themed mobile sky artwork, and the account's plan while the relay bills.
 * [OUTPUT]: Settings sidebar account card sharing ConnectAccountCard's recovery rules, buildConnectDeviceList connected peer counts, the plan state of the Connect page's account card in a short line, and mobile sky background.
 * [POS]: Mounted in SettingsSidebarNav.tsx above all settings groups.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth, useUser } from "@clerk/react";
import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthAccessReadScope, AuthRelayReadScope } from "@t3tools/contracts/auth";
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { BOTTEGA_MARK_PATH, BOTTEGA_MARK_VIEWBOX } from "@t3tools/shared/bottega/mark";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Option from "effect/Option";
import { useState } from "react";
import skyDark from "../../../../mobile/assets/android-launch/sky-dark.png";
import skyLight from "../../../../mobile/assets/android-launch/sky-light.png";
import {
  isRemoteControlPaused,
  isRemoteControlReachable,
} from "~/bottega/access/remoteControlState";
import { usePrimaryCloudLinkState } from "~/cloud/cloudLinkState";
import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { isManagedTunnelActive } from "~/cloud/t3ConnectState";
import { useT3ConnectTurnOn } from "~/cloud/useT3ConnectTurnOn";
import { useClerkLoadFailed } from "~/components/clerk/clerkLoadFailure";
import { environmentCatalog } from "~/connection/catalog";
import { useTheme } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { authEnvironment } from "~/state/auth";
import {
  useEnvironments,
  usePrimaryEnvironment,
  usePrimaryEnvironmentId,
  useRelayEnvironmentDiscovery,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { part, plural, useGT, useMessages } from "gt-react";
import { useConnectPlanText } from "./connectPlanText";
import { useConnectPlan } from "./useConnectPlan";
import {
  resolveSidebarConnectCardMode,
  resolveSidebarConnectedDeviceCount,
  type SidebarConnectCardMode,
} from "./connectDevices.logic";
import { useSignInExpired } from "./signInExpiry";

interface SettingsSidebarConnectCardProps {
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onPreload?: () => void;
}

export function SettingsSidebarConnectCard(props: SettingsSidebarConnectCardProps) {
  if (!isHidden("environments-page")) return null;
  if (!hasCloudPublicConfig()) {
    return <UnconfiguredSidebarConnectCard {...props} />;
  }
  return <ConfiguredSidebarConnectCard {...props} />;
}

function UnconfiguredSidebarConnectCard(props: SettingsSidebarConnectCardProps) {
  const primaryId = usePrimaryEnvironmentId();
  const primaryCloudLink = usePrimaryCloudLinkState();
  const canReadRelay = useEnvironmentScope(primaryId, AuthRelayReadScope);
  const linkData = primaryCloudLink.data;
  const hostLinked = Boolean(linkData?.linked && !linkData.linkRevoked && linkData.cloudUserId);
  const hostActive = linkData ? isManagedTunnelActive(linkData, undefined) : false;
  const hostLoading = canReadRelay && linkData === null && primaryCloudLink.error === null;

  const mode = resolveSidebarConnectCardMode({
    hosted: primaryId === null,
    controllerOnly: isLocalEnvironmentDisabled(),
    signInStatus: "unavailable",
    viewerSignedIn: false,
    viewerUserIdKnown: false,
    hostLinked,
    hostActive,
    hostLoading,
    viewerMatchesHost: false,
    hostDenial: null,
    hostError: primaryCloudLink.error,
    discoveryOffline: false,
    discoveryError: null,
    discoveryRefreshing: false,
  });

  return (
    <SidebarConnectCardShell
      {...props}
      mode={mode}
      signedIn={false}
      displayName={null}
      initial="B"
      avatar={null}
      connectedCount={0}
    />
  );
}

function ConfiguredSidebarConnectCard(props: SettingsSidebarConnectCardProps) {
  const m = useMessages();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const clerkLoadFailed = useClerkLoadFailed();
  const { user } = useUser();
  const primaryId = usePrimaryEnvironmentId();
  const primaryEnvironment = usePrimaryEnvironment();
  const primaryCloudLink = usePrimaryCloudLinkState();
  const canReadRelay = useEnvironmentScope(primaryId, AuthRelayReadScope);
  const canReadAccess = useEnvironmentScope(primaryId, AuthAccessReadScope);
  const turnOn = useT3ConnectTurnOn(primaryId);
  const { environments } = useEnvironments();
  const discovery = useRelayEnvironmentDiscovery();
  const relayEnvs = useRetainedRelayEnvironments();
  const removedEnvironmentIds = useAtomValue(environmentCatalog.removedIdsValueAtom);
  const viewerSignedIn = Boolean(isSignedIn);
  const access = useEnvironmentQuery(
    primaryId && viewerSignedIn && canReadAccess
      ? authEnvironment.accessChanges({ environmentId: primaryId, input: null })
      : null,
    m,
  );
  const accessSnapshot = access.data?.type === "snapshot" ? access.data.payload : null;
  const controllerOnly = isLocalEnvironmentDisabled();
  const identity = resolveConnectAccountIdentity(user);
  const linkData = primaryCloudLink.data;
  const hostLinked = Boolean(linkData?.linked && !linkData.linkRevoked && linkData.cloudUserId);
  const relayProviderKind = primaryId
    ? discovery.environments.get(primaryId)?.environment.endpoint.providerKind
    : undefined;
  const hostActive = linkData ? isManagedTunnelActive(linkData, relayProviderKind) : false;
  // Devices reach a computer only while it is on: a paused one holds no incoming connection,
  // whatever tunnel config it still has.
  const hostReachable = linkData ? isRemoteControlReachable(linkData, relayProviderKind) : false;
  const connectedCount = resolveSidebarConnectedDeviceCount({
    primaryEnvironmentId: primaryId,
    hostEnvironment: primaryEnvironment,
    hostControllerOnly: controllerOnly,
    // bottega: while this computer's remote control is off, no peer counts as incoming-connected.
    hostRemoteControlOff: viewerSignedIn && hostLinked && !hostReachable,
    environments,
    discoveredEnvironments: relayEnvs,
    accessSnapshot,
    removedEnvironmentIds,
  });
  const hostLoading = canReadRelay && linkData === null && primaryCloudLink.error === null;
  const viewerUserIdKnown = Boolean(user?.id);
  const viewerMatchesHost = Boolean(
    hostLinked && viewerSignedIn && user?.id && linkData?.cloudUserId === user.id,
  );
  const discoveryErrorObj = Option.getOrNull(discovery.error);
  const discoveryError = discoveryErrorObj
    ? (thrownErrorMessage(discoveryErrorObj, m) ?? discoveryErrorObj.message)
    : null;
  const signInStatus = clerkLoadFailed ? "failed" : isLoaded ? "ready" : "loading";
  // The state of the Connect page's account card in a few words, so the card's one line holds
  // it whole. Null while the relay does not bill.
  const plan = useConnectPlan().summary;
  const planText = useConnectPlanText();

  const mode = resolveSidebarConnectCardMode({
    hosted: primaryId === null,
    controllerOnly,
    signInStatus,
    viewerSignedIn,
    viewerUserIdKnown,
    hostLinked,
    // As on the Connect page's card: a paused computer is on by the user's choice.
    hostActive: hostActive || isRemoteControlPaused(linkData),
    hostLoading,
    viewerMatchesHost,
    hostDenial: turnOn.kind === "here" ? null : "denied",
    hostError: primaryCloudLink.error,
    discoveryOffline: discovery.offline,
    discoveryError,
    discoveryRefreshing: discovery.refreshing,
  });

  return (
    <SidebarConnectCardShell
      {...props}
      mode={mode}
      signedIn={viewerSignedIn}
      displayName={identity.displayName}
      initial={identity.initial}
      avatar={identity.avatarUrl}
      connectedCount={connectedCount}
      planLine={viewerSignedIn && plan !== null ? planText.shortLine(plan.line) : null}
    />
  );
}

function SidebarConnectCardShell({
  active,
  mode,
  signedIn,
  displayName,
  initial,
  avatar,
  connectedCount,
  planLine = null,
  onSelect,
  onPreload,
}: SettingsSidebarConnectCardProps & {
  readonly mode: SidebarConnectCardMode;
  readonly signedIn: boolean;
  readonly displayName: string | null;
  readonly initial: string;
  readonly avatar: string | null;
  readonly connectedCount: number;
  /** The account's plan in a few words; it takes the place of the device count. */
  readonly planLine?: string | null;
}) {
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const signInExpired = useSignInExpired();
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const showAvatar = avatar !== null && failedAvatarUrl !== avatar;
  const notice = mode.kind === "notice" ? mode.notice : null;
  const showWarning = notice !== null;
  const title = (() => {
    if (mode.kind === "loading") return gt`Bottega account`;
    switch (notice) {
      case "sign-in-failed":
        return gt`Sign in did not load`;
      case "sign-in-unavailable":
        return gt`Account sign-in unavailable`;
      case "session-signed-out":
        return gt`Sign in again`;
      default:
        return signedIn ? (displayName ?? gt`Bottega account`) : gt`Sign in to Bottega`;
    }
  })();
  const subtitle = (() => {
    if (mode.kind === "loading") return gt`Checking your account…`;
    switch (notice) {
      case "sign-in-failed":
        return gt`Open Connect to try again`;
      case "sign-in-unavailable":
        return gt`Open Connect for options`;
      case "session-signed-out":
        return signInExpired ? gt`Your sign-in expired` : gt`Reconnect your other devices`;
      case "account-mismatch":
        return gt`Different account on this computer`;
      case "host-unlinked":
        return gt`This computer is disconnected`;
      case "out-of-computers":
      case "host-error":
        return gt`Can't reach the account service`;
      case "discovery-error":
        return gt`Can't load your other devices`;
      case null:
        if (planLine !== null) return planLine;
        return signedIn
          ? connectedCount > 0
            ? gt`${plural(
                { count: connectedCount },
                {
                  one: "1 device connected",
                  other: part`${{ count: connectedCount }} devices connected`,
                },
              )}`
            : gt`Ready to connect`
          : gt`Use this computer anywhere`;
    }
  })();

  return (
    <button
      type="button"
      data-settings-section="/settings/access"
      aria-current={active ? "page" : undefined}
      onPointerEnter={onPreload}
      onFocus={onPreload}
      onClick={onSelect}
      className={cn(
        "relative isolate my-0.5 flex w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-lg border px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active
          ? "border-border bg-accent/80 shadow-xs dark:border-foreground/20 dark:bg-card"
          : "border-border/60 bg-background/70 hover:border-border hover:bg-accent/50 dark:bg-card/50 dark:hover:bg-card",
      )}
    >
      <img
        alt=""
        src={resolvedTheme === "dark" ? skyDark : skyLight}
        className="pointer-events-none absolute -top-3 -right-4 -z-10 h-[140px] w-[210px] max-w-none object-cover opacity-36 dark:opacity-34"
      />
      {signedIn ? (
        showAvatar ? (
          <img
            src={avatar}
            alt=""
            className="size-7 shrink-0 rounded-full object-cover"
            onError={() => setFailedAvatarUrl(avatar)}
          />
        ) : (
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-xs font-bold text-background"
          >
            {initial}
          </span>
        )
      ) : (
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-background"
        >
          <svg className="size-4" viewBox={BOTTEGA_MARK_VIEWBOX} fill="currentColor">
            <path d={BOTTEGA_MARK_PATH} />
          </svg>
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-foreground">{title}</span>
        <span
          className={cn(
            "flex items-center gap-1.5 text-2xs",
            showWarning ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {showWarning ? (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
          ) : null}
          <span className="truncate">{subtitle}</span>
        </span>
      </span>
    </button>
  );
}
