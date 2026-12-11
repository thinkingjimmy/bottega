/**
 * [INPUT]: Saved connection, preference, and shell sync state, Clerk auth state, root navigation, and the first setup flow.
 * [OUTPUT]: FirstEnvironmentGate, which switches between the shared loader, setup/sign-in, and the product.
 * [POS]: Root layout boundary. In account-only mode, blocks unauthenticated access and excludes direct connections from setup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffectEvent, useLayoutEffect, type ReactNode } from "react";

import { rootNavigationRef, whenRootNavigationReady } from "../../../lib/rootNavigation";
import { resetRootStack } from "../../../lib/root-stack-reset";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { environmentShell } from "../../../state/shell";
import {
  useWorkspaceConnectionState,
  useWorkspaceEnvironments,
  workspaceConnections,
} from "../../../state/workspace";
import { isEnvironmentShellPending } from "../../../state/workspaceModel";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { cachedCloudAccountAtom } from "../../apps/connect/cachedCloudAccount";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { FirstEnvironmentFlow } from "./FirstEnvironmentFlow";
import { FirstEnvironmentLoading } from "./FirstEnvironmentScreen";
import {
  hasSyncedEnvironment,
  resolveFirstEnvironmentGateDecision,
} from "./FirstEnvironmentLayout.logic";

const hasSyncedEnvironmentAtom = Atom.family((relayOnly: boolean) =>
  Atom.make((get) =>
    hasSyncedEnvironment(
      get(workspaceConnections.environmentsAtom),
      (environmentId) =>
        isEnvironmentShellPending(get(environmentShell.stateValueAtom(environmentId))),
      relayOnly,
    ),
  ),
);

export function FirstEnvironmentGate(props: {
  readonly routeName: string | undefined;
  readonly children: ReactNode;
}) {
  const accountOnly = hasCloudPublicConfig() && isHidden("non-account-pairing");
  // Development pairing links still prefill the existing automation entry point when non-account pairing is active.
  if (
    process.env.EXPO_PUBLIC_SHOWCASE === "1" ||
    (!accountOnly &&
      __DEV__ &&
      (props.routeName === "ConnectionsNew" || props.routeName === "SettingsEnvironmentNew"))
  ) {
    return props.children;
  }
  return accountOnly ? (
    <AccountFirstEnvironmentGate>{props.children}</AccountFirstEnvironmentGate>
  ) : (
    <FirstEnvironmentGateBody accountOnly={false} authLoaded isSignedIn={false}>
      {props.children}
    </FirstEnvironmentGateBody>
  );
}

function AccountFirstEnvironmentGate(props: { readonly children: ReactNode }) {
  const { isLoaded: authLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const cachedAccount = useAtomValue(cachedCloudAccountAtom);

  return (
    <FirstEnvironmentGateBody
      accountOnly
      authLoaded={authLoaded}
      isSignedIn={isSignedIn === true}
      hasCachedAccount={cachedAccount !== null}
    >
      {props.children}
    </FirstEnvironmentGateBody>
  );
}

function FirstEnvironmentGateBody(props: {
  readonly accountOnly: boolean;
  readonly authLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly hasCachedAccount?: boolean;
  readonly children: ReactNode;
}) {
  const connection = useWorkspaceConnectionState();
  const environments = useWorkspaceEnvironments();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const { isReady: appearanceReady } = useAppearancePreferences();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const firstEnvironmentPending = AsyncResult.isSuccess(preferences)
    ? preferences.value.firstEnvironmentPending
    : undefined;
  const hasRelayConnections = environments.some((environment) => environment.isRelayManaged);
  const online = connection.networkStatus !== "offline";
  const syncedEnvironment = useAtomValue(hasSyncedEnvironmentAtom(false));
  const syncedRelayEnvironment = useAtomValue(hasSyncedEnvironmentAtom(true));

  const decision = resolveFirstEnvironmentGateDecision({
    accountOnly: props.accountOnly,
    authLoaded: props.authLoaded,
    isSignedIn: props.isSignedIn,
    hasCachedAccount: props.hasCachedAccount,
    isLoadingConnections: connection.isLoadingConnections,
    isLoadingPreferences: AsyncResult.isInitial(preferences),
    appearanceReady,
    hasConnections: connection.hasConnections,
    hasRelayConnections,
    hasReadyEnvironment: online && syncedEnvironment,
    hasReadyRelayEnvironment: online && syncedRelayEnvironment,
    firstEnvironmentPending,
  });

  const finishSetup = useEffectEvent(() => {
    void savePreferences({ firstEnvironmentPending: false });
    whenRootNavigationReady(() => {
      resetRootStack(rootNavigationRef, (state) =>
        state.routes.length === 1 && state.routes[0]?.name === "Home"
          ? state
          : { index: 0, routes: [{ name: "Home" }] },
      );
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resets the native navigation stack when the first environment becomes ready
  useLayoutEffect(() => {
    if (decision.shouldFinishSetup) finishSetup();
  }, [decision.shouldFinishSetup]);

  if (decision.screen === "loading") {
    return <FirstEnvironmentLoading />;
  }
  return decision.screen === "setup" ? <FirstEnvironmentFlow /> : props.children;
}
