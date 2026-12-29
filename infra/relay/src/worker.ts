import * as Alchemy from "alchemy";
import * as Axiom from "@alchemy.run/axiom";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Drizzle from "@alchemy.run/drizzle/Postgres";
import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as HttpMiddleware from "effect/http/HttpMiddleware";

import * as AccountEmails from "./accounts/AccountEmails.ts";
import * as AgentActivityPublisher from "./agentActivity/AgentActivityPublisher.ts";
import * as ApnsDeliveries from "./agentActivity/ApnsDeliveries.ts";
import * as ApnsDeliveryQueue from "./agentActivity/ApnsDeliveryQueue.ts";
import * as FcmDeliveryQueueConsumer from "./agentActivity/FcmDeliveryQueueConsumer.ts";
import * as FcmDeliveryQueueSender from "./agentActivity/FcmDeliveryQueueSender.ts";
import { CloudMintKeyPair } from "./auth/CloudMintKeyPair.ts";
import * as ClerkHttpClient from "./auth/ClerkHttpClient.ts";
import * as IdentityProvider from "./auth/IdentityProvider.ts";
import * as CloudflareApiPause from "./environments/CloudflareApiPause.ts";
import * as RelayConfiguration from "./Config.ts";
import * as DatabaseHealth from "./databaseHealth.ts";
import * as RelayDb from "./db.ts";
import {
  MANAGED_ENDPOINT_ZONE_OWNER_STAGE,
  RELAY_WORKER_OBSERVABILITY,
} from "./deploymentConfig.ts";
import * as EnvironmentConnector from "./environments/EnvironmentConnector.ts";
import * as HostRequests from "./environments/HostRequests.ts";
import * as ManagedEndpointProvider from "./environments/ManagedEndpointProvider.ts";
import * as ManagedEndpointReleaseQueue from "./environments/ManagedEndpointReleaseQueue.ts";
import * as ManagedTunnelBinding from "./environments/ManagedTunnelBinding.ts";
// bottega: the account email switch keeps the deletion notice hidden.
import * as AccountEmailSwitch from "./bottega/accountEmailSwitch.ts";
// bottega: the switch of billing, and the rate limit of the public list prices.
import { billingConfiguration } from "./bottega/billing/config.ts";
import * as PlanApi from "./bottega/billing/planApi.ts";
import * as HookForwarder from "./hooks/HookForwarder.ts";
import * as HookInbox from "./hooks/HookInbox.ts";
import * as HookInboxObject from "./hooks/HookInboxObject.ts";
import * as Observability from "./observability.ts";
import { configuredRelayObservability } from "./observability.ts";
// bottega: every entry point below runs under withPrivateSpans, so no span names a user
import { withPrivateSpans } from "./privacy/spanPrivacy.ts";
import {
  RelayApnsDeliveryDeadLetterQueue,
  RelayApnsDeliveryQueue,
  RelayFcmDeliveryDeadLetterQueue,
  RelayFcmDeliveryQueue,
  RelayTunnelReleaseDeadLetterQueue,
  RelayTunnelReleaseQueue,
} from "./queues.ts";
// bottega: remote-control cleanups ride the tunnel release queue.
import * as RemoteControlCleanupQueue from "./bottega/remoteControlCleanupQueue.ts";
import * as RelayRuntime from "./runtime.ts";
import * as SharedCache from "./SharedCache.ts";
import { ManagedEndpointZone, RelayApiZone, RelayDeploymentConfig } from "./zone.ts";

const ApnsDeliveryJobSigningSecret = Alchemy.makeRandom("ApnsDeliveryJobSigningSecret", {
  bytes: 32,
});
// Replacing it only turns every cached connector token into a cache miss.
const ManagedEndpointConnectorTokenKey = Alchemy.makeRandom("ManagedEndpointConnectorTokenKey", {
  bytes: 32,
});

export class Api extends Cloudflare.Worker<Api, {}>()("Api") {}

