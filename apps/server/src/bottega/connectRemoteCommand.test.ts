/**
 * [INPUT]: The command harness of connectCommand.testkit.ts, and the secrets a computer holds.
 * [OUTPUT]: What `bottega connect remote on|off` asks the relay and the running server, what it stores, and what it reports for each answer.
 * [POS]: The command-level coverage of the remote control switch. The link and the turn-off a host makes are covered in cloud/CloudLink.lifecycle.test.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NetService from "@t3tools/shared/Net";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import {
  CLI_SIGN_IN_SECRET,
  cliSignIn,
  ENVIRONMENT_ID,
  RELAY_URL,
  runConnectCommand,
} from "./connectCommand.testkit.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControlMark.ts";

const TURN_OFF = `DELETE /v1/client/environment-links/${ENVIRONMENT_ID}/remote-control`;
const LISTING = "GET /v1/environments";
const SYNC = "POST /api/connect/remote-control/sync";
const TURN_ON = "POST /api/connect/remote-control/turn-on";
const TURN_OFF_PAUSED = "POST /api/connect/remote-control/turn-off-paused";

/** On: a member with a tunnel the CLI asked for. */
const onMember = {
  [CLI_SIGN_IN_SECRET]: cliSignIn,
  [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed",
  [CLOUD_LINKED_USER_ID]: "user_1",
  [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
  [CLOUD_ENDPOINT_RUNTIME_CONFIG]: "{}",
};
/** Off: a member without a tunnel, with the wish a turn-off leaves. */
const offMember = {
  [CLI_SIGN_IN_SECRET]: cliSignIn,
  [CLOUD_CLI_DESIRED_LINK_SECRET]: "publish_only",
  [CLOUD_LINKED_USER_ID]: "user_1",
  [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
};

const computer = (environmentId: string, label: string, remoteControl: "on" | "off") => ({
  environmentId,
  label,
  endpoint: {
    httpBaseUrl: `https://${environmentId}.example.test`,
    wsBaseUrl: `wss://${environmentId}.example.test`,
    providerKind: remoteControl === "on" ? "cloudflare_tunnel" : "manual",
  },
  linkedAt: "2026-01-01T00:00:00.000Z",
});
const listing = (...computers: ReadonlyArray<ReturnType<typeof computer>>) =>
  Response.json({ environments: computers });
const linkState = (managedTunnelActive: boolean) => ({
  linked: true,
  cloudUserId: "user_1",
  relayUrl: RELAY_URL,
  relayIssuer: RELAY_URL,
  managedTunnelActive,
  publishAgentActivity: false,
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))(
  "bottega connect remote",
  (it) => {
    const runRemote = (command: "on" | "off", options: Parameters<typeof runConnectCommand>[1]) =>
      runConnectCommand(["remote", command], options);

    it.effect.each([
      {
        name: "the server links: on",
        account: [computer(ENVIRONMENT_ID, "This computer", "off")],
        answer: { status: "on" },
        asksServer: true,
        reports: "Remote control is on.",
      },
      {
        name: "the account is at its limit: the computers that are on are listed",
        account: [
          computer(ENVIRONMENT_ID, "This computer", "off"),
          computer("env_studio", "Studio", "on"),
          computer("env_laptop", "Laptop", "on"),
          computer("env_old", "Old server", "off"),
        ],
        answer: { status: "tunnel_limit", limit: 2 },
        asksServer: true,
        reports: "\n  Studio\n  Laptop\nTurn one off first",
      },
      {
        name: "the relay links but the tunnel does not start here: it says so",
        account: [computer(ENVIRONMENT_ID, "This computer", "off")],
        answer: { status: "connector_not_started" },
        asksServer: true,
        reports: "the connection helper did not start on this computer",
      },
      {
        name: "the account's plan still refuses the computer: it stays paused",
        account: [computer(ENVIRONMENT_ID, "This computer", "on")],
        answer: { status: "paused" },
        asksServer: true,
        reports: "Remote control is still paused",
      },
      {
        name: "the signed-in account does not have the computer: the server is not asked",
        account: [computer("env_studio", "Studio", "on")],
        answer: { status: "on" },
        asksServer: false,
        reports: "does not have this computer",
      },
    ])("remote on with a running server, $name", ({ account, answer, asksServer, reports }) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, printed, failure, secret } = yield* runRemote("on", {
          serverRunning: true,
          secrets: offMember,
          relay: () => listing(...account),
          server: () => ({ status: 200, body: answer }),
        });

        assert.deepEqual(relayRequests, [LISTING]);
        assert.deepEqual(serverRequests, asksServer ? [TURN_ON] : []);
        assert.include(failure ?? printed, reports);
        assert.equal(failure === null, answer.status === "on" && asksServer);
        // The command stores nothing itself: the server stores the wish when the relay links.
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "publish_only");
      }),
    );

    it.effect("remote on without a running server asks nobody and stores nothing", () =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, failure, secret } = yield* runRemote("on", {
          serverRunning: false,
          secrets: offMember,
        });

        assert.include(failure ?? "", "Bottega is not running on this computer");
        assert.deepEqual(serverRequests, []);
        assert.deepEqual(relayRequests, []);
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "publish_only");
        assert.isNull(secret(CLOUD_ENDPOINT_RUNTIME_CONFIG));
      }),
    );

    // What the relay answers for this computer: its place in the listing, and the turn-off.
    const relayHolding =
      (
        remoteControl: "on" | "off" | "not-listed",
        turnOff: { readonly ok: boolean } = { ok: true },
      ) =>
      (request: string) =>
        request === TURN_OFF
          ? Response.json(turnOff)
          : remoteControl === "not-listed"
            ? listing()
            : listing(computer(ENVIRONMENT_ID, "This computer", remoteControl));

    it.effect.each([
      {
        name: "a running server confirms that the tunnel is gone",
        serverRunning: true,
        secrets: onMember,
      },
      {
        name: "no server runs, so the off state is stored here",
        serverRunning: false,
        secrets: onMember,
      },
      {
        // After a clean shutdown and `connect link --publish-only`: no local sign of a tunnel.
        name: "a publish-only wish does not hide the tunnel the relay still lists",
        serverRunning: false,
        secrets: offMember,
      },
      {
        // `connect link` dropped a link for its revoked mark; the relay still holds the tunnel.
        name: "a dropped local link does not hide the tunnel the relay still lists",
        serverRunning: false,
        secrets: { [CLI_SIGN_IN_SECRET]: cliSignIn, [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed" },
      },
    ])("remote off turns off what the relay lists with a tunnel: $name", (row) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, printed, failure, secret } = yield* runRemote(
          "off",
          {
            serverRunning: row.serverRunning,
            secrets: row.secrets,
            relay: relayHolding("on"),
            server: () => ({ status: 200, body: linkState(false) }),
            // A running server rewrites its own wish when it confirms the turn-off.
            meanwhile: (request) =>
              request === SYNC ? { [CLOUD_CLI_DESIRED_LINK_SECRET]: "publish_only" } : undefined,
          },
        );

        assert.isNull(failure);
        assert.deepEqual(relayRequests, [LISTING, TURN_OFF]);
        assert.deepEqual(serverRequests, row.serverRunning ? [SYNC] : []);
        // The next start stays off, and the account, its credential and the sign-in are kept.
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "publish_only");
        for (const [name, value] of Object.entries(row.secrets)) {
          if (name === CLOUD_CLI_DESIRED_LINK_SECRET || name === CLOUD_ENDPOINT_RUNTIME_CONFIG) {
            continue;
          }
          assert.equal(secret(name), value, name);
        }
        // With no server, the tunnel config this computer stored is gone too.
        if (!row.serverRunning) assert.isNull(secret(CLOUD_ENDPOINT_RUNTIME_CONFIG));
        assert.include(printed, "Remote control is off for this computer");
      }),
    );

    // regression: the command wrote publish_only after the confirmation, outside any lock, and
    // overwrote the wish of a turn-on that completed in between.
    it.effect.each([
      {
        name: "after a running server confirmed the turn-off",
        serverRunning: true,
        during: SYNC,
        stores: { [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed" },
        reports: null,
      },
      {
        name: "after the relay answered, before the stored state is written with no server",
        serverRunning: false,
        during: TURN_OFF,
        stores: { [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "newer_credential" },
        reports: "turned on again",
      },
    ])("remote off keeps the wish of a turn-on that lands $name", (row) =>
      Effect.gen(function* () {
        const { failure, secret } = yield* runRemote("off", {
          serverRunning: row.serverRunning,
          secrets: onMember,
          relay: relayHolding("on"),
          server: () => ({ status: 200, body: linkState(false) }),
          meanwhile: (request) => (request === row.during ? row.stores : undefined),
        });

        if (row.reports === null) assert.isNull(failure);
        else assert.include(failure ?? "", row.reports);
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "managed");
        assert.equal(secret(CLOUD_ENDPOINT_RUNTIME_CONFIG), "{}");
      }),
    );

    it.effect.each([
      {
        name: "the server still holds an active tunnel after the sync",
        relay: relayHolding("on"),
        relayRequests: [LISTING, TURN_OFF],
        serverRequests: [SYNC],
        reports: "did not confirm",
      },
      {
        name: "the relay changed nothing and still lists the computer with a tunnel",
        relay: relayHolding("on", { ok: false }),
        relayRequests: [LISTING, TURN_OFF, LISTING],
        serverRequests: [],
        reports: "still being set up",
      },
      {
        name: "the signed-in account does not have the computer",
        relay: relayHolding("not-listed"),
        relayRequests: [LISTING],
        serverRequests: [],
        reports: "does not have this computer",
      },
    ])("remote off does not report success or change the wish when $name", (row) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, failure, secret } = yield* runRemote("off", {
          serverRunning: true,
          secrets: onMember,
          relay: row.relay,
          server: () => ({ status: 200, body: linkState(true) }),
        });

        assert.include(failure ?? "", row.reports);
        assert.deepEqual(relayRequests, row.relayRequests);
        assert.deepEqual(serverRequests, row.serverRequests);
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "managed");
      }),
    );

    it.effect.each([
      {
        name: "a member the relay lists without a tunnel",
        secrets: offMember,
        relay: relayHolding("off"),
      },
      {
        name: "a publish-only link that waits for the first start",
        secrets: {
          [CLI_SIGN_IN_SECRET]: cliSignIn,
          [CLOUD_CLI_DESIRED_LINK_SECRET]: "publish_only",
        },
        relay: relayHolding("not-listed"),
      },
    ])("remote off leaves $name as it is", ({ secrets, relay }) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, printed, failure, secret } = yield* runRemote(
          "off",
          { serverRunning: true, secrets, relay },
        );

        assert.isNull(failure);
        assert.include(printed, "already off");
        assert.deepEqual(relayRequests, [LISTING]);
        assert.deepEqual(serverRequests, []);
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "publish_only");
      }),
    );

    /** Linked from the app and paused by the plan: no command-line sign-in and no wish. */
    const pausedAppLinked = {
      [CLOUD_LINKED_USER_ID]: "user_1",
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
      [CLOUD_REMOTE_CONTROL_PAUSED]: "true",
    };
    const pausedMember = {
      [CLI_SIGN_IN_SECRET]: cliSignIn,
      [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed",
      ...pausedAppLinked,
    };
    const stateOf = (remoteControl: "off" | "paused") => ({
      status: 200,
      body: { ...linkState(false), remoteControl },
    });

    // regression: a paused computer has no tunnel config, so the command took it for off and
    // left it to come back by itself after a payment.
    it.effect.each([
      { name: "a running server withdraws the choice", serverRunning: true },
      { name: "no server runs, so the choice is withdrawn here", serverRunning: false },
    ])("remote off without a sign-in turns a paused computer off: $name", ({ serverRunning }) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, failure, secret } = yield* runRemote("off", {
          serverRunning,
          secrets: pausedAppLinked,
          server: () => stateOf("off"),
        });

        assert.isNull(failure);
        // Nobody is signed in, so the relay cannot be asked: what this computer stores decides.
        assert.deepEqual(relayRequests, []);
        assert.deepEqual(serverRequests, serverRunning ? [TURN_OFF_PAUSED] : []);
        if (!serverRunning) assert.isNull(secret(CLOUD_REMOTE_CONTROL_PAUSED));
        assert.equal(secret(CLOUD_LINKED_USER_ID), "user_1");
      }),
    );

    // regression: a server that was still paused answered "no tunnel", and the command
    // reported a turn-off for a computer that then came back by itself.
    it.effect.each([
      {
        name: "the server hears from the relay that it is off",
        afterSync: "off",
        afterTurnOff: "off",
        serverRequests: [SYNC],
        succeeds: true,
      },
      {
        name: "the server could not hear it and withdraws the choice itself",
        afterSync: "paused",
        afterTurnOff: "off",
        serverRequests: [SYNC, TURN_OFF_PAUSED],
        succeeds: true,
      },
      {
        name: "the server stays paused",
        afterSync: "paused",
        afterTurnOff: "paused",
        serverRequests: [SYNC, TURN_OFF_PAUSED],
        succeeds: false,
      },
    ] as const)("remote off of a paused computer succeeds only when it is off: $name", (row) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, failure } = yield* runRemote("off", {
          serverRunning: true,
          secrets: pausedMember,
          // The account lists a paused computer with its tunnel: its link is still on.
          relay: relayHolding("on"),
          server: (request) => stateOf(request === SYNC ? row.afterSync : row.afterTurnOff),
        });

        assert.deepEqual(relayRequests, [LISTING, TURN_OFF]);
        assert.deepEqual(serverRequests, [...row.serverRequests]);
        assert.equal(failure === null, row.succeeds);
      }),
    );

    // regression: a registration that the relay answered with 401 marks the link as rejected,
    // which reads "off", and leaves the tunnel config: the command took that for a turn-off.
    it.effect("remote off does not report success for a rejected link that keeps its tunnel", () =>
      Effect.gen(function* () {
        const { serverRequests, failure, secret } = yield* runRemote("off", {
          serverRunning: true,
          secrets: onMember,
          relay: relayHolding("on"),
          server: () => ({
            status: 200,
            body: { ...linkState(true), linkRevoked: true, remoteControl: "off" },
          }),
        });

        assert.include(failure ?? "", "did not confirm");
        assert.deepEqual(serverRequests, [SYNC]);
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "managed");
      }),
    );

    it.effect.each([
      { name: "no server runs: the wish is withdrawn", serverRunning: false, wish: null },
      {
        name: "a running server is making the link: nothing changes",
        serverRunning: true,
        wish: "managed",
      },
    ])("remote off before the first link, $name", ({ serverRunning, wish }) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, failure, secret } = yield* runRemote("off", {
          serverRunning,
          secrets: { [CLI_SIGN_IN_SECRET]: cliSignIn, [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed" },
          relay: relayHolding("not-listed"),
        });

        assert.equal(failure === null, !serverRunning);
        if (serverRunning) assert.include(failure ?? "", "still being set up");
        // The relay does not hold the computer, so there is only a wish to withdraw.
        assert.deepEqual(relayRequests, [LISTING]);
        assert.deepEqual(serverRequests, []);
        // Without the wish, the next start does not link with a tunnel.
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), wish);
      }),
    );
  },
);
