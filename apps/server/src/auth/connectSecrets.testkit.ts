/**
 * [INPUT]: A server secret store service.
 * [OUTPUT]: Seeds the secrets of a linked computer whose remote control is on: linked, unrevoked, and holding a runtime config.
 * [POS]: Shared test helper for Connect exchange and EnvironmentAuth tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";

import type * as ServerSecretStore from "./ServerSecretStore.ts";

export const linkComputerWithRemoteControlOn = Effect.fnUntraced(function* (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
) {
  const encode = (value: string) => new TextEncoder().encode(value);
  yield* secrets.set("cloud-linked-user-id", encode("user_linked_1"));
  yield* secrets.set("cloud-relay-environment-credential", encode("env-cred-1"));
  yield* secrets.set("cloud-endpoint-runtime-config", encode("{}"));
});
