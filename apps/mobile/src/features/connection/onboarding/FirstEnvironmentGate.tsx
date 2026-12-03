/**
 * [INPUT]: Saved connection and preference state, root navigation, and the first setup flow.
 * [OUTPUT]: FirstEnvironmentGate, which switches between setup and the product.
 * [POS]: Root layout boundary. Setup covers the window before the workspace panes mount.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useEffectEvent, useLayoutEffect, type ReactNode } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { rootNavigationRef, whenRootNavigationReady } from "../../../lib/rootNavigation";
import { resetRootStack } from "../../../lib/root-stack-reset";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useWorkspaceConnectionState } from "../../../state/workspace";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { FirstEnvironmentFlow } from "./FirstEnvironmentFlow";

export function FirstEnvironmentGate(props: {
  readonly routeName: string | undefined;
  readonly children: ReactNode;
}) {
  const connection = useWorkspaceConnectionState();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const { isReady: appearanceReady } = useAppearancePreferences();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const pending =
    AsyncResult.isSuccess(preferences) && preferences.value.firstEnvironmentPending === true;
  const justConnected = pending && connection.hasReadyEnvironment;
  const loading =
    connection.isLoadingConnections || AsyncResult.isInitial(preferences) || !appearanceReady;
  const needsSetup = !connection.hasConnections || pending;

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
    if (justConnected) finishSetup();
  }, [justConnected]);

  // Development pairing links still prefill the existing automation entry point.
  if (
    process.env.EXPO_PUBLIC_SHOWCASE === "1" ||
    (__DEV__ &&
      (props.routeName === "ConnectionsNew" || props.routeName === "SettingsEnvironmentNew"))
  ) {
    return props.children;
  }
  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-screen">
        <AppActivityIndicator colorClassName="accent-foreground-muted" />
      </View>
    );
  }
  return needsSetup && !justConnected ? <FirstEnvironmentFlow /> : props.children;
}
