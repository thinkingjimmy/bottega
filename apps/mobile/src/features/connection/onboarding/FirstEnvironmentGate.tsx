/**
 * [INPUT]: Saved connection and preference state, Clerk auth state, root navigation, and the first setup flow.
 * [OUTPUT]: FirstEnvironmentGate, which switches between setup/sign-in and the product.
 * [POS]: Root layout boundary. In account-only mode, blocks unauthenticated access and purges leftover direct connections.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import { hasRelayRoute } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { environmentCatalog } from "../../../connection/catalog";
import { rootNavigationRef, whenRootNavigationReady } from "../../../lib/rootNavigation";
import { resetRootStack } from "../../../lib/root-stack-reset";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useWorkspaceConnectionState, useWorkspaceEnvironments } from "../../../state/workspace";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { FirstEnvironmentFlow } from "./FirstEnvironmentFlow";
import { resolveFirstEnvironmentGateDecision } from "./FirstEnvironmentLayout.logic";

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
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const removeEnvironment = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  const removingRef = useRef<Set<EnvironmentId>>(new Set());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- purges legacy non-account (Wi-Fi/direct) connections from the external registry in account-only mode
  useEffect(() => {
    if (!catalog.isReady) return;
    const directIds: EnvironmentId[] = [];
    for (const entry of catalog.entries.values()) {
      if (!hasRelayRoute(entry)) {
        directIds.push(entry.target.environmentId);
      }
    }
    const directIdSet = new Set(directIds);
    for (const id of removingRef.current) {
      if (!directIdSet.has(id)) removingRef.current.delete(id);
    }
    for (const id of directIds) {
      if (removingRef.current.has(id)) continue;
      removingRef.current.add(id);
      void removeEnvironment(id).finally(() => {
        removingRef.current.delete(id);
      });
    }
  }, [catalog.entries, catalog.isReady, removeEnvironment]);

  return (
    <FirstEnvironmentGateBody accountOnly authLoaded={authLoaded} isSignedIn={isSignedIn === true}>
      {props.children}
    </FirstEnvironmentGateBody>
  );
}

function FirstEnvironmentGateBody(props: {
  readonly accountOnly: boolean;
  readonly authLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly children: ReactNode;
}) {
  const connection = useWorkspaceConnectionState();
  const environments = useWorkspaceEnvironments();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const { isReady: appearanceReady } = useAppearancePreferences();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const pending =
    AsyncResult.isSuccess(preferences) && preferences.value.firstEnvironmentPending === true;
  const hasRelayConnections = environments.some((environment) => environment.isRelayManaged);
  const hasReadyRelayEnvironment =
    connection.networkStatus !== "offline" &&
    environments.some(
      (environment) =>
        environment.isRelayManaged &&
        environment.isEnabled &&
        environment.connectionState === "connected",
    );

  const decision = resolveFirstEnvironmentGateDecision({
    accountOnly: props.accountOnly,
    authLoaded: props.authLoaded,
    isSignedIn: props.isSignedIn,
    isLoadingConnections: connection.isLoadingConnections,
    isLoadingPreferences: AsyncResult.isInitial(preferences),
    appearanceReady,
    hasConnections: connection.hasConnections,
    hasRelayConnections,
    hasReadyEnvironment: connection.hasReadyEnvironment,
    hasReadyRelayEnvironment,
    pending,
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
    return (
      <View className="flex-1 items-center justify-center bg-screen">
        <AppActivityIndicator colorClassName="accent-foreground-muted" />
      </View>
    );
  }
  return decision.screen === "setup" ? <FirstEnvironmentFlow /> : props.children;
}
