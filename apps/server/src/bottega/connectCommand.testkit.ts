/**
 * [INPUT]: The CLI entry, a stand-in for the running server on a local port, an in-memory relay (and a second one for a link that was made elsewhere), and the secrets a computer holds.
 * [OUTPUT]: runConnectCommand, which runs one `bottega connect` command on such a computer and reports what it asked the relay and the server, what it stored, and what it told the user; and the names the tests of those commands share.
 * [POS]: The harness of the command-level tests of Bottega Connect's commands (connectRemoteCommand.test.ts, connectPlanCommand.test.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- CLI integration exercises the Node HTTP boundary, and another process's write lands inside a request handler.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";

import * as RelayClient from "@t3tools/shared/relayClient";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as TestConsole from "effect/testing/TestConsole";

import { runCliWith } from "../binCli.ts";
import {
  makePersistedServerRuntimeState,
  persistServerRuntimeState,
} from "../serverRuntimeState.ts";

export const RELAY_URL = "https://relay.example.test";
/** A second relay, which the command line is not configured for. */
export const OTHER_RELAY_URL = "https://other-relay.example.test";
/** How `relayRequests` names a request to the second relay. */
export const atOtherRelay = (request: string) => `other relay: ${request}`;
export const ENVIRONMENT_ID = "env_this";
export const CLI_SIGN_IN_SECRET = "cloud-cli-oauth-token";
// Above Linux's PID ceiling, as in pair.test.ts: no process can hold it.
const DEAD_PID = 4_194_305;

const isUserError = Schema.is(CliError.UserError);

export const cliSignIn = JSON.stringify({
  accessToken: "cli-access-token",
  refreshToken: "cli-refresh-token",
  expiresAtEpochMs: Number.MAX_SAFE_INTEGER,
});

/**
 * Runs `bottega connect <args>` on a computer with its own home directory, a stand-in for
 * its running server, and a relay that answers what the test decides.
 */
export const runConnectCommand = (
  args: ReadonlyArray<string>,
  options: {
    readonly serverRunning: boolean;
    /** Secrets the computer holds before the command runs. */
    readonly secrets: Readonly<Record<string, string>>;
    /** What the relay answers, by request and its JSON body; without it, a relay request fails the test. */
    readonly relay?: (request: string, body: unknown) => Response;
    /** What a second relay answers: the one of a link that was made with another relay. */
    readonly otherRelay?: (request: string) => Response;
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

    const exit = yield* runCliWith(["connect", ...args, "--base-dir", baseDir], {
      version: "0.0.0",
      cloudEnabled: true,
    }).pipe(
      // The relay is the one address the commands reach outside this computer.
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make((request) => {
          if (request.url.startsWith(OTHER_RELAY_URL)) {
            const line = `${request.method} ${request.url.slice(OTHER_RELAY_URL.length)}`;
            relayRequests.push(atOtherRelay(line));
            return options.otherRelay
              ? Effect.succeed(HttpClientResponse.fromWeb(request, options.otherRelay(line)))
              : Effect.die(new Error(`Unexpected request to the other relay: ${line}`));
          }
          if (!request.url.startsWith(RELAY_URL)) return fetchClient.execute(request);
          const line = `${request.method} ${request.url.slice(RELAY_URL.length)}`;
          relayRequests.push(line);
          storeMeanwhile(line);
          const sent =
            request.body._tag === "Uint8Array"
              ? (JSON.parse(new TextDecoder().decode(request.body.body)) as unknown)
              : undefined;
          return options.relay
            ? Effect.succeed(HttpClientResponse.fromWeb(request, options.relay(line, sent)))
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
