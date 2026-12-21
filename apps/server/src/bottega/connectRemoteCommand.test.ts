/**
 * [INPUT]: The CLI entry, a stand-in for the running server on a local port, an in-memory relay, and the secrets a computer holds.
 * [OUTPUT]: What `bottega connect remote on|off` asks the relay and the running server, what it stores, and what it reports for each answer.
 * [POS]: The command-level coverage of the remote control switch. The link and the turn-off a host makes are covered in cloud/CloudLink.lifecycle.test.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- CLI integration exercises the Node HTTP boundary, and another process's write lands inside a request handler.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NetService from "@t3tools/shared/Net";
import * as RelayClient from "@t3tools/shared/relayClient";
import { assert, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as TestConsole from "effect/testing/TestConsole";

import { runCliWith } from "../binCli.ts";
import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import {
  makePersistedServerRuntimeState,
  persistServerRuntimeState,
} from "../serverRuntimeState.ts";

const RELAY_URL = "https://relay.example.test";
const ENVIRONMENT_ID = "env_this";
const CLI_SIGN_IN_SECRET = "cloud-cli-oauth-token";
const TURN_OFF = `DELETE /v1/client/environment-links/${ENVIRONMENT_ID}/remote-control`;
const LISTING = "GET /v1/environments";
const SYNC = "POST /api/connect/remote-control/sync";
const TURN_ON = "POST /api/connect/remote-control/turn-on";
// Above Linux's PID ceiling, as in pair.test.ts: no process can hold it.
const DEAD_PID = 4_194_305;

const isUserError = Schema.is(CliError.UserError);

const cliSignIn = JSON.stringify({
  accessToken: "cli-access-token",
  refreshToken: "cli-refresh-token",
  expiresAtEpochMs: Number.MAX_SAFE_INTEGER,
});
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
    const runRemote = (
      command: "on" | "off",
      options: {
        readonly serverRunning: boolean;
        /** Secrets the computer holds before the command runs. */
        readonly secrets: Readonly<Record<string, string>>;
        /** What the relay answers; without it, a relay request fails the test. */
        readonly relay?: (request: string) => Response;
        /** What the running server answers. */
        readonly server?: (request: string) => { readonly status: number; readonly body: unknown };
        /**
         * Secrets another process stores on this computer while that request is answered: the
         * running server's own writes, or a link made while the command runs.
         */
        readonly meanwhile?: (request: string) => Readonly<Record<string, string>> | undefined;
      },
    ) =>
      Effect.gen(function* () {
        const serverRequests: Array<string> = [];
        const relayRequests: Array<string> = [];
        let secretsDir = "";
        const storeMeanwhile = (request: string) => {
          for (const [name, value] of Object.entries(options.meanwhile?.(request) ?? {})) {
            NodeFS.writeFileSync(`${secretsDir}/${name}.bin`, value);
          }
        };
        const server = yield* Effect.acquireRelease(
          Effect.callback<NodeHttp.Server>((resume) => {
            const listening = NodeHttp.createServer((request, response) => {
              const line = `${request.method} ${request.url}`;
              serverRequests.push(line);
              storeMeanwhile(line);
              const answer = options.server?.(line) ?? { status: 500, body: {} };
              response.writeHead(answer.status, { "content-type": "application/json" });
              response.end(JSON.stringify(answer.body));
            });
            listening.listen(0, "127.0.0.1", () => resume(Effect.succeed(listening)));
          }),
          (listening) => Effect.sync(() => listening.close()),
        );
        const address = server.address();
        if (address === null || typeof address === "string") {
          return yield* Effect.die(new Error("Expected a TCP address"));
        }

        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-remote-test-" });
        secretsDir = `${baseDir}/userdata/secrets`;
        yield* fs.makeDirectory(secretsDir, { recursive: true });
        yield* fs.writeFileString(`${baseDir}/userdata/environment-id`, ENVIRONMENT_ID);
        yield* Effect.forEach(Object.entries(options.secrets), ([name, value]) =>
          fs.writeFileString(`${secretsDir}/${name}.bin`, value),
        );
        const state = yield* makePersistedServerRuntimeState({
          config: { host: "127.0.0.1", devUrl: undefined },
          port: address.port,
        });
        yield* persistServerRuntimeState({
          path: `${baseDir}/userdata/server-runtime.json`,
          state: { ...state, pid: options.serverRunning ? process.pid : DEAD_PID },
        });
        // Turning on checks the relay client first; a stand-in answers the version probe.
        const relayClientPath = `${baseDir}/cloudflared`;
        yield* fs.writeFileString(
          relayClientPath,
          `#!/bin/sh\necho "cloudflared version ${RelayClient.CLOUDFLARED_VERSION}"\n`,
        );
        yield* fs.chmod(relayClientPath, 0o755);
        const fetchClient = yield* HttpClient.HttpClient;

        const exit = yield* runCliWith(["connect", "remote", command, "--base-dir", baseDir], {
          version: "0.0.0",
          cloudEnabled: true,
        }).pipe(
          // The relay is the one address the commands reach outside this computer.
          Effect.provideService(
            HttpClient.HttpClient,
            HttpClient.make((request) => {
              if (!request.url.startsWith(RELAY_URL)) return fetchClient.execute(request);
              const line = `${request.method} ${request.url.slice(RELAY_URL.length)}`;
              relayRequests.push(line);
              storeMeanwhile(line);
              return options.relay
                ? Effect.succeed(HttpClientResponse.fromWeb(request, options.relay(line)))
                : Effect.die(new Error(`Unexpected relay request: ${line}`));
            }),
          ),
          Effect.provide(
            ConfigProvider.layer(
              ConfigProvider.fromEnv({
                env: { T3CODE_RELAY_URL: RELAY_URL, T3CODE_CLOUDFLARED_PATH: relayClientPath },
              }),
            ),
          ),
          Effect.exit,
        );

        // Read before the scope removes the directory.
        const stored: Record<string, string> = {};
        for (const file of yield* fs.readDirectory(secretsDir)) {
          if (!file.endsWith(".bin")) continue;
          stored[file.slice(0, -".bin".length)] = yield* fs.readFileString(`${secretsDir}/${file}`);
        }
        const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : null;
        return {
          serverRequests,
          relayRequests,
          /** What the computer holds after the command, or `null`. */
          secret: (name: string) => stored[name] ?? null,
          printed: (yield* TestConsole.logLines).join("\n"),
          /** What a failed command told the user. */
          failure:
            error === null ? null : isUserError(error) ? (error.userMessage ?? "") : String(error),
        };
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
            Layer.fresh(TestConsole.layer),
            FetchHttpClient.layer,
          ),
        ),
      );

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
