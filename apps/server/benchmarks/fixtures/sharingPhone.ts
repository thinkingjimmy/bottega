/**
 * [INPUT]: A scenario home, a synthetic account ID, and a seed or cleanup action.
 * [OUTPUT]: A host binding and renewed phone sessions created through the real auth service.
 * [POS]: Server fixture for the Sharing & access web scenario.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as EnvironmentAuth from "../../src/auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../../src/auth/ServerSecretStore.ts";
import { CLOUD_LINKED_USER_ID } from "../../src/cloud/config.ts";
import * as ServerConfig from "../../src/config.ts";

const [action, scenarioHome, accountId] = process.argv.slice(2);
if (!scenarioHome || !accountId || (action !== "seed" && action !== "cleanup")) {
  throw new Error("Expected seed or cleanup, the scenario home, and the account ID.");
}

const phoneKey = "sharing-scenario-phone";
await Effect.runPromise(
  Effect.gen(function* () {
    const secrets = yield* ServerSecretStore.ServerSecretStore;
    const auth = yield* EnvironmentAuth.EnvironmentAuth;
    if (action === "cleanup") {
      yield* auth.revokeConnectDevice(phoneKey);
      yield* secrets.remove(CLOUD_LINKED_USER_ID);
      return;
    }
    yield* secrets.set(CLOUD_LINKED_USER_ID, new TextEncoder().encode(accountId));
    for (let session = 0; session < 2; session++) {
      const { credential } = yield* auth.issueConnectCredential({
        proofKeyThumbprint: phoneKey,
        requireApproval: false,
      });
      yield* auth.exchangeBootstrapCredentialForAccessToken(
        credential,
        undefined,
        { label: "Bottega Mobile", deviceType: "mobile", os: "Android" },
        { proofKeyThumbprint: phoneKey },
      );
    }
  }).pipe(
    Effect.provide(
      EnvironmentAuth.layerRuntime.pipe(
        Layer.provide(ServerConfig.layerTest(scenarioHome, scenarioHome)),
        Layer.provideMerge(Layer.merge(NodeCrypto.layer, NodeServices.layer)),
      ),
    ),
    Effect.scoped,
  ),
);
