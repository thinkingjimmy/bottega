/**
 * [INPUT]: The live environment credential, the active link, recorded peer links and host settings.
 * [OUTPUT]: A single host reconciliation loop and authenticated success or failure receipts.
 * [POS]: Starts on server activation, independently of the account plan and client connections.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isSecureRelayUrl } from "@t3tools/shared/relayUrl";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { HostPowerMonitor } from "../background/HostPowerMonitor.ts";
import type { CloudManagedEndpointRuntime } from "../cloud/ManagedEndpointRuntime.ts";
import { CLOUD_LINKED_USER_ID, CLOUD_LINK_REVOKED, readRelayConnection } from "../cloud/config.ts";
import type { PeerLinks } from "../peer/PeerLinks.ts";
import { makeRelayEnvironmentClient } from "../relay/relayEnvironmentClient.ts";
import * as ServerSettings from "../serverSettings.ts";
import { ConnectCheckPending, type HostCheckLink } from "./connectHostChecks.ts";
import { resolveConnectLinkBinding } from "./connectTokenRenewal.ts";

export const startConnectChecks = Effect.fn("connectHostChecks.start")(function* (
  withLinkStateLock: CloudManagedEndpointRuntime["Service"]["withLinkStateLock"],
  peers: Pick<PeerLinks["Service"], "unlink" | "pendingRevocations">,
) {
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const checks = yield* auth.connectChecks;
  if (!checks.enabled) return;
  const { environmentId } = checks;
  const settings = yield* ServerSettings.ServerSettingsService;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const digest = yield* Digest.Digest;
  const httpClient = yield* HttpClient.HttpClient;
  const bindingOfLink = resolveConnectLinkBinding(secrets, digest, { includeDisabled: true });
  const current = withLinkStateLock(
    Effect.gen(function* () {
      const connection = yield* readRelayConnection.pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secrets),
      );
      const user = yield* secrets.get(CLOUD_LINKED_USER_ID);
      const binding = yield* bindingOfLink;
      if (
        !connection ||
        !isSecureRelayUrl(connection.url) ||
        Option.isNone(user) ||
        Option.isNone(binding)
      )
        return null;
      const account = new TextDecoder().decode(user.value);
      const client = yield* makeRelayEnvironmentClient(connection).pipe(
        Effect.provideService(HttpClient.HttpClient, httpClient),
      );
      const noRedirect = Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" });
      const onCurrentLink: HostCheckLink["onCurrentLink"] = (body) =>
        withLinkStateLock(
          Effect.gen(function* () {
            const latest = yield* bindingOfLink;
            if (Option.isNone(latest) || latest.value !== binding.value)
              return yield* new ConnectCheckPending({});
            return yield* body;
          }),
        );
      // An authenticated rejection is not an outage. A response to an old credential cannot
      // revoke the new one, even when the account did not change.
      const refused = onCurrentLink(
        Effect.gen(function* () {
          yield* checks.trigger("link");
          yield* secrets.set(CLOUD_LINK_REVOKED, new TextEncoder().encode("true"));
          yield* auth.revokeConnectAccess();
        }),
      );
      const link: HostCheckLink = {
        account,
        binding: binding.value,
        check: (version) =>
          client.server
            .checkConnectRevocations({
              params: { environmentId },
              payload: { userId: account, version },
            })
            .pipe(
              noRedirect,
              Effect.tapErrorTag("RelayAuthInvalidError", () => refused),
            ),
        apply: (record) =>
          auth.signOutConnectDevice(settings, undefined, record, {
            userId: account,
            version: record.version,
            peers,
          }),
        acknowledge: (version, applied) =>
          client.server
            .acknowledgeConnectRevocation({
              params: { environmentId },
              payload: { userId: account, version, applied },
            })
            .pipe(
              noRedirect,
              Effect.tapErrorTag("RelayAuthInvalidError", () => refused),
              Effect.map((receipt) => receipt.acknowledged && receipt.version === version),
            ),
        onCurrentLink,
      };
      return link;
    }),
  );
  const power = yield* HostPowerMonitor;
  yield* power.streamChanges.pipe(
    Stream.runForEach((state) => checks.power(state.suspended)),
    Effect.forkScoped({ startImmediately: true }),
  );
  yield* checks.start(current);
  if ((yield* power.snapshot).suspended) yield* checks.power(true);
});
