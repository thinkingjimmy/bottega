import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import type * as HttpClient from "effect/http/HttpClient";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

// bottega: Delegate rejected-URL cache invalidation to a Bottega helper.
import {
  isPreviewTunnelAccessReusable,
  type PreviewTunnelAccessOptions,
} from "../bottega/previewTunnelAccess.ts";
import type { PreparedConnection } from "../connection/model.ts";
import { environmentEndpointUrl } from "../environment/endpoint.ts";
import { mintMediaTicket } from "./deviceHubAccess.ts";

const TICKET_REFRESH_MARGIN_MS = 30_000;

// bottega: Expose ticket expiry so native preview tunnels can cache access without a per-socket JS bridge hop.
export interface PreviewTunnelAccess {
  readonly url: string;
  readonly expiresAtMillis: number;
}

/**
 * Reads an environment's loopback tunnel access (`/api/preview/tunnel` with a media ticket and its
 * expiry) for a native webview proxy. Tickets are reused until shortly before they expire, and
 * reading the prepared connection re-mints for the route in use after a route switch.
 */
export function createPreviewTunnelAccessReader<R, E>(input: {
  readonly runtime: Atom.AtomRuntime<HttpClient.HttpClient | R, E>;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly preparedConnectionAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<Option.Option<PreparedConnection>>;
}) {
  const accessAtom = Atom.family((environmentId: EnvironmentId) =>
    input.runtime
      .atom((get) => {
        const prepared = Option.getOrNull(get(input.preparedConnectionAtom(environmentId)));
        // Mid-reconnect, wait for the connection rather than refuse the page; the read times out.
        if (prepared === null) return Effect.never;
        // The proxy cannot send cookies, so only ticketed connections tunnel.
        if (prepared.httpAuthorization === null) return Effect.succeed(null);
        return mintMediaTicket(prepared).pipe(
          Effect.map((ticket): PreviewTunnelAccess => {
            const url = new URL(
              environmentEndpointUrl(prepared.httpBaseUrl, "/api/preview/tunnel").replace(
                /^http/,
                "ws",
              ),
            );
            url.searchParams.set("wsTicket", Redacted.value(ticket.ticket));
            return {
              url: url.toString(),
              expiresAtMillis: DateTime.toEpochMillis(ticket.expiresAt),
            };
          }),
        );
      })
      // bottega: Keep the cached ticket alive across brief idle windows between artifact opens.
      .pipe(Atom.setIdleTTL(5 * 60_000), Atom.withLabel(`preview-tunnel-access:${environmentId}`)),
  );

  return (
    environmentId: EnvironmentId,
    // bottega: Allow callers to pass a rejected URL to force-refresh a stale cached ticket.
    options?: PreviewTunnelAccessOptions,
  ): Promise<PreviewTunnelAccess | null> =>
    Effect.runPromise(
      Effect.gen(function* () {
        const atom = accessAtom(environmentId);
        const current = input.registry.get(atom);
        const now = yield* Clock.currentTimeMillis;
        // bottega: Re-mint when a caller reports that the cached ticket URL was rejected.
        const reusable = isPreviewTunnelAccessReusable(
          current,
          now,
          TICKET_REFRESH_MARGIN_MS,
          options,
        );
        if (!reusable && !current.waiting) input.registry.refresh(atom);
        return yield* AtomRegistry.getResult(input.registry, atom, {
          suspendOnWaiting: true,
        });
      }).pipe(
        Effect.timeout("10 seconds"),
        Effect.orElseSucceed(() => null),
      ),
    );
}

/**
 * Reads an environment's loopback tunnel URL (`/api/preview/tunnel` with a media ticket) for a
 * native webview proxy. Tickets are reused until shortly before they expire, and reading the
 * prepared connection re-mints for the route in use after a route switch.
 */
export function createPreviewTunnelUrlReader<R, E>(input: {
  readonly runtime: Atom.AtomRuntime<HttpClient.HttpClient | R, E>;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly preparedConnectionAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<Option.Option<PreparedConnection>>;
}) {
  const readAccess = createPreviewTunnelAccessReader(input);
  return (
    environmentId: EnvironmentId,
    // bottega: Forward rejected-URL invalidation options to the access reader.
    options?: PreviewTunnelAccessOptions,
  ): Promise<string | null> =>
    readAccess(environmentId, options).then((access) => access?.url ?? null);
}
