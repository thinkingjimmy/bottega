/**
 * [INPUT]: Active thread/group triage controls, snooze sheet controller, route stack state, and navigation back callback.
 * [OUTPUT]: Cross-platform swipe-back triage bridge plus snooze sheet rendering with guarded return-to-Home navigation.
 * [POS]: Mounted beside ThreadHeader so swipe-back bottom-right pills and snooze sheets stay encapsulated outside inherited header code.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation, useNavigationState } from "@react-navigation/native";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { useGT } from "gt-react-native";
import { use, useEffect, type ReactNode } from "react";
import { Platform } from "react-native";

import { useStableCallback } from "../../../lib/useStableCallback";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import type { useMobileSnooze } from "./MobileSnoozeSheet";
import {
  NativeSwipeBackTriageObserver,
  type NativeSwipeBackTriageCommitEvent,
} from "./NativeSwipeBackTriageObserver";
import {
  isFocusedThreadRoute,
  isSwipeBackToHomeRoute,
  resolveSwipeBackReleaseOutcome,
  resolveSwipeBackTriageActions,
  type SwipeBackPrimaryActionId,
} from "./threadSwipeBackTriage.logic";
import { ThreadSwipeBackTriageContext } from "./ThreadSwipeBackTriageContext";

export interface ThreadGroupSwipeBackTriage {
  readonly canSnoozeGroup: boolean;
  readonly canWakeGroup: boolean;
  readonly canSettleCurrent: boolean;
  readonly canReopenCurrent: boolean;
  readonly openSnoozeForReturn: () => void;
  readonly runPrimaryAction: (action: SwipeBackPrimaryActionId) => Promise<boolean>;
}

export interface ThreadSwipeBackTriageProps {
  readonly compact: boolean;
  readonly thread: EnvironmentThreadShell | undefined;
  readonly menu:
    | {
        readonly snooze: boolean;
        readonly primary: SwipeBackPrimaryActionId;
      }
    | null
    | undefined;
  readonly group: ThreadGroupSwipeBackTriage | null;
  readonly groupSnoozeSheet: ReactNode;
  readonly snooze: ReturnType<typeof useMobileSnooze>;
  readonly snoozePresets: readonly SnoozePresetSetting[] | undefined;
  readonly triage: {
    readonly snoozeThread: (
      thread: EnvironmentThreadShell,
      until: string,
      note?: string,
    ) => Promise<boolean>;
    readonly settleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
    readonly unsettleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
    readonly unsnoozeThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  };
  readonly onReturnHome: () => void;
}

export function ThreadSwipeBackTriage(props: ThreadSwipeBackTriageProps) {
  const gt = useGT();
  const navigation = useNavigation();
  const returnsDirectlyToHome = useNavigationState(isSwipeBackToHomeRoute);
  const { themeAppearance } = useAppearancePreferences();
  const androidStore = use(ThreadSwipeBackTriageContext);

  const actions = resolveSwipeBackTriageActions({
    enabled: props.compact && returnsDirectlyToHome && props.thread !== undefined,
    menu: props.thread ? props.menu : null,
    group: props.group,
  });

  const primaryAction = actions.primary;
  const snoozeEnabled = actions.snooze;
  const primaryEnabled = primaryAction !== null;
  const active = snoozeEnabled || primaryEnabled;

  const snoozeLabel = props.group
    ? gt`Snooze group`
    : gt({ context: "verb, thread action" })`Snooze`;
  const snoozeArmedLabel = gt`Release to snooze`;

  const primaryPresentation: {
    readonly label: string;
    readonly armedLabel: string;
    readonly symbol: "checkmark" | "arrow.uturn.backward" | "clock";
    readonly tone: "settle" | "unsettle" | "unsnooze";
  } =
    primaryAction === "unsnoozeThread"
      ? {
          label: props.group ? gt`Wake group` : gt`Wake thread`,
          armedLabel: gt`Release to wake`,
          symbol: "clock",
          tone: "unsnooze",
        }
      : primaryAction === "unsettleThread"
        ? {
            label: gt({ context: "verb, thread action" })`Un-settle`,
            armedLabel: gt`Release to reopen`,
            symbol: "arrow.uturn.backward",
            tone: "unsettle",
          }
        : {
            label: gt({ context: "verb, thread action" })`Settle`,
            armedLabel: gt`Release to settle`,
            symbol: "checkmark",
            tone: "settle",
          };

  const returnHomeIfStillFocused = useStableCallback(
    (target: { readonly environmentId: string; readonly threadId: string }) => {
      if (isFocusedThreadRoute(navigation.getState(), target)) {
        props.onReturnHome();
      }
    },
  );

  const handleCommit = useStableCallback((event: NativeSwipeBackTriageCommitEvent) => {
    const outcome = resolveSwipeBackReleaseOutcome({
      armed: event.action,
      popped: event.popped,
    });
    if (outcome.kind === "open-snooze-sheet") {
      if (!snoozeEnabled) return;
      if (props.group) {
        props.group.openSnoozeForReturn();
      } else {
        props.snooze.open({ returnHome: true });
      }
      return;
    }
    if (outcome.kind === "run-primary" && primaryAction !== null && props.thread) {
      const targetThread = props.thread;
      const target = {
        environmentId: String(targetThread.environmentId),
        threadId: String(targetThread.id),
      };
      const runPrimary = props.group
        ? props.group.runPrimaryAction(primaryAction)
        : props.triage[primaryAction](targetThread);
      void (async () => {
        const succeeded = await runPrimary;
        if (succeeded && outcome.shouldGoBack) {
          returnHomeIfStillFocused(target);
        }
      })();
    }
  });

  const handleNormalBack = useStableCallback(() => {
    if (isSwipeBackToHomeRoute(navigation.getState())) {
      props.onReturnHome();
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the active header's swipe-back triage descriptor to Android's outer pan host
  useEffect(() => {
    if (Platform.OS !== "android" || !androidStore) return;
    if (!active) {
      androidStore.publish(null);
      return;
    }
    androidStore.publish({
      enabled: true,
      snoozeEnabled,
      snoozeLabel,
      snoozeArmedLabel,
      primaryEnabled,
      primaryLabel: primaryPresentation.label,
      primaryArmedLabel: primaryPresentation.armedLabel,
      primarySymbol: primaryPresentation.symbol,
      primaryTone: primaryPresentation.tone,
      onCommit: handleCommit,
      onNormalBack: handleNormalBack,
    });
    return () => {
      androidStore.publish(null);
    };
  }, [
    active,
    androidStore,
    handleCommit,
    handleNormalBack,
    primaryEnabled,
    primaryPresentation.armedLabel,
    primaryPresentation.label,
    primaryPresentation.symbol,
    primaryPresentation.tone,
    snoozeArmedLabel,
    snoozeEnabled,
    snoozeLabel,
  ]);

  const snoozeSheet = props.group
    ? props.groupSnoozeSheet
    : props.thread
      ? props.snooze.sheet({
          presets: props.snoozePresets,
          onSnooze: (time, note, context) => {
            const targetThread = props.thread;
            if (!targetThread) return;
            const target = {
              environmentId: String(targetThread.environmentId),
              threadId: String(targetThread.id),
            };
            void (async () => {
              const succeeded = await props.triage.snoozeThread(targetThread, time, note);
              if (succeeded && context?.returnHome) {
                returnHomeIfStillFocused(target);
              }
            })();
          },
        })
      : null;

  return (
    <>
      {Platform.OS === "ios" ? (
        <NativeSwipeBackTriageObserver
          enabled={active}
          snoozeEnabled={snoozeEnabled}
          snoozeLabel={snoozeLabel}
          snoozeArmedLabel={snoozeArmedLabel}
          primaryEnabled={primaryEnabled}
          primaryLabel={primaryPresentation.label}
          primaryArmedLabel={primaryPresentation.armedLabel}
          primarySymbol={primaryPresentation.symbol}
          primaryTone={primaryPresentation.tone}
          appearance={themeAppearance}
          onCommit={handleCommit}
        />
      ) : null}
      {snoozeSheet}
    </>
  );
}
