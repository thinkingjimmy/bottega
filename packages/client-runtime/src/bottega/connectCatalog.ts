/**
 * [INPUT]: The platform's connection catalog and the DPoP credential read before the exchange.
 * [OUTPUT]: Connect token storage shared by browser, desktop and mobile.
 * [POS]: Applies token changes within the catalog's existing update lock.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as TokenStore from "../authorization/tokenStore.ts";
import type { ConnectionAttemptError } from "../connection/model.ts";
import {
  type ConnectionCatalogDocument,
  putRemoteDpopTokenInCatalog,
  removeCatalogValue,
} from "../platform/storageDocument.ts";

import { connectAuthorizationUnavailable } from "./connectFastPath.ts";

function findToken(document: ConnectionCatalogDocument, environmentId: EnvironmentId) {
  return document.remoteDpopTokens.find((token) => token.environmentId === environmentId);
}

export function makeConnectTokenStore(catalog: {
  readonly read: Effect.Effect<ConnectionCatalogDocument, ConnectionAttemptError>;
  readonly update: (
    transform: (doc: ConnectionCatalogDocument) => ConnectionCatalogDocument,
  ) => Effect.Effect<void, ConnectionAttemptError>;
}) {
  const update = Effect.fnUntraced(function* (
    environmentId: EnvironmentId,
    expected: TokenStore.RemoteDpopAccessToken | undefined,
    token?: TokenStore.RemoteDpopAccessToken,
  ) {
    let stale = false;
    yield* catalog.update((document) => {
      // Another window can change the catalog while this one is waiting for the host.
      if (!TokenStore.sameTokenRevision(findToken(document, environmentId), expected)) {
        stale = true;
        return document;
      }
      return token
        ? putRemoteDpopTokenInCatalog(document, token)
        : {
            ...document,
            remoteDpopTokens: removeCatalogValue(
              document.remoteDpopTokens,
              (value) => value.environmentId,
              environmentId,
            ),
          };
    });
    if (stale) return yield* connectAuthorizationUnavailable();
  });
  return TokenStore.make({
    get: (environmentId) =>
      catalog.read.pipe(
        Effect.map((document) => Option.fromUndefinedOr(findToken(document, environmentId))),
      ),
    put: (token, expected) => update(token.environmentId, expected, token),
    remove: (environmentId, expected) => update(environmentId, expected),
  });
}
