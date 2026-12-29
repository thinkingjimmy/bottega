/**
 * [INPUT]: The current verified account, its existing relay session, device key and local journal.
 * [OUTPUT]: Shared sign-out, account-switch recovery and per-host status for web, desktop and mobile.
 * [POS]: Adapts the Connect sign-out queue to the app's existing discovery and account lifecycle.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { RelayApi } from "@t3tools/contracts/relay";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import { normalizeSecureRelayUrl } from "@t3tools/shared/relayUrl";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { msg, type M } from "gt-i18n";

import { ManagedRelayClient, ManagedRelayDpopSigner } from "../relay/managedRelay.ts";
import { managedRelaySessionAtom } from "../relay/managedRelayState.ts";
import type { RelayEnvironmentDiscoveryState } from "../relay/discovery.ts";
import {
  makeConnectSignOutQueue,
  revokeClerkSignInSession,
  type ClerkLikeForSignOut,
  type PendingSignOut,
} from "./connectSignOut.ts";

type Services = ManagedRelayClient | ManagedRelayDpopSigner | HttpClient.HttpClient;

const journalKey = (id: string) =>
  "bottega.connect.revocations." + connectSignInId("account:" + id);

export function makeConnectRevocationClient(options: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly run: <A, E>(effect: Effect.Effect<A, E, Services>) => Promise<A>;
  readonly discovery: () => Atom.Atom<RelayEnvironmentDiscoveryState>;
  readonly read: (key: string) => string | null;
  readonly write: (key: string, value: string) => void;
  readonly remove: (environmentId: EnvironmentId) => Promise<void>;
}) {
  const { registry, run } = options;
  const pending = Atom.make<ReadonlyArray<PendingSignOut>>([]).pipe(Atom.keepAlive);
  const storageFailed = Atom.make(false).pipe(Atom.keepAlive);
  const unavailable = () => registry.set(storageFailed, true);
  const queue = makeConnectSignOutQueue({
    read: (id) => options.read(journalKey(id)),
    write: (id, value) => options.write(journalKey(id), value),
    changed: (jobs) => registry.set(pending, jobs),
  });
  let owner: {
    userId: string;
    signInId: string;
    key: Promise<string | null>;
    explicit: boolean;
    current: () => boolean;
    unlink: (environmentId: EnvironmentId) => Promise<unknown>;
  } | null = null;
  let stop: (() => void) | undefined;
  let remembering: Promise<void> | undefined;
  let restore: (() => void) | undefined;
  const retry = async (evidence?: Parameters<typeof queue.retry>[0]) => {
    if (registry.get(storageFailed) && restore) {
      restore();
      return;
    }
    await queue.retry(evidence).catch(unavailable);
  };

  function activate(userId: string, clerk: ClerkLikeForSignOut) {
    const session = registry.get(managedRelaySessionAtom);
    const id = clerk.session?.id;
    if (!id || !session || session.accountId !== userId) return;
    const current = () =>
      registry.get(managedRelaySessionAtom) === session && clerk.session?.id === id;
    stop?.();
    restore = () => {
      if (current()) activate(userId, clerk);
    };
    registry.set(storageFailed, false);
    owner = {
      userId,
      signInId: connectSignInId(id),
      current,
      explicit: false,
      key: run(ManagedRelayDpopSigner.use((s) => s.thumbprint)).catch(() => null),
      unlink: (environmentId) =>
        run(
          Effect.gen(function* () {
            const clerkToken = yield* session.readClerkToken();
            if (!clerkToken || !current())
              return yield* Effect.fail("sign_in_unavailable" as const);
            const relay = yield* ManagedRelayClient;
            yield* relay.unlinkEnvironment({ clerkToken, environmentId });
          }),
        ),
    };
    try {
      queue.activate({
        userId,
        submit: (payload) =>
          run(
            Effect.gen(function* () {
              const baseUrl = normalizeSecureRelayUrl((yield* ManagedRelayClient).relayUrl);
              const token = yield* session.readClerkToken();
              if (!baseUrl || !token || !current())
                return yield* Effect.fail("sign_in_unavailable" as const);
              const api = yield* HttpApiClient.group(RelayApi, {
                group: "client",
                baseUrl,
                httpClient: yield* HttpClient.HttpClient,
              });
              return yield* api.submitConnectRevocation({
                headers: { authorization: `Bearer ${token}` },
                payload,
              });
            }).pipe(Effect.timeout("10 seconds")),
          ),
        revoke: (targetSignInId) =>
          revokeClerkSignInSession({
            clerk,
            signedIn: current() && targetSignInId !== connectSignInId(id),
            targetSignInId,
          }),
        remove: async (id) => {
          if (!current()) throw new Error("The sign-in changed.");
          await options.remove(id);
        },
      });
    } catch {
      unavailable();
      return;
    }
    void retry();
    // Reuse discovery's successful lists, including its network and foreground recovery.
    let last: number | undefined;
    stop = registry.subscribe(options.discovery(), (state) => {
      if (
        !current() ||
        state.offline ||
        state.refreshing ||
        !state.listed ||
        state.listedAt === last
      )
        return;
      last = state.listedAt;
      if (queue.pending().length) void retry();
    });
  }
  function deactivate(detach = false) {
    stop?.();
    stop = undefined;
    const previous = owner;
    owner = null;
    restore = undefined;
    queue.activate(null);
    registry.set(storageFailed, false);
    // An externally triggered account switch may arrive after Clerk dropped the token.
    // Record the displaced login locally. The next account must never send it.
    if (previous && !previous.explicit && !detach) {
      remembering = previous.key
        .then((key) => {
          if (!key) return;
          queue.remember(previous.userId, {
            proofKeyThumbprint: key,
            signInId: previous.signInId,
          });
        })
        .catch(() => {
          if (!owner) unavailable();
        });
    }
  }

  async function cleanUp(userId: string | null, clear: () => Promise<void>) {
    let ok = false;
    try {
      await clear();
      ok = true;
    } finally {
      if (userId) {
        await remembering;
        queue.cleaned(userId, ok);
      }
    }
  }

  async function signOut(end: () => Promise<void>, environmentId?: EnvironmentId) {
    const original = owner;
    if (!original || !original.current()) throw new Error("Connect sign-in unavailable");
    const proofKeyThumbprint = await original.key;
    if (!proofKeyThumbprint || !original.current()) throw new Error("Connect device unavailable");
    const { userId, signInId } = original;
    const job = await queue.start({
      userId,
      target: { signInId, proofKeyThumbprint, ...(environmentId && { environmentId }) },
      hosts: [],
      own: true,
      removeLink: Boolean(environmentId),
    });
    // A link that names no login cannot be matched, and it would keep its place in the account's
    // plan. The user signs this computer out now, so the live sign-in removes it. When that
    // fails, the sign-out stops before the computer forgets its link, and can be tried again.
    if (environmentId && job?.link === "unverified") {
      await original.unlink(environmentId);
      await retry();
    }
    if (!original.current()) throw new Error("The sign-in changed.");
    original.explicit = true;
    try {
      await end();
    } catch (error) {
      original.explicit = false;
      throw error;
    }
    // Clerk can notify its observers before signOut resolves.
    return queue.ended(userId, signInId);
  }
  return {
    activate,
    deactivate,
    cleanUp,
    needsCleanup: queue.needsCleanup,
    signOut,
    pending,
    storageFailed,
    start: queue.start,
    retry,
  };
}

export function explainSignOut(
  m: M,
  job: PendingSignOut,
  name: (id: EnvironmentId) => string,
  own = false,
) {
  const messages: string[] = [];
  if (job.delivery === "unsent")
    messages.push(m(msg("The relay has not received the sign-out request.")));
  if (job.delivery === "unverified" || job.link === "unverified")
    messages.push(m(msg("The sign-in or list of computers still needs to be verified.")));
  if (job.delivery === "accepted" && job.hosts.length) {
    messages.push(
      job.hosts.length === 1
        ? m(msg("Waiting for one computer to confirm sign-out."))
        : m(msg`Waiting for confirmation from ${{ count: job.hosts.length }} computers.`),
    );
  }
  for (const host of job.hosts) {
    const computer = name(host.environmentId);
    switch (host.status) {
      case "outdated":
        messages.push(m(msg`Update Bottega on ${{ computer }}.`));
        break;
      case "permission":
        messages.push(m(msg`You cannot manage access on ${{ computer }}.`));
        break;
      case "offline":
        messages.push(m(msg`${{ computer }} is offline.`));
        break;
      case "unknown":
        messages.push(m(msg`Access on ${{ computer }} has not been verified.`));
        break;
      case "failed":
        messages.push(m(msg`${{ computer }} could not finish signing out.`));
        break;
      default:
        messages.push(computer);
    }
  }
  if (!own && job.clerk === "failed") messages.push(m(msg("Could not end the account session.")));
  if (job.link === "failed")
    messages.push(m(msg("Could not remove the computer from the account.")));
  if (job.cleanup === "account") messages.push(m(msg("Finishing local sign-out.")));
  if (job.cleanup === "failed" || job.cleanup === "account-failed")
    messages.push(m(msg("Could not remove the local Connect routes.")));
  if (job.delivery !== "accepted" || job.hosts.length)
    messages.push(m(msg("Computers that have not confirmed may still allow access.")));
  return messages.join(" ");
}
