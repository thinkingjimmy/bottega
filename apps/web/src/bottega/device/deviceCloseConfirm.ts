/**
 * [INPUT]: Cached device state atom, client settings hydration, and thread overlay retention.
 * [OUTPUT]: confirmDeviceTabClose, readCachedDeviceState, and the reactive dialog request atom.
 * [POS]: Bridges useRightPanelSurfaceClose with BottegaDeviceCloseDialogHost.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { registerChatOverlay } from "~/components/chat/threadOverlayRetention";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  updateClientSettings,
} from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { deviceEnvironment } from "~/state/device";
import { resolveDeviceClosePolicy, type ClosingDeviceTarget } from "./deviceCloseConfirm.logic";

export type DeviceTabCloseDecision = "keep" | "stop" | "cancel";

export interface DeviceCloseDialogRequest {
  readonly threadKey: string;
  readonly targets: ReadonlyArray<ClosingDeviceTarget>;
  readonly resolve: (decision: DeviceTabCloseDecision) => void;
}

export const deviceCloseDialogAtom = Atom.make<DeviceCloseDialogRequest | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("bottega:device-close-dialog"),
);

registerChatOverlay((shown) => {
  const current = appAtomRegistry.get(deviceCloseDialogAtom);
  if (current !== null && !shown(current.threadKey)) {
    appAtomRegistry.set(deviceCloseDialogAtom, null);
    current.resolve("cancel");
  }
});

/** Reads the last received device state for an environment without starting a new subscription. */
export function readCachedDeviceState(environmentId: EnvironmentId): DeviceServiceState | null {
  try {
    const atom = deviceEnvironment.state({ environmentId, input: {} });
    const value = appAtomRegistry.get(atom);
    return AsyncResult.isSuccess(value) ? value.value : null;
  } catch {
    return null;
  }
}

export function settleDeviceCloseDialog(decision: DeviceTabCloseDecision, remember = false): void {
  const current = appAtomRegistry.get(deviceCloseDialogAtom);
  if (current === null) return;
  appAtomRegistry.set(deviceCloseDialogAtom, null);
  if (remember && (decision === "keep" || decision === "stop")) {
    void updateClientSettings({ deviceTabCloseAction: decision });
  }
  current.resolve(decision);
}

export async function confirmDeviceTabClose(input: {
  readonly threadRef: ScopedThreadRef;
  readonly targets: ReadonlyArray<ClosingDeviceTarget>;
}): Promise<DeviceTabCloseDecision> {
  if (input.targets.length === 0) return "keep";

  let preference = getClientSettings().deviceTabCloseAction;
  try {
    await ensureClientSettingsHydrated();
    preference = getClientSettings().deviceTabCloseAction;
  } catch {
    // Keep the last in-memory preference if settings hydration fails.
  }

  const policy = resolveDeviceClosePolicy(preference);
  if (policy === "keep" || policy === "stop") return policy;

  const previous = appAtomRegistry.get(deviceCloseDialogAtom);
  if (previous !== null) {
    appAtomRegistry.set(deviceCloseDialogAtom, null);
    previous.resolve("cancel");
  }

  return new Promise<DeviceTabCloseDecision>((resolve) => {
    appAtomRegistry.set(deviceCloseDialogAtom, {
      threadKey: scopedThreadKey(input.threadRef),
      targets: input.targets,
      resolve,
    });
  });
}
