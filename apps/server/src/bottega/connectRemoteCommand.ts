/**
 * [INPUT]: The CLI's stored sign-in and link wish, the relay's account requests, the running server's sync endpoint, and the link step `bottega connect link` uses.
 * [OUTPUT]: The `bottega connect remote on|off` commands.
 * [POS]: The command-line switch for one computer's remote control. Turning off goes through the relay and keeps the computer signed in; turning on is the link the next start makes, applied now when a server runs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthRelayWriteScope } from "@t3tools/contracts";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import { Command } from "effect/cli";
import * as CliError from "effect/cli/CliError";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { projectLocationFlags } from "../cli/config.ts";
import {
  headlessFlag,
  linkEnvironmentForConnect,
  requireConnectAllowed,
  runCloudCommand,
} from "../cli/connect.ts";
import { resolveHostCliHint } from "../cli/invocation.ts";
import * as RunningServer from "../cli/runningServer.ts";
import * as CliState from "../cloud/CliState.ts";
import * as CliTokenManager from "../cloud/CliTokenManager.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
} from "../cloud/config.ts";
import { relayUrlConfig } from "../cloud/publicConfig.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { readLiveServerRuntimeState } from "../serverRuntimeState.ts";
import {
  clearRemoteControlTurnOnRequest,
  closeRemoteControlLocally,
  isRemoteControlOn,
  remoteControlSetting,
} from "./remoteControl.ts";
import {
  hasRemoteControlOn,
  isRemoteControlOffForAccount,
  listAccountComputers,
  turnOffAccountRemoteControl,
} from "./remoteControlAccount.ts";

const fail = (message: string) =>
  Effect.fail(new CliError.UserError({ cause: "remote-control", userMessage: message }));

// Linking provisions the tunnel before the server answers.
const TURN_ON_TIMEOUT = Duration.minutes(3);

const readWish = Effect.gen(function* () {
  return {
    desired: yield* CliState.readCliDesiredCloudLink,
    mode: yield* CliState.readCliDesiredLinkMode,
  };
});

const readSetting = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const wish = yield* readWish;
  return remoteControlSetting({
    cliDesired: wish.desired,
    cliMode: wish.mode,
    managedTunnel: Option.isSome(yield* secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG)),
    revoked: Option.isSome(yield* secrets.get(CLOUD_LINK_REVOKED)),
  });
});

/** The account sign-in and what the relay needs to find this computer. `null` when not signed in. */
const readAccountRequest = Effect.gen(function* () {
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

const formatTunnelLimitReached = (
  computers: ReadonlyArray<string>,
  commands: { readonly off: string; readonly on: string },
) =>
  [
    "Remote control is still off. Your Bottega account already has as many computers with remote control on as it allows:",
    ...computers.map((label) => `  ${label}`),
    `Turn one off first: run \`${commands.off}\` on that computer, or use the Bottega app. Then run \`${commands.on}\` here again.`,
  ].join("\n");

const turnOn = Effect.fn("cli.connect.remote.on")(function* (flags: {
  readonly baseDir: Option.Option<string>;
  readonly headless: boolean;
}) {
  yield* requireConnectAllowed;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const config = yield* ServerConfig.ServerConfig;
  if ((yield* isRemoteControlOn(secrets)) && (yield* readSetting) === "on") {
    return yield* Console.log("Remote control is already on for this computer.");
  }

  const wishBefore = yield* readWish;
  const linked = yield* linkEnvironmentForConnect({ headless: flags.headless });
  // The user declined the relay client, and the link step said so.
  if (linked === null) return;

  const running = yield* readLiveServerRuntimeState(config.serverRuntimeStatePath);
  if (Option.isNone(running)) {
    return yield* Console.log(
      `✓ Remote control turns on when Bottega starts.\n\nNext\n  Start Bottega with \`${yield* resolveHostCliHint("serve", flags.baseDir)}\`.`,
    );
  }

  const synced = yield* RunningServer.serverClient(running.value.origin, [
    AuthRelayWriteScope,
  ]).pipe(
    Effect.flatMap((client) => client.connect.syncRemoteControl({ headers: {} })),
    Effect.timeout(TURN_ON_TIMEOUT),
    Effect.scoped,
    Effect.result,
  );
  if (Result.isSuccess(synced)) {
    return yield* synced.success.managedTunnelActive === true
      ? Console.log(
          "✓ Remote control is on. Your other devices can use this computer when they sign in to the same Bottega account.",
        )
      : fail(
          `Remote control did not turn on. Check with \`${yield* resolveHostCliHint("connect status", flags.baseDir)}\`.`,
        );
  }

  const failure = synced.failure;
  switch (failure._tag) {
    case "EnvironmentHttpBadRequestError":
    case "EnvironmentHttpUnauthorizedError":
    case "EnvironmentHttpForbiddenError":
    case "EnvironmentHttpConflictError":
    case "EnvironmentHttpInternalServerError":
    case "EnvironmentScopeRequiredError":
      break;
    default:
      // No answer says nothing about the link, so the wish stays for the server to finish.
      return yield* fail(
        `Bottega did not answer, so remote control may or may not be on. Check with \`${yield* resolveHostCliHint("connect status", flags.baseDir)}\`.`,
      );
  }

  // The link can succeed before a later step of the sync fails; the tunnel config shows it.
  if (yield* isRemoteControlOn(secrets)) {
    return yield* fail(
      `Remote control is on, but Bottega did not confirm that your other devices can reach this computer. Check with \`${yield* resolveHostCliHint("connect status", flags.baseDir)}\`.`,
    );
  }
  // Nothing was linked: the next start must not try again by itself.
  yield* CliState.setCliDesiredCloudLink(wishBefore.desired, wishBefore.mode);
  yield* clearRemoteControlTurnOnRequest(secrets);

  // The relay refuses a link over the account's limit with 403. The listing confirms it: at
  // the limit, at least one other computer has remote control on.
  if (failure._tag === "EnvironmentHttpForbiddenError") {
    const request = yield* readAccountRequest;
    const others =
      request === null
        ? []
        : (yield* listAccountComputers(request).pipe(Effect.orElseSucceed(() => []))).filter(
            (computer) =>
              hasRemoteControlOn(computer) && computer.environmentId !== request.environmentId,
          );
    if (others.length > 0) {
      return yield* fail(
        formatTunnelLimitReached(
          others.map(({ label }) => label),
          {
            // Typed on another computer, so not this machine's launcher path.
            off: "bottega connect remote off",
            on: yield* resolveHostCliHint("connect remote on", flags.baseDir),
          },
        ),
      );
    }
  }
  return yield* fail(`Remote control is still off. ${failure.message}`);
});

const turnOff = Effect.fn("cli.connect.remote.off")(function* (flags: {
  readonly baseDir: Option.Option<string>;
}) {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;
  const turnOnHint = yield* resolveHostCliHint("connect remote on", flags.baseDir);

  if (Option.isNone(yield* secrets.get(CLOUD_LINKED_USER_ID))) {
    // Nothing is linked yet. A turn-on that waits for the next start is withdrawn.
    const wish = yield* readWish;
    if (!wish.desired || wish.mode !== "managed") {
      return yield* Console.log("Remote control is already off for this computer.");
    }
    yield* CliState.setCliDesiredCloudLink(false);
    yield* clearRemoteControlTurnOnRequest(secrets);
    return yield* Console.log("✓ Remote control is off for this computer.");
  }

  const request = yield* readAccountRequest;
  if (request === null) {
    return yield* fail(
      `Sign in to turn remote control off: run \`${yield* resolveHostCliHint("connect login", flags.baseDir)}\`, then run this command again. You can also turn it off from the Bottega app.`,
    );
  }
  const answer = yield* turnOffAccountRemoteControl(request).pipe(
    // `false` is also the answer for a computer the account does not hold.
    Effect.flatMap((turnedOff) =>
      turnedOff ? Effect.succeed(true) : isRemoteControlOffForAccount(request),
    ),
    Effect.result,
  );
  if (Result.isFailure(answer)) {
    return yield* fail(`Remote control was not changed. ${answer.failure.message}`);
  }
  if (!answer.success) {
    return yield* fail(
      `Remote control was not changed: the Bottega account signed in here does not have this computer. Sign in with the account that has it (\`${yield* resolveHostCliHint("connect login", flags.baseDir)}\`), or turn it off from the Bottega app.`,
    );
  }

  // The relay holds the decision now. The stored wish follows it first: a turn-on that still
  // waits must not be applied by the sync below, and the next start must stay off.
  const wish = yield* readWish;
  if (wish.desired && wish.mode === "managed") {
    yield* CliState.setCliDesiredCloudLink(true, "publish_only");
  }
  yield* clearRemoteControlTurnOnRequest(secrets);

  // A running server reads the relay and stops its tunnel; with no server, the same local
  // state is written here.
  const converged = yield* RunningServer.changeState({
    scopes: [AuthRelayWriteScope],
    viaServer: (client) => client.connect.syncRemoteControl({ headers: {} }),
    locally: closeRemoteControlLocally({
      secrets,
      stopTunnel: Effect.void,
      revokeConnectAccess: environmentAuth.revokeConnectAccess(),
    }).pipe(Effect.as(null)),
  }).pipe(Effect.result);

  if (Result.isFailure(converged)) {
    return yield* fail(
      `Remote control is off for your Bottega account, but Bottega on this computer did not confirm it. Restart Bottega to finish: \`${yield* resolveHostCliHint("service restart", flags.baseDir)}\` for the background service, or stop the server and start it again.`,
    );
  }
  yield* Console.log(
    `✓ Remote control is off for this computer. It stays signed in to your Bottega account.\n\nTurn it on again with \`${turnOnHint}\`.`,
  );
});

const remoteOnCommand = Command.make("on", {
  ...projectLocationFlags,
  headless: headlessFlag,
}).pipe(
  Command.withDescription(
    "Turn remote control on for this computer, so your other devices can use it.",
  ),
  Command.withHandler((flags) => runCloudCommand(flags, turnOn(flags), { quietLogs: true })),
);

const remoteOffCommand = Command.make("off", {
  ...projectLocationFlags,
}).pipe(
  Command.withDescription(
    "Turn remote control off for this computer. It stays signed in to your Bottega account.",
  ),
  Command.withHandler(
    Effect.fn("cli.connect.remote.off.run")(function* (flags) {
      // The change takes the server ownership lock when no server runs, which starts a process.
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      return yield* runCloudCommand(
        flags,
        turnOff(flags).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        ),
        { quietLogs: true },
      );
    }),
  ),
);

export const connectRemoteCommand = Command.make("remote").pipe(
  Command.withDescription("Turn this computer's remote control on or off."),
  Command.withSubcommands([remoteOnCommand, remoteOffCommand]),
);
