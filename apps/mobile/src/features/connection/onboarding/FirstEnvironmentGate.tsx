/**
 * [INPUT]: Saved connection, preference, and shell sync state, Clerk auth state, root navigation, and the first setup flow.
 * [OUTPUT]: FirstEnvironmentGate, which switches between the shared loader, setup/sign-in, and the product, fading smoothly into Welcome when signing out leaves no usable environments.
 * [POS]: Root layout boundary. In account-only mode, blocks unauthenticated access and excludes direct connections from setup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useEffectEvent, useLayoutEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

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
import { FirstEnvironmentLoading, useOnboardingScreenColor } from "./FirstEnvironmentScreen";
import {
  advanceSignOutWelcomeCoverState,
  hasSyncedEnvironment,
  INITIAL_SIGN_OUT_WELCOME_COVER_STATE,
  resolveFirstEnvironmentGateDecision,
  type SignOutWelcomeCoverState,
} from "./FirstEnvironmentLayout.logic";

const SIGN_OUT_FADE_MS = 250;
const SIGN_OUT_COVER_MS = 4_000;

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
  return hasCloudPublicConfig() ? (
    <CloudFirstEnvironmentGate accountOnly={accountOnly}>
      {props.children}
    </CloudFirstEnvironmentGate>
  ) : (
    <FirstEnvironmentGateBody accountOnly={false} authLoaded isSignedIn={false}>
      {props.children}
    </FirstEnvironmentGateBody>
  );
}

function CloudFirstEnvironmentGate(props: {
  readonly accountOnly: boolean;
  readonly children: ReactNode;
}) {
  const { isLoaded: authLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const cachedAccount = useAtomValue(cachedCloudAccountAtom);

  return (
    <FirstEnvironmentGateBody
      accountOnly={props.accountOnly}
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

  const screenColor = useOnboardingScreenColor();
  const [coverState, setCoverState] = useState<SignOutWelcomeCoverState>(
    INITIAL_SIGN_OUT_WELCOME_COVER_STATE,
  );
  const nextCoverState = advanceSignOutWelcomeCoverState(coverState, {
    authLoaded: props.authLoaded,
    isSignedIn: props.isSignedIn,
    decisionScreen: decision.screen,
  });
  if (
    nextCoverState.coverPhase !== coverState.coverPhase ||
    nextCoverState.inSignedInProduct !== coverState.inSignedInProduct
  ) {
    setCoverState(nextCoverState);
  }
  const coverPhase = nextCoverState.coverPhase;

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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fades a Welcome-colored cover over the active screen on sign-out, resets the root stack behind it, then fades out to reveal setup
  useEffect(() => {
    if (coverPhase === "covering") {
      const swapTimer = setTimeout(() => {
        whenRootNavigationReady(() => {
          resetRootStack(rootNavigationRef, (state) =>
            state.routes.length === 1 && state.routes[0]?.name === "Home"
              ? state
              : { index: 0, routes: [{ name: "Home" }] },
          );
        });
        setCoverState((current) =>
          current.coverPhase === "covering" ? { ...current, coverPhase: "swapped" } : current,
        );
      }, SIGN_OUT_FADE_MS);
      const limitTimer = setTimeout(
        () =>
          setCoverState((current) =>
            current.coverPhase === "idle" ? current : { ...current, coverPhase: "idle" },
          ),
        SIGN_OUT_COVER_MS,
      );
      return () => {
        clearTimeout(swapTimer);
        clearTimeout(limitTimer);
      };
    }
    if (coverPhase === "swapped") {
      let innerFrame: number | null = null;
      const frame = requestAnimationFrame(() => {
        innerFrame = requestAnimationFrame(() =>
          setCoverState((current) =>
            current.coverPhase === "swapped" ? { ...current, coverPhase: "idle" } : current,
          ),
        );
      });
      const limitTimer = setTimeout(
        () =>
          setCoverState((current) =>
            current.coverPhase === "idle" ? current : { ...current, coverPhase: "idle" },
          ),
        SIGN_OUT_COVER_MS,
      );
      return () => {
        cancelAnimationFrame(frame);
        if (innerFrame !== null) cancelAnimationFrame(innerFrame);
        clearTimeout(limitTimer);
      };
    }
    return undefined;
  }, [coverPhase]);

  // Hold the current product screen behind the fade-in cover until it is opaque so Welcome never flashes in early.
  const effectiveScreen = coverPhase === "covering" ? "product" : decision.screen;
  const content =
    effectiveScreen === "loading" ? (
      <FirstEnvironmentLoading />
    ) : effectiveScreen === "setup" ? (
      <FirstEnvironmentFlow />
    ) : (
      props.children
    );

  return (
    <View className="flex-1">
      {content}
      {coverPhase !== "idle" ? (
        <Animated.View
          entering={FadeIn.duration(SIGN_OUT_FADE_MS)}
          exiting={FadeOut.duration(SIGN_OUT_FADE_MS)}
          pointerEvents="auto"
          style={[StyleSheet.absoluteFill, { backgroundColor: screenColor }]}
        />
      ) : null}
    </View>
  );
}