export const layer = Api.make(
  RelayDeploymentConfig.pipe(
    Effect.map(({ relayPublicDomain }) => ({
      main: import.meta.filename,
      compatibility: {
        date: "2026-05-22",
        flags: ["nodejs_compat"],
      },
      // Requests run several Postgres queries in sequence. At the user's edge
      // each one paid the round trip to the database (~300 ms from JNB); next
      // to PlanetScale `us-west` the request pays that distance once.
      placement: { region: "aws:us-west-2" },
      domain: relayPublicDomain,
      observability: RELAY_WORKER_OBSERVABILITY,
    })),
    Effect.orDie,
  ),
  Effect.gen(function* () {
    const { relayPublicOrigin, stage, relayApiZoneName } = yield* RelayDeploymentConfig;
    const apnsDeliveryQueue = yield* RelayApnsDeliveryQueue;
    const apnsDeliveryDeadLetterQueue = yield* RelayApnsDeliveryDeadLetterQueue;
    const fcmDeliveryQueue = yield* RelayFcmDeliveryQueue;
    const fcmDeliveryDeadLetterQueue = yield* RelayFcmDeliveryDeadLetterQueue;
    const tunnelReleaseQueue = yield* RelayTunnelReleaseQueue;
    const tunnelReleaseDeadLetterQueue = yield* RelayTunnelReleaseDeadLetterQueue;
    const cloudMintKeyPair = yield* CloudMintKeyPair;
    const relayApiZone = yield* RelayApiZone;
    const managedEndpointZone = yield* ManagedEndpointZone;
    const randomApnsDeliveryJobSigningSecret = yield* ApnsDeliveryJobSigningSecret;
    const randomConnectorTokenKey = yield* ManagedEndpointConnectorTokenKey;
    const versionMetadata = yield* Cloudflare.Workers.VersionMetadata();

    const apnsEnabled = yield* Config.Boolean("APNS_ENABLED").pipe(Config.withDefault(true));
    const apnsCredentials = apnsEnabled
      ? {
          environment: yield* Config.schema(RelayConfiguration.ApnsEnvironment, "APNS_ENVIRONMENT"),
          teamId: yield* Config.String("APNS_TEAM_ID"),
          keyId: yield* Config.String("APNS_KEY_ID"),
          bundleId: yield* Config.String("APNS_BUNDLE_ID"),
          privateKey: yield* Config.Redacted("APNS_PRIVATE_KEY"),
        }
      : null;
    const fcmServiceAccount = Option.getOrUndefined(
      Option.filter(
        yield* Config.option(Config.Redacted("FCM_SERVICE_ACCOUNT")),
        (value) => Redacted.value(value).trim().length > 0,
      ),
    );
    const apnsDeliveryJobSigningSecret = yield* randomApnsDeliveryJobSigningSecret;
    const connectorTokenKey = yield* randomConnectorTokenKey;
    const apnsDeliveryQueueSender = yield* Cloudflare.Queues.WriteQueue(apnsDeliveryQueue);
    const fcmDeliveryQueueSender = yield* Cloudflare.Queues.WriteQueue(fcmDeliveryQueue);
    const tunnelReleaseQueueSender = yield* Cloudflare.Queues.WriteQueue(tunnelReleaseQueue);

    const clerkSecretKey = yield* Config.Redacted("CLERK_SECRET_KEY");
    const clerkPublishableKey = yield* Config.String("CLERK_PUBLISHABLE_KEY");
    const clerkJwtAudience = yield* Config.String("CLERK_JWT_AUDIENCE");
    const clerkWebhookSigningSecret = Option.getOrUndefined(
      Option.filter(
        yield* Config.option(Config.Redacted("CLERK_WEBHOOK_SIGNING_SECRET")),
        (value) => Redacted.value(value).trim().length > 0,
      ),
    );
    const t3ChatLinkSecret = Option.getOrUndefined(
      Option.filter(
        yield* Config.option(Config.Redacted("T3CHAT_LINK_SECRET")),
        (value) => Redacted.value(value).trim().length > 0,
      ),
    );
    const t3ChatBaseUrl = yield* Config.String("T3CHAT_URL").pipe(
      Config.withDefault("https://t3.chat"),
    );
    // bottega: off unless RELAY_BILLING_MODE is enabled and the service is fully configured.
    const billing = yield* billingConfiguration;

    const cloudMintPrivateKey = yield* cloudMintKeyPair.privateKey;
    const cloudMintPublicKey = yield* cloudMintKeyPair.publicKey;
    const relayHyperdrive = yield* RelayDb.RelayHyperdrive;
    const hyperdrive = yield* Cloudflare.Hyperdrive.Connect(relayHyperdrive);
    // Named statements collide behind Hyperdrive transaction pooling (Effect-TS/effect#8320); use unnamed statements.
    const db = yield* Drizzle.Postgres(hyperdrive.connectionString, {
      client: { prepare: false },
    });

    const managedEndpointTunnelBinding = yield* ManagedTunnelBinding.ManagedTunnel();
    // bottega: Relay observability is optional when RELAY_OBSERVABILITY_ENABLED is false.
    const observability = yield* configuredRelayObservability;
    const analyticsAccountId = observability
      ? yield* observability.analyticsToken.accountId
      : undefined;
    const analyticsTokenValue = observability
      ? yield* observability.analyticsToken.value
      : undefined;
    const hyperdriveId = yield* relayHyperdrive.hyperdriveId;
    const { database: planetscaleDatabase, branch: planetscaleBranch } =
      yield* RelayDb.PlanetscaleDatabase;
    const planetscaleOrganization = yield* planetscaleDatabase.organization;
    const planetscaleDatabaseName = yield* planetscaleDatabase.name;
    const planetscaleBranchName = planetscaleBranch
      ? yield* planetscaleBranch.name
      : yield* planetscaleDatabase.defaultBranch;
    // A read-only service token; stages without one skip the CPU reading.
    const planetscaleMetricsTokenId = yield* Config.option(
      Config.String("PLANETSCALE_METRICS_TOKEN_ID"),
    );
    const planetscaleMetricsToken = yield* Config.option(
      Config.Redacted("PLANETSCALE_METRICS_TOKEN"),
    );
    // Keep Worker custom-domain reconciliation ordered after API zone provisioning.
    yield* yield* relayApiZone.zoneId;
    const managedEndpointDnsBinding = yield* Cloudflare.DNS.ReadWriteDns(managedEndpointZone);
    const managedEndpointZoneName = yield* managedEndpointZone.name;
    const managedEndpointCleanupMode = yield* RelayConfiguration.managedEndpointCleanupModeConfig;
    const legacyManagedEndpointCleanupMode =
      yield* RelayConfiguration.legacyManagedEndpointCleanupModeConfig;
    const legacyTunnelGraceMinutes = Option.getOrUndefined(
      yield* RelayConfiguration.legacyTunnelGraceMinutesConfig,
    );
    // Endpoint keys and their hashes differ by stage, including in shared accounts.
    const hookRateLimit = yield* Cloudflare.RateLimit("HOOK_RATE_LIMIT", {
      namespaceId: 1001,
      simple: {
        limit: HookForwarder.RELAY_HOOK_RATE_LIMIT.limit,
        period: HookForwarder.RELAY_HOOK_RATE_LIMIT.periodSeconds,
      },
    });
    const hookEndpointRateLimit = yield* Cloudflare.RateLimit("HOOK_ENDPOINT_RATE_LIMIT", {
      namespaceId: 1002,
      simple: {
        limit: HookForwarder.RELAY_HOOK_ENDPOINT_RATE_LIMIT.limit,
        period: HookForwarder.RELAY_HOOK_ENDPOINT_RATE_LIMIT.periodSeconds,
      },
    });
    const hookInboxes = yield* HookInboxObject.HookInboxObject;
    const hostRequestCreateRateLimit = yield* Cloudflare.RateLimit(
      "HOST_REQUEST_CREATE_RATE_LIMIT",
      {
        namespaceId: 1004,
        simple: {
          limit: HostRequests.HOST_REQUEST_CREATE_RATE_LIMIT.limit,
          period: HostRequests.HOST_REQUEST_CREATE_RATE_LIMIT.periodSeconds,
        },
      },
    );
    const agentActivityPublishRateLimit = yield* Cloudflare.RateLimit(
      "AGENT_ACTIVITY_PUBLISH_RATE_LIMIT",
      {
        namespaceId: 1005,
        simple: {
          limit: AgentActivityPublisher.AGENT_ACTIVITY_PUBLISH_RATE_LIMIT.limit,
          period: AgentActivityPublisher.AGENT_ACTIVITY_PUBLISH_RATE_LIMIT.periodSeconds,
        },
      },
    );
    // bottega: the list prices need no account, so the limit is by address.
    const offersRateLimit = yield* Cloudflare.RateLimit("BILLING_OFFERS_RATE_LIMIT", {
      namespaceId: 1006,
      simple: {
        limit: PlanApi.OFFERS_RATE_LIMIT.limit,
        period: PlanApi.OFFERS_RATE_LIMIT.periodSeconds,
      },
    });
    // bottega: 1006 is already allocated to BILLING_OFFERS_RATE_LIMIT.
    const connectProofRateLimit = yield* Cloudflare.RateLimit("CONNECT_PROOF_RATE_LIMIT", {
      namespaceId: 1007,
      simple: {
        limit: EnvironmentConnector.CONNECT_PROOF_RATE_LIMIT.limit,
        period: EnvironmentConnector.CONNECT_PROOF_RATE_LIMIT.periodSeconds,
      },
    });
    const alchemyRuntimeContext: Alchemy.BaseRuntimeContext = yield* Cloudflare.Worker;

    // Every stage sends from the production subdomain; only production owns it.
    const accountEmailSender = AccountEmails.accountEmailSender(relayApiZoneName);
    // bottega: the deletion notice still uses upstream contact details, so it stays hidden until Bottega has its own.
    const accountEmails = yield* AccountEmailSwitch.whenShown(
      Effect.gen(function* () {
        if (stage === MANAGED_ENDPOINT_ZONE_OWNER_STAGE) {
          yield* Cloudflare.Email.SendingSubdomain("AccountEmailDomain", {
            zoneId: relayApiZone.zoneId,
            name: accountEmailSender.domain,
            previewEnabled: false,
          });
        }
        const accountEmail = yield* Cloudflare.Email.Send(
          yield* Cloudflare.Email.SendEmail("ACCOUNT_EMAIL", {
            allowedSenderAddresses: [accountEmailSender.address],
          }),
        );
        return AccountEmails.layer({
          from: accountEmailSender.address,
          send: (message) =>
            accountEmail
              .send(message)
              .pipe(Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext)),
        });
      }),
    );

    const loadSettings = Effect.gen(function* () {
      return RelayConfiguration.RelayConfiguration.of({
        relayIssuer: relayPublicOrigin,
        ...(fcmServiceAccount ? { fcmServiceAccount } : {}),
        apns: apnsCredentials,
        apnsDeliveryJobSigningSecret: yield* apnsDeliveryJobSigningSecret,
        clerkSecretKey,
        clerkPublishableKey,
        clerkJwtAudience,
        ...(clerkWebhookSigningSecret ? { clerkWebhookSigningSecret } : {}),
        cloudMintPrivateKey: yield* cloudMintPrivateKey,
        cloudMintPublicKey: yield* cloudMintPublicKey,
        managedEndpointBaseDomain: yield* managedEndpointZoneName,
        managedEndpointNamespace: stage,
        managedEndpointCleanupMode,
        legacyManagedEndpointCleanupMode,
        ...(legacyTunnelGraceMinutes === undefined ? {} : { legacyTunnelGraceMinutes }),
        managedEndpointConnectorTokenKey: yield* connectorTokenKey,
        ...(t3ChatLinkSecret
          ? { t3Chat: { baseUrl: t3ChatBaseUrl, linkSecret: t3ChatLinkSecret } }
          : {}),
        // bottega: see above.
        billing,
      });
    });

    const inboxCall =
      <A>(operation: HookInbox.HookInboxError["operation"], endpointKey: string) =>
      (effect: Effect.Effect<A, never, Alchemy.RuntimeContext>) =>
        effect.pipe(
          Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext),
          Effect.catchCause((cause) =>
            Effect.fail(
              new HookInbox.HookInboxError({
                operation,
                endpointKey,
                cause: Cause.squash(cause),
              }),
            ),
          ),
        );
    const layerHookInbox = Layer.succeed(HookInbox.HookInbox, {
      hold: Effect.fn("HookInbox.hold")(function ({ endpointKey, baseUrl, hook }) {
        return hookInboxes
          .getByName(endpointKey)
          .hold(hook, baseUrl)
          .pipe(inboxCall("hold", endpointKey));
      }),
      wake: Effect.fn("HookInbox.wake")(function ({ endpointKey, baseUrl }) {
        return hookInboxes
          .getByName(endpointKey)
          .wake(baseUrl)
          .pipe(inboxCall("wake", endpointKey));
      }),
      clear: Effect.fn("HookInbox.clear")(function ({ endpointKey }) {
        return hookInboxes.getByName(endpointKey).clear().pipe(inboxCall("clear", endpointKey));
      }),
    });

    const layerConfig = Layer.effect(RelayConfiguration.RelayConfiguration, loadSettings);
    const layerDb = Layer.succeed(RelayDb.RelayDb, db);
    const layerCloudflareClients = ManagedEndpointProvider.layerCloudflareClients(
      managedEndpointTunnelBinding,
      managedEndpointDnsBinding,
      alchemyRuntimeContext,
    );
    const layerApnsQueueSender = Layer.succeed(
      ApnsDeliveryQueue.ApnsDeliveryQueueSender,
      ApnsDeliveryQueue.ApnsDeliveryQueueSender.of({
        send: Effect.fn("ApnsDeliveryQueueSender.send")(
          function* (body) {
            return yield* apnsDeliveryQueueSender.send(body);
          },
          Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext),
        ),
      }),
    );
    const layerFcmQueueSender = Layer.succeed(
      FcmDeliveryQueueSender.FcmDeliveryQueueSender,
      FcmDeliveryQueueSender.FcmDeliveryQueueSender.of({
        send: Effect.fn("FcmDeliveryQueueSender.send")(
          function* (body) {
            return yield* fcmDeliveryQueueSender.send(body);
          },
          Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext),
        ),
      }),
    );
    const layerTunnelReleaseQueueSender = Layer.succeed(
      ManagedEndpointReleaseQueue.ManagedEndpointReleaseQueueSender,
      ManagedEndpointReleaseQueue.ManagedEndpointReleaseQueueSender.of({
        sendBatch: Effect.fn("ManagedEndpointReleaseQueueSender.sendBatch")(
          function* (jobs) {
            // Cloudflare accepts at most 100 messages per sendBatch call.
            yield* Effect.forEach(
              Arr.chunksOf(jobs, 100),
              (chunk) => tunnelReleaseQueueSender.sendBatch(chunk.map((body) => ({ body }))),
              { discard: true },
            );
          },
          Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext),
        ),
      }),
    );
    // bottega: the cleanup queue is the release queue; only the message shape differs.
    const layerRemoteControlCleanupQueueSender = Layer.succeed(
      RemoteControlCleanupQueue.RemoteControlCleanupQueueSender,
      RemoteControlCleanupQueue.RemoteControlCleanupQueueSender.of({
        send: Effect.fn("RemoteControlCleanupQueueSender.send")(
          function* (job, options) {
            // bottega: the native queue binding takes delaySeconds and the alchemy client
            // passes its options straight through; only the declared SendOptions type lacks it.
            return yield* tunnelReleaseQueueSender.send(
              job,
              options as Parameters<typeof tunnelReleaseQueueSender.send>[1],
            );
          },
          Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext),
        ),
      }),
    );
    const layerRuntime = RelayRuntime.layerRelayRuntime.pipe(
      Layer.provideMerge(
        layerCloudflareClients.pipe(
          Layer.provide(CloudflareApiPause.layer),
          Layer.provide(RelayRuntime.layerWebcrypto),
        ),
      ),
      Layer.provideMerge(
        Layer.mergeAll(
          layerHookInbox,
          // bottega: the switch above decides whether a notice is sent.
          accountEmails,
          layerApnsQueueSender,
          layerFcmQueueSender,
          layerTunnelReleaseQueueSender,
          // bottega: remote-control cleanups ride the release queue.
          layerRemoteControlCleanupQueueSender,
          SharedCache.layerCloudflare(relayPublicOrigin),
        ),
      ),
      Layer.provideMerge(
        IdentityProvider.layerClerk.pipe(
          Layer.provide(ClerkHttpClient.layer),
          Layer.provide(RelayRuntime.layerWebcrypto),
        ),
      ),
      Layer.provideMerge(layerDb),
      Layer.provideMerge(layerConfig),
    );

    // Fails open: a limiter outage must not drop webhooks.
    const allowWith =
      (
        limiter: typeof hookRateLimit,
        failedOpenAttribute = "relay.hook.rate_limiter_failed_open",
      ) =>
      (key: string): Effect.Effect<boolean> =>
        limiter.limit({ key }).pipe(
          Effect.map((result) => result.success),
          Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext),
          Effect.catch((error) =>
            Effect.logWarning("Rate limiter unavailable", { error: error.message }).pipe(
              Effect.andThen(Effect.annotateCurrentSpan({ [failedOpenAttribute]: true })),
              Effect.as(true),
            ),
          ),
        );
    const layerHookRateLimiter = Layer.succeed(HookForwarder.HookRateLimiter, {
      allowHook: allowWith(hookRateLimit),
      allowEndpoint: allowWith(hookEndpointRateLimit),
    });
    const layerHostRequestRateLimiter = Layer.succeed(HostRequests.HostRequestRateLimiter, {
      allowCreate: allowWith(
        hostRequestCreateRateLimit,
        "relay.host_requests.rate_limiter_failed_open",
      ),
    });
    const layerConnectProofRateLimiter = Layer.succeed(
      EnvironmentConnector.ConnectProofRateLimiter,
      { allow: allowWith(connectProofRateLimit, "relay.connect.rate_limiter_failed_open") },
    );
    const layerAgentActivityPublishRateLimiter = Layer.succeed(
      AgentActivityPublisher.AgentActivityPublishRateLimiter,
      {
        allow: allowWith(
          agentActivityPublishRateLimit,
          "relay.agent_activity.rate_limiter_failed_open",
        ),
      },
    );

    // bottega: fails open like the others; the answer is kept for five minutes anyway.
    const layerOffersRateLimiter = Layer.succeed(PlanApi.OffersRateLimiter, {
      allow: allowWith(offersRateLimit, "relay.billing.rate_limiter_failed_open"),
    });

    const layerApp = RelayRuntime.layerRelayHttpApp.pipe(
      Layer.provide(
        Layer.mergeAll(
          layerHostRequestRateLimiter,
          layerAgentActivityPublishRateLimiter,
          layerConnectProofRateLimiter,
          layerHookRateLimiter,
          // bottega: see above.
          layerOffersRateLimiter,
        ),
      ),
      Layer.provide(layerRuntime),
    );

    yield* Cloudflare.Queues.consumeQueueMessages<unknown>(
      apnsDeliveryQueue,
      {
        batchSize: 10,
        maxRetries: 5,
        maxWaitTime: "5 seconds",
        retryDelay: "30 seconds",
        deadLetterQueue: apnsDeliveryDeadLetterQueue.queueName as unknown as string,
      },
      (stream) =>
        Effect.flatMap(ApnsDeliveries.ApnsDeliveries, (deliveries) =>
          deliveries.processBatch(stream),
        ).pipe(Effect.provide(layerRuntime), withPrivateSpans),
    );

    yield* Cloudflare.Queues.consumeQueueMessages<unknown>(
      fcmDeliveryQueue,
      {
        // Larger batches put a device's bursts of jobs together so stale ones can be skipped.
        batchSize: 100,
        maxRetries: 5,
        maxWaitTime: "1 second",
        retryDelay: "30 seconds",
        deadLetterQueue: fcmDeliveryDeadLetterQueue.queueName as unknown as string,
      },
      (stream) =>
        FcmDeliveryQueueConsumer.processBatch(stream).pipe(
          Effect.provide(layerRuntime),
          withPrivateSpans,
        ),
    );

    yield* Cloudflare.Queues.consumeQueueMessages<unknown>(
      tunnelReleaseQueue,
      {
        batchSize: 20,
        // Each consumer deletes ~3 tunnels a second; three keep Cloudflare calls well under the
        // account limit while one sweep's 500 jobs drain in about a minute.
        maxConcurrency: 3,
        maxRetries: ManagedEndpointReleaseQueue.RELEASE_MAX_RETRIES,
        maxWaitTime: "5 seconds",
        retryDelay: "60 seconds",
        deadLetterQueue: tunnelReleaseDeadLetterQueue.queueName as unknown as string,
      },
      (stream) =>
        ManagedEndpointReleaseQueue.processBatch(stream).pipe(
          Effect.provide(layerRuntime),
          withPrivateSpans,
        ),
    );

    // Tunnel cleanup lists a little every minute: deletions follow the 5 minute grace closely and
    // each sweep stays short.
    yield* Cloudflare.Workers.cron("* * * * *", () =>
      RelayRuntime.runRelayCronTunnelReaper.pipe(
        Effect.withSpan("relay.cron.tunnel_reaper"),
        Observability.withSchemaErrorSpanAttributes,
        Effect.provide(layerRuntime),
      ),
    );

    yield* Cloudflare.Workers.cron("*/5 * * * *", () =>
      Effect.all(
        [
          RelayRuntime.runRelayCronPrune,
          RelayRuntime.runRelayCronAccountDeletions,
          Effect.gen(function* () {
            const planetscale =
              Option.isSome(planetscaleMetricsTokenId) && Option.isSome(planetscaleMetricsToken)
                ? {
                    organization: yield* planetscaleOrganization,
                    database: yield* planetscaleDatabaseName,
                    branch: yield* planetscaleBranchName,
                    tokenId: planetscaleMetricsTokenId.value,
                    token: planetscaleMetricsToken.value,
                  }
                : undefined;
            yield* DatabaseHealth.sample({
              planetscale,
              hyperdrive:
                analyticsAccountId && analyticsTokenValue
                  ? Effect.all({
                      accountId: analyticsAccountId,
                      apiToken: analyticsTokenValue,
                      configId: hyperdriveId,
                    })
                  : undefined,
            });
          }).pipe(Effect.provideService(Alchemy.RuntimeContext, alchemyRuntimeContext)),
          RelayRuntime.runRelayCronIdleLiveActivities,
        ],
        { concurrency: 5, discard: true },
      ).pipe(
        Effect.withSpan("relay.cron.prune_expired_state"),
        Observability.withSchemaErrorSpanAttributes,
        Effect.provide(layerRuntime),
        withPrivateSpans,
      ),
    );

    // Tags every request span with the deployed version, so errors split cleanly across deploys.
    // bottega: every HTTP request entry point runs under withPrivateSpans.
    const fetch = RelayRuntime.makeRelayHttpEffect(layerApp).pipe(
      Effect.map((handle) =>
        Effect.flatMap(versionMetadata, ({ id, tag }) =>
          handle.pipe(
            Effect.annotateSpans({
              "cloudflare.script_version.id": id,
              "cloudflare.script_version.tag": tag,
            }),
            withPrivateSpans,
          ),
        ),
      ),
    );

    return { fetch };
  }).pipe(
    Effect.provide(
      Layer.empty.pipe(
        Layer.provideMerge(Cloudflare.Hyperdrive.ConnectBinding),
        Layer.provideMerge(Cloudflare.Workers.CronEventSourceLive),
        Layer.provideMerge(Cloudflare.Queues.WriteQueueBinding),
        Layer.provideMerge(Cloudflare.Queues.EventSourceLive),
        Layer.provideMerge(ManagedTunnelBinding.ManagedTunnelBinding),
        Layer.provideMerge(Cloudflare.DNS.ReadWriteDnsHttp),
        Layer.provideMerge(Cloudflare.Workers.RateLimitBinding),
        Layer.provideMerge(Cloudflare.Workers.VersionMetadataBinding),
        Layer.provideMerge(Cloudflare.Email.SendBinding),
        Layer.provideMerge(HookInboxObject.layer),
        // Disable the duplicate runtime span; ours applies route/header/token redaction and rejects sender traceparent.
        Layer.provideMerge(
          Alchemy.Telemetry.layer(Layer.succeed(HttpMiddleware.TracerDisabledWhen)(() => true)),
        ),
        Layer.provideMerge(
          Layer.unwrap(
            Effect.map(configuredRelayObservability, (observability) =>
              observability
                ? Axiom.Telemetry({
                    serviceName: "bottega-relay",
                    token: observability.workerIngestToken,
                    traces: observability.traces,
                  })
                : Layer.empty,
            ),
          ),
        ),
      ),
    ),
  ),
);

export default layer;
