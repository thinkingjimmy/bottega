/**
 * [INPUT]: The relay URL, the account sign-in the command line stores, this computer's identity, and an HTTP client.
 * [OUTPUT]: What a request with the account sign-in needs (readAccountRequest), the account's computers as the relay lists them, which of them have remote control on, whether this computer's link is off, and the turn-off request for one computer.
 * [POS]: The relay requests about remote control that a host and its command line make with the account sign-in; the host's own credential cannot read the account's other computers.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type RelayClientEnvironmentRecord,
  RelayListEnvironmentsResponse,
  RelayOkResponse,
} from "@t3tools/contracts/relay";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as CliTokenManager from "../cloud/CliTokenManager.ts";
import { relayUrlConfig } from "../cloud/publicConfig.ts";
import { filterRelayResponse, relayRequestError } from "../cloud/relayResponse.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";

interface AccountRequest {
  readonly relayUrl: string;
  /** The access token of the account sign-in. */
  readonly accessToken: string;
}

/** The account sign-in and what the relay needs to find this computer. `null` when not signed in. */
export const readAccountRequest = Effect.gen(function* () {
  const tokens = yield* CliTokenManager.CloudCliTokenManager;
  const token = yield* tokens.getExisting.pipe(
    Effect.catchTags({ CloudCliCredentialRefreshError: () => Effect.succeedNone }),
  );
  if (Option.isNone(token)) return null;
  const environment = yield* ServerEnvironment.ServerEnvironmentIdentity;
  return {
    relayUrl: yield* relayUrlConfig,
    accessToken: token.value.accessToken,
    environmentId: yield* environment.getEnvironmentId,
  };
});

const RELAY_REQUEST_TIMEOUT = "10 seconds";

/** A link without a managed tunnel is a computer whose remote control is off. */
export const hasRemoteControlOn = (computer: RelayClientEnvironmentRecord) =>
  computer.endpoint.providerKind === "cloudflare_tunnel";

export const listAccountComputers = Effect.fn("remoteControl.listAccountComputers")(function* (
  input: AccountRequest,
) {
  const httpClient = yield* HttpClient.HttpClient;
  return yield* HttpClientRequest.get(`${input.relayUrl}/v1/environments`).pipe(
    HttpClientRequest.bearerToken(input.accessToken),
    httpClient.execute,
    Effect.flatMap(filterRelayResponse),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayListEnvironmentsResponse)),
    Effect.map(({ environments }) => environments),
    Effect.timeout(RELAY_REQUEST_TIMEOUT),
    Effect.mapError(relayRequestError),
  );
});

/**
 * Whether the account holds this computer's link with remote control off. A computer the
 * account does not list is not off: its link is gone, which is another answer.
 */
export const isRemoteControlOffForAccount = Effect.fn("remoteControl.isOffForAccount")(function* (
  input: AccountRequest & { readonly environmentId: string },
) {
  const computers = yield* listAccountComputers(input);
  const computer = computers.find(({ environmentId }) => environmentId === input.environmentId);
  return computer !== undefined && !hasRemoteControlOn(computer);
});

/**
 * Turns one computer's remote control off for the account. The link and its credential stay.
 * `false` means nothing changed: the account does not hold the computer, or it is already off.
 */
export const turnOffAccountRemoteControl = Effect.fn("remoteControl.turnOffForAccount")(function* (
  input: AccountRequest & { readonly environmentId: string },
) {
  const httpClient = yield* HttpClient.HttpClient;
  return yield* HttpClientRequest.delete(
    `${input.relayUrl}/v1/client/environment-links/${encodeURIComponent(input.environmentId)}/remote-control`,
  ).pipe(
    HttpClientRequest.bearerToken(input.accessToken),
    httpClient.execute,
    Effect.flatMap(filterRelayResponse),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayOkResponse)),
    Effect.map(({ ok }) => ok),
    Effect.timeout(RELAY_REQUEST_TIMEOUT),
    Effect.mapError(relayRequestError),
  );
});
