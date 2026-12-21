/**
 * [INPUT]: showPausedExplanation, host availability, and the app's translations.
 * [OUTPUT]: The one sentence that says why a paused computer cannot be used, as a hook, as a line of text, and as the full-page notice of a thread that cannot load and of its terminal, review and file preview. Each of them, while on screen, makes the phone ask the relay again. Also the status of a cached conversation of a paused computer, which opens the Connect screen.
 * [POS]: The only place that writes the paused explanation, so no screen can show it without the automatic check. The phone cannot end a pause: none of these offers a retry.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useEffect } from "react";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text, type AppTextProps } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { openSettings } from "../../settings/settings-navigation";
import type { FloatingWorkingStatus } from "../../threads/floating-working-status";
import { environmentAvailabilityByIdAtom } from "../workspace/environmentAvailabilityAtom";
import { showPausedExplanation } from "./remoteControlPausedRecheck";

/** The explanation of a paused computer. While `shown`, the phone looks for the end of the pause. */
export function useRemoteControlPausedDetail(shown: boolean): string {
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the relay again for as long as the explanation is on screen
  useEffect(() => (shown ? showPausedExplanation() : undefined), [shown]);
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

/** Takes the place of the connection notice of a paused computer: the same layout, no retry. */
export function RemoteControlPausedNotice() {
  const gt = useGT();
  return (
    <View className="flex-1 items-center justify-center px-8">
      <View className="max-w-[320px] items-center gap-3">
        <SymbolView
          name="pause.fill"
          size={24}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
        <Text className="text-center text-lg font-t3-bold text-foreground">
          {gt({ context: "connection status" })`Remote control paused`}
        </Text>
        <RemoteControlPausedDetail className="text-center text-sm leading-normal" />
      </View>
    </View>
  );
}

/**
 * The status of a conversation whose connection failed because its computer is paused: the
 * reading in place of the failure, and a tap that opens the Connect screen, which says why.
 * Null for every other failure: a phone that is offline still reads as offline.
 */
export function usePausedConnectionStatus(
  environmentId: EnvironmentId,
  connectionState: EnvironmentConnectionPhase,
): Extract<FloatingWorkingStatus, { readonly kind: "connection" }> | null {
  const gt = useGT();
  const navigation = useNavigation();
  const paused = useAtomValue(
    environmentAvailabilityByIdAtom,
    (byId) => byId.get(environmentId) === "remoteControlPaused",
  );
  if (!paused || connectionState !== "error") return null;
  return {
    kind: "connection",
    label: gt({ context: "connection status" })`Remote control paused`,
    onPress: () => openSettings(navigation, "SettingsEnvironments"),
  };
}
