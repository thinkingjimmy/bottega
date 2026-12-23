/**
 * [INPUT]: Provider instances, selection restrictions, and the current message resolver.
 * [OUTPUT]: Shared provider picker props, disabled states, and localized tooltips.
 * [POS]: Provider rules for the docked strip and the standalone picker sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "~/providerInstances";

type ProviderAvailability = {
  disabledInstanceIds?: ReadonlySet<ProviderInstanceId> | undefined;
  selectableUnavailableInstanceIds?: ReadonlySet<ProviderInstanceId> | undefined;
  getDisabledInstanceTooltip?: ((entry: ProviderInstanceEntry) => string) | undefined;
};

export interface ModelPickerProviderProps extends ProviderAvailability {
  selectedInstanceId: ProviderInstanceId | "favorites";
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  onFocusSearch: () => void;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  /** Resolved over the picker's full instance list, so the rail matches the rows and trigger. */
  badgeTextByInstanceId: ReadonlyMap<ProviderInstanceId, string>;
  showFavorites?: boolean;
}

function describeUnavailableInstance(
  entry: ProviderInstanceEntry,
  resolve: MessageResolver,
): string {
  const label = entry.displayName;
  // An unavailable instance (a driver this build lacks or the policy leaves out) says why instead.
  if ((!entry.enabled && entry.isAvailable) || entry.status === "disabled") {
    return resolve(msg`${{ label }}: Disabled in settings.`);
  }
  if (entry.status === "ready" && entry.isAvailable) {
    return label;
  }
  const message = entry.snapshot.message?.trim();
  if (message) {
    return resolve(
      entry.status === "error"
        ? msg`${{ label }}: Unavailable. ${{ message }}`
        : entry.status === "warning"
          ? msg`${{ label }}: Limited. ${{ message }}`
          : msg`${{ label }}: Not ready. ${{ message }}`,
    );
  }
  return resolve(
    entry.status === "error"
      ? msg`${{ label }}: Unavailable.`
      : entry.status === "warning"
        ? msg`${{ label }}: Limited.`
        : msg`${{ label }}: Not ready.`,
  );
}

export function modelPickerProviderStatus(
  entry: ProviderInstanceEntry,
  props: ProviderAvailability,
  resolve: MessageResolver,
) {
  const isUnavailable = !isProviderInstancePickerReady(entry);
  const isContextDisabled = props.disabledInstanceIds?.has(entry.instanceId) ?? false;
  const unavailableSelectionIsReachable =
    props.selectableUnavailableInstanceIds?.has(entry.instanceId) ?? false;
  const isDisabled = (isUnavailable && !unavailableSelectionIsReachable) || isContextDisabled;
  const tooltip = isUnavailable
    ? describeUnavailableInstance(entry, resolve)
    : isContextDisabled
      ? (props.getDisabledInstanceTooltip?.(entry) ?? entry.displayName)
      : entry.displayName;

  return { isDisabled, tooltip };
}
