/**
 * [INPUT]: The current app registry, relay client, connection catalog and account-scoped storage.
 * [OUTPUT]: Local sign-out journal and progress notifications for Connect.
 * [POS]: The platform adapter shared by account settings and the Connect screen.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  explainSignOut,
  makeConnectRevocationClient,
} from "@t3tools/client-runtime/bottega/connect-revocations";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, type M } from "gt-react-native";
import * as SecureStore from "expo-secure-store";
import { environmentCatalog } from "../../../connection/catalog";
import { runtime } from "../../../lib/runtime";
import { appAtomRegistry } from "../../../state/atom-registry";
import { relayEnvironmentDiscovery } from "../../../state/relay";

export const connectRevocations = makeConnectRevocationClient({
  registry: appAtomRegistry,
  run: (effect) => runtime.runPromise(effect),
  discovery: () => relayEnvironmentDiscovery.stateValueAtom,
  read: (key) => SecureStore.getItem(key),
  write: (key, value) =>
    SecureStore.setItem(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  remove: async (id) => {
    const result = await runAtomCommand(
      appAtomRegistry,
      environmentCatalog.removeRelayEnvironments,
      id,
      { reportFailure: false },
    );
    if (!AsyncResult.isSuccess(result)) throw new Error("Connect route cleanup failed");
  },
});

export async function signOutAccount(
  m: M,
  end: () => Promise<void>,
  environmentId?: EnvironmentId,
) {
  const Dialog = await import("../../../components/ui/Dialog");
  try {
    const names = appAtomRegistry.get(relayEnvironmentDiscovery.stateValueAtom).environments;
    const progress = await connectRevocations.signOut(end, environmentId);
    if (!progress) return true;
    const title = m(msg("Sign-out is pending"));
    const detail = explainSignOut(
      m,
      progress,
      (id) => names.get(id)?.environment.label ?? id,
      true,
    );
    Dialog.alert(title, detail);
  } catch {
    const title = m(msg("Could not sign out. Try again."));
    Dialog.alert(title);
  }
  return false;
}
