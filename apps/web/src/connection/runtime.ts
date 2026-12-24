import * as ClientState from "@t3tools/client-runtime/state/client-state";
import { Connection, type ConnectionTarget } from "@t3tools/client-runtime/connection";
import { ClientCapabilities } from "@t3tools/client-runtime/platform";
import type { ServerConfigSubscriptionOptions } from "@t3tools/client-runtime/state/server";
import { ShellSnapshotLoader } from "@t3tools/client-runtime/state/shell";
import {
  BoundedThreadSnapshotLoader,
  ThreadHistoryController,
} from "@t3tools/client-runtime/state/threads";
import { PullRequestDiffLoader } from "@t3tools/client-runtime/state/pull-requests";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Atom from "effect/reactivity/Atom";

import { isAppWindowPath } from "../bottega/apps/routes/appWindowPath";
import { isGuestPage } from "../guestPage";
import { isLocalEnvironmentDisabled } from "../localEnvironment";

import * as Runtime from "../lib/runtime";
import * as BackgroundActivityReporter from "../lib/backgroundActivityReporter";
import * as ConnectionPlatform from "./platform";

/** Only the local machine's environment feeds theme palettes; skip remote theme streams unless local is off and host lookup runs asynchronously. */
export function shouldSubscribeEnvironmentThemes(target: ConnectionTarget): boolean {
  return target._tag === "PrimaryConnectionTarget" || isLocalEnvironmentDisabled();
}

export const WEB_SERVER_CONFIG_SUBSCRIPTION_OPTIONS = {
  keybindingsOverridesOnly: true,
  sparseSettings: true,
  environmentThemes: shouldSubscribeEnvironmentThemes,
  usageLimitSources: true,
  hostPressure: true,
  usageLimitsCommand: true,
  providerCatalogsOnDemand: true,
  providerCatalogDigests: true,
  providerStatusDeltas: true,
  modelCapabilityProfiles: true,
} satisfies ServerConfigSubscriptionOptions;

const layerProvidedConnectionPlatform = ConnectionPlatform.layer.pipe(Layer.provide(Runtime.layer));

const layerSnapshotLoader = Layer.mergeAll(
  BoundedThreadSnapshotLoader.layer,
  ShellSnapshotLoader.layer,
  ThreadHistoryController.layer,
  PullRequestDiffLoader.layer,
  Layer.succeed(ClientCapabilities.TimelineHistoryGaps, true),
);

const layerClientState = ClientState.layer();

type ConnectionLayerSource =
  | typeof layerClientState
  | typeof Connection.layer
  | typeof layerSnapshotLoader
  | typeof Runtime.layer
  | typeof ConnectionPlatform.layer
  | typeof BackgroundActivityReporter.layerObserver
  | typeof BackgroundActivityReporter.layer;

function buildLayerConnection(options: { readonly adoptAccountHosts: boolean }) {
  const layerProvidedClientConnection = layerClientState.pipe(
    Layer.provideMerge(layerSnapshotLoader),
    Layer.provideMerge(
      Connection.layerWithOptions({
        ...WEB_SERVER_CONFIG_SUBSCRIPTION_OPTIONS,
        // bottega: Keep a 10s two-ping probe window (and retry unanswered pings inside short throttled windows) on Desktop/Web, and renew Connect tokens directly in 1 RTT.
        pingInterval: "5 seconds",
        retryUnansweredPing: true,
        connectDirectRenewal: true,
        // bottega: Standalone App windows scope their catalog to one environment and must not adopt other account hosts.
        adoptAccountHosts: options.adoptAccountHosts,
      }),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        Runtime.layer,
        layerProvidedConnectionPlatform,
        BackgroundActivityReporter.layerObserver,
      ),
    ),
  );

  return BackgroundActivityReporter.layer.pipe(Layer.provideMerge(layerProvidedClientConnection));
}

/**
 * A guest has no session here. Building the connection would open the page origin's environment
 * with whatever cookie this browser holds, plus every environment saved in it, so on the guest
 * page the runtime fails to build and every atom on it keeps its empty value.
 */
const layerForPage = Layer.unwrap(
  Effect.suspend((): Effect.Effect<ReturnType<typeof buildLayerConnection>> =>
    isGuestPage()
      ? Effect.die(new Error("The guest page has no environment connection."))
      : Effect.succeed(
          buildLayerConnection({
            adoptAccountHosts:
              typeof window === "undefined" || !isAppWindowPath(window.location.pathname),
          }),
        ),
  ),
);

export const connectionAtomRuntime: Atom.AtomRuntime<
  Layer.Success<ConnectionLayerSource>,
  Layer.Error<ConnectionLayerSource>
> = Atom.runtime(layerForPage);
