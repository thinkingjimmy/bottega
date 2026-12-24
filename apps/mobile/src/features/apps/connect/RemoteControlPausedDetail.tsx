/**
 * [INPUT]: The shared availability of a computer, showPausedExplanation, the navigation focus of the screen, and the app's translations.
 * [OUTPUT]: Every way the phone says that a computer is paused. useRemoteControlPaused reads the one answer. The explanation is one sentence, as a hook, a line of text, a full-page notice, and the content of a thread whose messages are not on the phone; the status of a cached conversation opens the Connect screen. An explanation that is visible on the focused screen makes the phone ask the relay again.
 * [POS]: The only place that writes the paused explanation, so no screen can show it without the automatic check. The phone cannot end a pause: none of these offers a retry.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { NavigationContext, useNavigation } from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import { use, useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text, type AppTextProps } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { openSettings } from "../../settings/settings-navigation";
import type { FloatingWorkingStatus } from "../../threads/floating-working-status";
import type { ThreadContentPresentation } from "../../threads/threadContentPresentation";
import { environmentAvailabilityByIdAtom } from "../workspace/environmentAvailabilityAtom";
import { showPausedExplanation } from "./remoteControlPausedRecheck";

/** True when the shared availability of the computer says that its remote control is paused. */
export function useRemoteControlPaused(environmentId: EnvironmentId | null | undefined): boolean {
  return useAtomValue(
    environmentAvailabilityByIdAtom,
    (byId) => environmentId != null && byId.get(environmentId) === "remoteControlPaused",
  );
}

const alwaysFocused = () => () => undefined;

/**
 * True while the screen that renders the caller is the one in view: focused, and in the tab
 * that is shown. A screen under another one, and a retained tab, stay mounted and are not.
 * Outside a navigator, as in first setup, the caller is what the user sees.
 */
function useScreenShown(): boolean {
  const navigation = use(NavigationContext);
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const focused = useSyncExternalStore(
    navigation === undefined
      ? alwaysFocused
      : (onChange) => {
          const stopFocus = navigation.addListener("focus", onChange);
          const stopBlur = navigation.addListener("blur", onChange);
          return () => {
            stopFocus();
            stopBlur();
          };
        },
    () => navigation?.isFocused() ?? true,
  );
  return focused && tabActive;
}

/**
 * The explanation of a paused computer. Pass whether the caller shows it now: while it is
 * visible on the screen in view, the phone looks for the end of the pause.
 */
export function useRemoteControlPausedDetail(shown: boolean): string {
  const gt = useGT();
  const visible = useScreenShown() && shown;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the relay again for as long as the explanation is visible
  useEffect(() => (visible ? showPausedExplanation() : undefined), [visible]);
  return gt`Remote control is paused. Open Bottega on your computer to see why.`;
}

export function RemoteControlPausedDetail(props: Pick<AppTextProps, "className" | "textRole">) {
  const detail = useRemoteControlPausedDetail(true);
  return (
    <Text textRole={props.textRole} className={cn("text-foreground-muted", props.className)}>
      {detail}
    </Text>
  );
}

/** The title and the explanation of a paused computer, for a page that has its own layout. */
export function useRemoteControlPausedPage(shown: boolean): {
  readonly title: string;
  readonly detail: string;
} {
  const gt = useGT();
  const detail = useRemoteControlPausedDetail(shown);
  return { title: gt({ context: "connection status" })`Remote control paused`, detail };
}

/** Takes the place of the connection notice of a paused computer: the same layout, no retry. */
export function RemoteControlPausedNotice() {
  const page = useRemoteControlPausedPage(true);
  return (
    <View className="flex-1 items-center justify-center px-8">
      <View className="max-w-[320px] items-center gap-3">
        <SymbolView
          name="pause.fill"
          size={24}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
        <Text className="text-center text-lg font-t3-bold text-foreground">{page.title}</Text>
        <Text className="text-center text-sm leading-normal text-foreground-muted">
          {page.detail}
        </Text>
      </View>
    </View>
  );
}

/**
 * What a thread shows in place of its messages when they are not on this phone and its
 * computer is paused: the explanation, not a wait and not "reconnect". Null for a thread
 * whose messages are cached, which stay readable, and for every other computer.
 */
export function usePausedThreadContent(
  environmentId: EnvironmentId | null,
  messagesCached: boolean,
): ThreadContentPresentation | null {
  const shown = useRemoteControlPaused(environmentId) && !messagesCached;
  const page = useRemoteControlPausedPage(shown);
  return shown ? { kind: "unavailable", ...page } : null;
}

/**
 * The status of a conversation whose computer is paused: the reading in place of a failed or
 * retrying connection, and a tap that opens the Connect screen, which says why. Null for
 * every other computer.
 */
export function usePausedConnectionStatus(
  environmentId: EnvironmentId,
): Extract<FloatingWorkingStatus, { readonly kind: "connection" }> | null {
  const gt = useGT();
  const navigation = useNavigation();
  if (!useRemoteControlPaused(environmentId)) return null;
  return {
    kind: "connection",
    label: gt({ context: "connection status" })`Remote control paused`,
    onPress: () => openSettings(navigation, "SettingsEnvironments"),
  };
}
