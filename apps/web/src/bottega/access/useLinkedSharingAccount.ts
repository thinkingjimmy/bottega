/**
 * [INPUT]: The host's Connect link, the viewer's profile, and local relay permissions.
 * [OUTPUT]: The identity and sign-out action for the account shown in Sharing & access.
 * [POS]: Connects the host account card to its saved link and the current window.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthRelayReadScope, AuthRelayWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { readCachedCloudLinkState, useCloudLinkState } from "~/cloud/cloudLinkState";
import { unlinkEnvironment } from "~/cloud/linkEnvironmentAtoms";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useSharingAccount } from "./AccessAccount";
import { SharingAccountProfile, linkedAccountLabel } from "./AccessAccount.logic";

const SavedProfile = Schema.NullOr(SharingAccountProfile);

export function useLinkedSharingAccount(environmentId: EnvironmentId | null) {
  const gt = useGT();
  const m = useMessages();
  const viewer = useSharingAccount();
  const link = useCloudLinkState(environmentId);
  const state = link.data;
  const id = state?.linked && !state.linkRevoked ? state.cloudUserId : null;
  const viewerMatches = id !== null && viewer.signedIn && viewer.userId === id;
  const label = viewer.name ?? viewer.email;
  const profile = viewer.signedIn && viewer.userId && label ? { id: viewer.userId, label } : null;
  const [saved, save] = useLocalStorage(
    `bottega:linked-account:${environmentId}`,
    null,
    SavedProfile,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep only the confirmed host account's display name in this client's storage.
  useEffect(() => {
    if (!state || !environmentId) return;
    if (id && viewerMatches && label) {
      if (saved?.id !== id || saved.label !== label) save({ id, label });
    } else if (saved && saved.id !== id) {
      save(null);
    }
  }, [environmentId, id, label, save, saved, state, viewerMatches]);

  const canRead = useEnvironmentScope(environmentId, AuthRelayReadScope);
  const canWrite = useEnvironmentScope(environmentId, AuthRelayWriteScope);
  const unlink = useAtomCommand(unlinkEnvironment, { reportFailure: false });
  const [unlinking, setUnlinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loading = canRead && !state && !link.error;
  const canSignOut = id ? canWrite : viewer.signedIn && (!canRead || state !== null);

  async function signOut() {
    if (!canSignOut || unlinking) return false;
    if (!id) return viewer.signOut();
    if (!environmentId || !readEnvironmentScope(environmentId, AuthRelayWriteScope)) return false;
    const target = { environmentId };
    if (readCachedCloudLinkState(target)?.cloudUserId !== id) {
      setError(gt`Could not sign out.`);
      link.refresh();
      return false;
    }
    if (viewerMatches) return viewer.signOut();
    setUnlinking(true);
    setError(null);
    const result = await unlink({ target, clerkToken: null }).finally(() => {
      link.refresh();
      setUnlinking(false);
    });
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) {
      setError(thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`Could not sign out.`);
    }
    return false;
  }

  return {
    id,
    label: linkedAccountLabel(id, profile, saved),
    active: viewerMatches ? viewer.active : id !== null && (state?.managedTunnelActive ?? true),
    viewerMatches,
    canSignOut,
    loading,
    busy:
      unlinking ||
      viewer.busy ||
      viewer.signInStatus === "loading" ||
      (viewer.signedIn && !viewer.userId),
    error: error ?? viewer.error,
    signOut,
  };
}
