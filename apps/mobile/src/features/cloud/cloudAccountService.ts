import type { getClerkInstance } from "@clerk/expo";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import {
  createCloudAccountService,
  ManagedRelay,
  managedRelaySessionAtom,
  setManagedRelaySession,
} from "@t3tools/client-runtime/relay";
import {
  reportAtomCommandResult,
  runAtomCommand,
  settleAsyncResult,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
// bottega: The sign-in id identifies one account sign-in on this device.
import { connectSignIn } from "@t3tools/shared/bottega/connectSignIn";
import * as Effect from "effect/Effect";

import { runtime } from "../../lib/runtime";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  getComposerCloudAccountId,
  restoreCloudComposerDrafts,
} from "../../state/use-composer-drafts";
import {
  releaseAgentAwarenessRelayTokenProvider,
  setAgentAwarenessRelayTokenProvider,
  unregisterAgentAwarenessDeviceForCurrentUser,
} from "../agent-awareness/remoteRegistration";
import { removeCloudEnvironments } from "./cloud-drafts";
import { clearConnectOnboardingRequest, requestConnectOnboarding } from "./connectOnboarding";
import { resolveRelayClerkTokenOptions } from "./publicConfig";
// bottega: Persist signed-in Connect account metadata for optimistic cold-start launch and UI.
import {
  cacheCloudAccountFromClerkUser,
  clearCachedCloudAccount,
  disposeOptimisticCloudSession,
  handoffOptimisticCloudSession,
} from "../apps/connect/cachedCloudAccount";

// bottega: only a confirmed account can resume its pending sign-outs.
import { connectRevocations } from "../apps/connect/connectRevocations";
import type { ClerkLikeForSignOut } from "@t3tools/client-runtime/bottega/connect-sign-out";

type ClerkInstance = ReturnType<typeof getClerkInstance>;

export function deactivateCloudRelayAccount(): void {
  setAgentAwarenessRelayTokenProvider(null);
  setManagedRelaySession(appAtomRegistry, null);
}

export function activateCloudRelayAccount(
  accountId: string,
  tokenProvider: () => Promise<string | null>,
): void {
  setAgentAwarenessRelayTokenProvider(tokenProvider, accountId);
  setManagedRelaySession(appAtomRegistry, {
    accountId,
    readClerkToken: tokenProvider,
  });
}

function clerkTokenReader(clerk: ClerkInstance): () => Promise<string | null> {
  return async () =>
    clerk.session ? await clerk.session.getToken(resolveRelayClerkTokenOptions()) : null;
}

const cleanUpCloudAccount = async (
  clerk: ClerkInstance,
  accountId: string | null,
  wasActive: boolean,
) => {
  const removal = await runAtomCommand(appAtomRegistry, removeCloudEnvironments, accountId, {
    reportFailure: false,
    reportDefect: false,
  });
  if (removal._tag !== "Success") throw squashAtomCommandFailure(removal);
  const results = await Promise.all([
    settleAsyncResult(() =>
      runtime.runPromiseExit(
        ManagedRelay.ManagedRelayClient.pipe(Effect.flatMap((client) => client.resetTokenCache)),
      ),
    ),
    ...(wasActive
      ? [
          settleAsyncResult(() =>
            runtime.runPromiseExit(
              unregisterAgentAwarenessDeviceForCurrentUser(clerkTokenReader(clerk)),
            ),
          ),
        ]
      : []),
  ]);
  // bottega: a failed token reset must block the next account.
  const tokenReset = results[0];
  if (tokenReset._tag !== "Success") throw squashAtomCommandFailure(tokenReset);
  for (const result of results) {
    reportAtomCommandResult(result, { label: "cloud account cleanup" });
  }
};

export const cloudAccountService = createCloudAccountService<ClerkInstance>({
  deactivate: () => {
    // bottega: Signing out drops the sign-in id and cached account snapshot so the next sign-in starts fresh.
    connectRevocations.deactivate();
    connectSignIn.observe(null);
    disposeOptimisticCloudSession();
    clearCachedCloudAccount();
    deactivateCloudRelayAccount();
  },
  // Detaching is not a sign-out: the user is usually still signed in, so keep
  // lock-screen activities and the persisted registration for the next attach.
  detach: () => {
    // bottega: detaching does not revoke the current login.
    connectRevocations.deactivate(true);
    // bottega: Release any optimistic Clerk waiter when detaching.
    disposeOptimisticCloudSession();
    releaseAgentAwarenessRelayTokenProvider();
    setManagedRelaySession(appAtomRegistry, null);
  },
  // A not-yet-presented onboarding request belongs to the account that left.
  onSignOutTransition: clearConnectOnboardingRequest,
  // bottega: keep the cleanup step separate from the account and relay responses.
  cleanUp: ({ source, accountId, wasActive }) =>
    connectRevocations.cleanUp(accountId, () => cleanUpCloudAccount(source, accountId, wasActive)),
  prepare: async ({ source, accountId, isCurrent }) => {
    // bottega: Immediately drop a mismatched optimistic session before running cleanup.
    const activeSession = appAtomRegistry.get(managedRelaySessionAtom);
    if (activeSession !== null && activeSession.accountId !== accountId) {
      disposeOptimisticCloudSession();
      clearCachedCloudAccount();
      deactivateCloudRelayAccount();
    }
    const storedAccount = await getComposerCloudAccountId();
    if (storedAccount !== null && storedAccount !== accountId) {
      await connectRevocations.cleanUp(storedAccount, () =>
        cleanUpCloudAccount(source, storedAccount, false),
      );
    }
    if (connectRevocations.needsCleanup(accountId)) {
      await connectRevocations.cleanUp(accountId, () =>
        cleanUpCloudAccount(source, accountId, false),
      );
    }
    if (!isCurrent()) return;
    await restoreCloudComposerDrafts(accountId);
  },
  activate: ({ source, accountId, isAccountTransition }) => {
    // bottega: The sign-in id follows the live Clerk session, so a renewed session reads as a new sign-in.
    connectSignIn.observe(() => source.session?.id);
    const tokenReader = clerkTokenReader(source);
    // bottega: Hand off any pending optimistic token reads and cache the confirmed account identity.
    handoffOptimisticCloudSession(tokenReader);
    cacheCloudAccountFromClerkUser(source.user, accountId);
    activateCloudRelayAccount(accountId, tokenReader);
    // bottega: the old account cannot submit under a replacement token.
    connectRevocations.activate(accountId, source as unknown as ClerkLikeForSignOut);
    // bottega: Account-only Connect auto-connects all computers without a separate picker sheet.
    if (isAccountTransition && !isHidden("environments-page")) {
      requestConnectOnboarding(accountId);
    }
  },
});
