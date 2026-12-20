// oxlint-disable effecttsgo/node-builtin-import -- CLI integration exercises the Node HTTP boundary.
import * as NodeHttp from "node:http";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NetService from "@t3tools/shared/Net";
import * as RelayClient from "@t3tools/shared/relayClient";
import { assert, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as CliError from "effect/cli/CliError";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";

import { runCliWith } from "../binCli.ts";
// bottega: The turn-on request `connect remote on` leaves, and withdraws at the tunnel limit.
import { REMOTE_CONTROL_TURN_ON_REQUESTED } from "../bottega/remoteControl.ts";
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
import { acquireRelayClientForLink } from "./connect.ts";
import { resolveHostCliCommand } from "./invocation.ts";

const RELAY_URL = "https://relay.example.test";

const isUserError = Schema.is(CliError.UserError);
const userMessage = (error: unknown) =>
  isUserError(error) ? (error.userMessage ?? "") : String(error);

const managedExecutable = {
  status: "available",
  executablePath: "/tmp/cloudflared",
  source: "managed",
  version: RelayClient.CLOUDFLARED_VERSION,
} as const;

it.effect("does not install the relay client when the user declines the managed download", () =>
  Effect.gen(function* () {
    let installCalls = 0;
    const result = yield* acquireRelayClientForLink(
      {
        resolve: Effect.succeed({
          status: "missing",
          version: RelayClient.CLOUDFLARED_VERSION,
        }),
        install: Effect.sync(() => {
          installCalls += 1;
          return managedExecutable;
        }),
        installWithProgress: () =>
          Effect.sync(() => {
            installCalls += 1;
            return managedExecutable;
          }),
        pruneManagedVersions: Effect.void,
      },
      () => Effect.succeed(false),
      () => Effect.void,
    );

    assert.isTrue(Option.isNone(result));
    assert.equal(installCalls, 0);
  }),
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))(
  "bottega connect unlink and status",
  (it) => {
    const runConnect = (
      recordedPid: number,
      options?: {
        readonly portFreed?: boolean;
        readonly command?: "unlink" | "status" | "remote on" | "remote off";
        readonly linkMode?: "managed" | "publish_only";
        /** Linked from desktop, web, or mobile: no CLI-desired link is stored. */
        readonly linkedByApp?: boolean;
        /** Secrets the machine holds before the command runs. */
        readonly secrets?: Readonly<Record<string, string>>;
        /** What the relay answers; without it, a relay request fails the test. */
        readonly relay?: (request: string) => Response;
        /** What the running server answers instead of its default 200. */
        readonly server?: (request: string) => { readonly status: number; readonly body: unknown };
      },
    ) =>
      Effect.gen(function* () {
        const requests: Array<string> = [];
        const relayRequests: Array<string> = [];
        const warnings: Array<string> = [];
        const server = yield* Effect.acquireRelease(
          Effect.callback<NodeHttp.Server>((resume) => {
            const listening = NodeHttp.createServer((request, response) => {
              const line = `${request.method} ${request.url}`;
              requests.push(line);
              const answer = options?.server?.(line) ?? {
                status: 200,
                body: { ok: true, endpointRuntimeStatus: null },
              };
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
        if (options?.portFreed) {
          yield* Effect.callback<void>((resume) => {
            server.close(() => resume(Effect.void));
          });
        }

        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-connect-unlink-test-" });
        const state = yield* makePersistedServerRuntimeState({
          config: { host: "127.0.0.1", devUrl: undefined },
          port: address.port,
        });
        yield* persistServerRuntimeState({
          path: `${baseDir}/userdata/server-runtime.json`,
          state: { ...state, pid: recordedPid },
        });
        if (options?.command === "status") {
          // Status asks the server for reachability only for a managed link.
          yield* fs.makeDirectory(`${baseDir}/userdata/secrets`, { recursive: true });
          yield* options.linkedByApp
            ? Effect.all([
                fs.writeFileString(
                  `${baseDir}/userdata/secrets/${CLOUD_LINKED_USER_ID}.bin`,
                  "user_app_linked",
                ),
                fs.writeFileString(
                  `${baseDir}/userdata/secrets/${CLOUD_ENDPOINT_RUNTIME_CONFIG}.bin`,
                  "{}",
                ),
                fs.writeFileString(
                  `${baseDir}/userdata/secrets/${RELAY_ENVIRONMENT_CREDENTIAL_SECRET}.bin`,
                  "relay_credential",
                ),
              ])
            : fs.writeFileString(
                `${baseDir}/userdata/secrets/${CLOUD_CLI_DESIRED_LINK_SECRET}.bin`,
                options.linkMode ?? "managed",
              );
        }

        const secretPath = (name: string) => `${baseDir}/userdata/secrets/${name}.bin`;
        if (options?.secrets) {
          yield* fs.makeDirectory(`${baseDir}/userdata/secrets`, { recursive: true });
          yield* Effect.forEach(Object.entries(options.secrets), ([name, value]) =>
            fs.writeFileString(secretPath(name), value),
          );
        }
        // Turning on checks the relay client first; a stand-in answers the version probe.
        const relayClientPath = `${baseDir}/cloudflared`;
        yield* fs.writeFileString(
          relayClientPath,
          `#!/bin/sh\necho "cloudflared version ${RelayClient.CLOUDFLARED_VERSION}"\n`,
        );
        yield* fs.chmod(relayClientPath, 0o755);
        const fetchClient = yield* HttpClient.HttpClient;

        const exit = yield* runCliWith(
          ["connect", ...(options?.command ?? "unlink").split(" "), "--base-dir", baseDir],
          { version: "0.0.0", cloudEnabled: true },
        ).pipe(
          // TestConsole has no reader for Console.warn.
          Effect.updateService(Console.Console, (console) => ({
            ...console,
            warn: (...args: ReadonlyArray<unknown>) => {
              warnings.push(args.join(" "));
            },
          })),
          // The relay is the one address the commands reach outside this machine.
          Effect.provideService(
            HttpClient.HttpClient,
            HttpClient.make((request) => {
              if (!request.url.startsWith(RELAY_URL)) return fetchClient.execute(request);
              const line = `${request.method} ${request.url.slice(RELAY_URL.length)}`;
              relayRequests.push(line);
              return options?.relay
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
        if (Exit.isFailure(exit) && !options?.command?.startsWith("remote")) {
          return yield* Effect.failCause(exit.cause);
        }

        // Read before the scope removes the directory.
        const stored = new Map<string, string>();
        const secretFiles = yield* fs
          .readDirectory(`${baseDir}/userdata/secrets`)
          .pipe(Effect.orElseSucceed(() => []));
        for (const file of secretFiles.filter((name) => name.endsWith(".bin"))) {
          stored.set(
            file.slice(0, -".bin".length),
            yield* fs.readFileString(`${baseDir}/userdata/secrets/${file}`),
          );
        }
        return {
          baseDir,
          requests,
          relayRequests,
          warnings,
          /** What the machine holds after the command, or `null`. */
          secret: (name: string) => stored.get(name) ?? null,
          printed: (yield* TestConsole.logLines).join("\n"),
          /** What a failed command told the user. */
          failure: Exit.isFailure(exit) ? userMessage(Cause.squash(exit.cause)) : null,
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

    // Above Linux's PID ceiling, as in pair.test.ts: no process can hold it.
    const deadPid = 4_194_305;

    it.effect("does not send a token to whatever took over a dead server's port", () =>
      Effect.gen(function* () {
        const { requests } = yield* runConnect(deadPid);

        assert.deepEqual(requests, []);
      }),
    );

    it.effect("status does not send a token to whatever took over a dead server's port", () =>
      Effect.gen(function* () {
        const { requests } = yield* runConnect(deadPid, { command: "status" });

        assert.deepEqual(requests, []);
      }),
    );

    it.effect("status asks a running server to check reachability", () =>
      Effect.gen(function* () {
        const { requests } = yield* runConnect(process.pid, { command: "status" });

        assert.deepEqual(requests, ["POST /api/connect/reachability"]);
      }),
    );

    it.effect.each([
      { name: "a CLI link with a tunnel", linkMode: "managed", remoteControl: "on" },
      { name: "a CLI link without a tunnel", linkMode: "publish_only", remoteControl: "off" },
      { name: "a link an app made", linkedByApp: true, remoteControl: "on" },
    ] as const)("status reports remote control for $name", ({ remoteControl, ...link }) =>
      Effect.gen(function* () {
        const { printed } = yield* runConnect(deadPid, { command: "status", ...link });

        assert.include(printed, `  Remote control: ${remoteControl}\n`);
      }),
    );

    // bottega: `connect remote on|off`, the command-line switch for one computer's remote control.
    const cliSignIn = JSON.stringify({
      accessToken: "cli-access-token",
      refreshToken: "cli-refresh-token",
      expiresAtEpochMs: Number.MAX_SAFE_INTEGER,
    });
    const linkedWithTunnel = {
      "cloud-cli-oauth-token": cliSignIn,
      [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed",
      [CLOUD_LINKED_USER_ID]: "user_1",
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
      [CLOUD_ENDPOINT_RUNTIME_CONFIG]: "{}",
    };
    const TURN_OFF = /^DELETE \/v1\/client\/environment-links\/[^/]+\/remote-control$/;
    const SYNC = "POST /api/connect/remote-control/sync";
    const linkState = (managedTunnelActive: boolean) => ({
      linked: true,
      cloudUserId: "user_1",
      relayUrl: RELAY_URL,
      relayIssuer: RELAY_URL,
      managedTunnelActive,
      publishAgentActivity: false,
    });

    it.effect.each([
      { name: "a running server confirms it", running: true },
      { name: "no server runs, so the stored state is written here", running: false },
    ])(
      "remote off turns the computer off at the relay and keeps it signed in: $name",
      ({ running }) =>
        Effect.gen(function* () {
          const { requests, relayRequests, printed, failure, secret } = yield* runConnect(
            running ? process.pid : deadPid,
            {
              command: "remote off",
              secrets: linkedWithTunnel,
              relay: () => Response.json({ ok: true }),
              server: () => ({ status: 200, body: linkState(false) }),
            },
          );

          assert.isNull(failure);
          assert.lengthOf(relayRequests, 1);
          assert.match(relayRequests[0]!, TURN_OFF);
          assert.deepEqual(requests, running ? [SYNC] : []);
          // The next start stays off, and the account and its credential are kept.
          assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "publish_only");
          assert.equal(secret(CLOUD_LINKED_USER_ID), "user_1");
          assert.equal(secret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET), "relay_credential");
          assert.equal(secret("cloud-cli-oauth-token"), cliSignIn);
          // With no server, the tunnel config this machine stored is gone too.
          if (!running) assert.isNull(secret(CLOUD_ENDPOINT_RUNTIME_CONFIG));
          assert.include(printed, "Remote control is off for this computer");
        }),
    );

    it.effect(
      "remote off changes nothing when the signed-in account does not have the computer",
      () =>
        Effect.gen(function* () {
          const { requests, failure, secret } = yield* runConnect(process.pid, {
            command: "remote off",
            secrets: linkedWithTunnel,
            relay: (request) =>
              request.startsWith("DELETE")
                ? Response.json({ ok: false })
                : Response.json({ environments: [] }),
          });

          assert.include(failure ?? "", "does not have this computer");
          assert.deepEqual(requests, []);
          assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "managed");
        }),
    );

    const computer = (environmentId: string, label: string, providerKind: string) => ({
      environmentId,
      label,
      endpoint: {
        httpBaseUrl: `https://${environmentId}.example.test`,
        wsBaseUrl: `wss://${environmentId}.example.test`,
        providerKind,
      },
      linkedAt: "2026-01-01T00:00:00.000Z",
    });
    const offMember = {
      "cloud-cli-oauth-token": cliSignIn,
      [CLOUD_CLI_DESIRED_LINK_SECRET]: "publish_only",
      [CLOUD_LINKED_USER_ID]: "user_1",
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
    };

    it.effect(
      "remote on at the tunnel limit lists the computers that are on and links nothing",
      () =>
        Effect.gen(function* () {
          const { requests, relayRequests, failure, secret } = yield* runConnect(process.pid, {
            command: "remote on",
            secrets: offMember,
            relay: () =>
              Response.json({
                environments: [
                  computer("env_studio", "Studio", "cloudflare_tunnel"),
                  computer("env_laptop", "Laptop", "cloudflare_tunnel"),
                  computer("env_old", "Old server", "manual"),
                ],
              }),
            // What the server answers when the relay refuses the link for the account's limit.
            server: () => ({
              status: 403,
              body: { _tag: "EnvironmentHttpForbiddenError", message: "Tunnel limit reached." },
            }),
          });

          assert.deepEqual(requests, [SYNC]);
          // The command reads the listing and asks the relay for nothing else.
          assert.deepEqual(relayRequests, ["GET /v1/environments"]);
          assert.include(failure ?? "", "\n  Studio\n  Laptop\n");
          assert.notInclude(failure ?? "", "Old server");
          assert.include(failure ?? "", "connect remote off");
          // The turn-on is withdrawn, so the next start does not try to link by itself.
          assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "publish_only");
          assert.isNull(secret(REMOTE_CONTROL_TURN_ON_REQUESTED));
        }),
    );

    it.effect.each([
      { name: "a running server links now", running: true },
      { name: "no server runs, so the next start links", running: false },
    ])("remote on asks for the tunnel: $name", ({ running }) =>
      Effect.gen(function* () {
        const { requests, relayRequests, printed, failure, secret } = yield* runConnect(
          running ? process.pid : deadPid,
          {
            command: "remote on",
            secrets: offMember,
            server: () => ({ status: 200, body: linkState(true) }),
          },
        );

        assert.isNull(failure);
        assert.deepEqual(requests, running ? [SYNC] : []);
        assert.deepEqual(relayRequests, []);
        assert.equal(secret(CLOUD_CLI_DESIRED_LINK_SECRET), "managed");
        // The request is what lets the link happen over a link the relay holds as off.
        assert.equal(secret(REMOTE_CONTROL_TURN_ON_REQUESTED), "true");
        assert.include(printed, running ? "Remote control is on." : "turns on when Bottega starts");
      }),
    );

    it.effect("asks a running server to stop its tunnel", () =>
      Effect.gen(function* () {
        const { baseDir, requests, printed, warnings } = yield* runConnect(process.pid);

        assert.deepEqual(requests, ["POST /api/connect/unlink"]);
        assert.include(printed, "Bottega Connect is disabled locally.");
        assert.notInclude(warnings.join("\n"), "cloudflared process");
        const { command } = yield* resolveHostCliCommand("connect login", ["--base-dir", baseDir]);
        assert.include(warnings.join("\n"), command);
      }),
    );
  },
);
