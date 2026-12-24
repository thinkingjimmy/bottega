import { useAtomValue } from "@effect/atom-react";
import {
  canHideHostPressureUntilClear,
  type HostPressureHide,
  hideHostPressure,
  shownHostPressureKinds,
} from "@t3tools/client-runtime/host-pressure-dismissals";
// bottega: Forward host move-blocker capability to Bottega's native HostPressureSheet.
import { hostReportsMoveBlockers } from "@t3tools/client-runtime/state/peerLinks";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { useNowMinuteMs } from "../../lib/clock";
import { useServerConfigs } from "../../state/entities";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { useAtomCommand } from "../../state/use-atom-command";
// bottega: Present severe host pressure as a persistent top push banner that opens a native sheet.
import { HostPressureTopNotice } from "../apps/notifications/HostPressureSheet";
import type { StrainedHost } from "../apps/notifications/hostPressure.logic";

export type OpenThread = (target: {
  readonly environmentId: string;
  readonly threadId: string;
}) => void;

/**
 * Only severe pressure earns a warning: a machine that is merely busy is working as intended.
 * One notice however many machines are strained; tapping it opens a native sheet with details
 * and hide options, and swiping it away hides it until the problem clears.
 */
export function HostPressurePill(props: { readonly onOpenThread: OpenThread }) {
  const configs = useServerConfigs();
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const now = useNowMinuteMs();
  // Until preferences load it is unknown what was hidden, so nothing shows rather than flashing.
  const dismissals = AsyncResult.isSuccess(preferences)
    ? (preferences.value.hostPressureDismissals ?? [])
    : null;
  const strained =
    dismissals === null
      ? []
      : [...configs].flatMap(([environmentId, config]): ReadonlyArray<StrainedHost> => {
          const pressure = config.hostPressure;
          // A disconnected machine's last sample is stale, not a current warning.
          const connected = presentations.get(environmentId)?.connection.phase === "connected";
          if (!connected || pressure === undefined) return [];
          const kinds = shownHostPressureKinds(dismissals, { environmentId, pressure }, now);
          return kinds.length > 0
            ? [
                {
                  environmentId,
                  label: config.environment.label,
                  pressure,
                  kinds,
                  canForceStop: config.environment.capabilities.threadForceStop === true,
                  // bottega: Expose host Move eligibility to Bottega's native HostPressureSheet.
                  canMove: hostReportsMoveBlockers(config),
                },
              ]
            : [];
        });
  if (strained.length === 0) return null;
  const canHideUntilClear = canHideHostPressureUntilClear(strained);
  const hide = (choice: HostPressureHide) => {
    void savePreferences({
      transform: (current) => ({
        hostPressureDismissals: hideHostPressure(
          current.hostPressureDismissals ?? [],
          strained,
          choice,
          Date.now(),
        ),
      }),
    });
  };
  return (
    <HostPressureTopNotice
      strained={strained}
      canHideUntilClear={canHideUntilClear}
      onHide={hide}
      onOpenThread={props.onOpenThread}
    />
  );
}
