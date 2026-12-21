/**
 * [INPUT]: The CLI's stored sign-in and link wish, the relay's account requests, the running server's turn-on and sync endpoints, and the relay client and sign-in checks of `bottega connect link`.
 * [OUTPUT]: The `bottega connect remote on|off` commands.
 * [POS]: The command-line switch for one computer's remote control. Turning on is a link the running server makes now; turning off goes through the relay, keeps the computer signed in, and reports success only when the tunnel is gone.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthRelayConfigureScope, AuthRelayWriteScope } from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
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
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import { relayUrlConfig } from "../cloud/publicConfig.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { readLiveServerRuntimeState } from "../serverRuntimeState.ts";
import {
  closeRemoteControlLocally,
  isRemoteControlOn,
  remoteControlSetting,
} from "./remoteControl.ts";
import {
  hasRemoteControlOn,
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

const notChanged = (reason: string) => fail(`Remote control was not changed. ${reason}`);

// No command only signs the command line out: `connect logout` also unlinks this computer,
// and `connect login` keeps a sign-in that is still valid. So the message names no command.
const notThisAccount = fail(
  "Remote control was not changed: the Bottega account signed in here does not have this computer. Use the Bottega app to change it, or sign the command line in with the account that has this computer.",
);

const formatTunnelLimitReached = (computers: ReadonlyArray<string>, onCommand: string) =>
  [
    "Remote control is still off. Your Bottega account already has as many computers with remote control on as it allows:",
    ...computers.map((label) => `  ${label}`),
    // Typed on another computer, so not this machine's launcher path.
    `Turn one off first: run \`bottega connect remote off\` on that computer, or use the Bottega app. Then run \`${onCommand}\` here again.`,
  ].join("\n");

const turnOn = Effect.fn("cli.connect.remote.on")(function* (flags: {
  readonly baseDir: Option.Option<string>;
  readonly headless: boolean;
}) {
  yield* requireConnectAllowed;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const config = yield* ServerConfig.ServerConfig;
  const onCommand = yield* resolveHostCliHint("connect remote on", flags.baseDir);
  if ((yield* isRemoteControlOn(secrets)) && (yield* readSetting) === "on") {
    return yield* Console.log("Remote control is already on for this computer.");
  }
  // The running server makes the link. Without one, nothing is stored for a later start.
  const running = yield* readLiveServerRuntimeState(config.serverRuntimeStatePath);
  if (Option.isNone(running)) {
    return yield* fail(
      `Bottega is not running on this computer. Start it (\`${yield* resolveHostCliHint("serve", flags.baseDir)}\`), then run \`${onCommand}\` again.`,
    );
  }

  const prepared = yield* linkEnvironmentForConnect({
    headless: flags.headless,
    prepareOnly: true,
  });
  // The user declined the relay client, and the link step said so.
  if (prepared === null) return;
  const loginCommand = yield* resolveHostCliHint("connect login", flags.baseDir);
  const request = yield* readAccountRequest;
  if (request === null) {
    return yield* fail(`Sign in first: run \`${loginCommand}\`, then run \`${onCommand}\` again.`);
  }
  const readComputers = listAccountComputers(request);

  // A link made with another account's sign-in replaces this computer's link at the relay
  // before the server can refuse it. The listing shows which account holds the computer.
  let computers: ReadonlyArray<RelayClientEnvironmentRecord> | null = null;
  if (Option.isSome(yield* secrets.get(CLOUD_LINKED_USER_ID))) {
    const listed = yield* readComputers.pipe(Effect.result);
    if (Result.isFailure(listed)) return yield* notChanged(listed.failure.message);
    computers = listed.success;
    if (!computers.some(({ environmentId }) => environmentId === request.environmentId)) {
      return yield* notThisAccount;
    }
  }

  const answer = yield* RunningServer.serverClient(running.value.origin, [
    AuthRelayConfigureScope,
  ]).pipe(
    Effect.flatMap((client) => client.connect.turnOnRemoteControl({ headers: {} })),
    Effect.timeout(TURN_ON_TIMEOUT),
    Effect.scoped,
    Effect.result,
  );
  if (Result.isFailure(answer)) {
    const failure = answer.failure;
    switch (failure._tag) {
      case "EnvironmentHttpBadRequestError":
      case "EnvironmentHttpUnauthorizedError":
      case "EnvironmentHttpForbiddenError":
      case "EnvironmentHttpConflictError":
      case "EnvironmentHttpInternalServerError":
      case "EnvironmentCloudEndpointUnavailableError":
      case "EnvironmentScopeRequiredError":
        return yield* fail(`Remote control is still off. ${failure.message}`);
      default:
        return yield* fail(
          `Bottega did not answer, so remote control may or may not be on. Check with \`${yield* resolveHostCliHint("connect status", flags.baseDir)}\`.`,
        );
    }
  }
  if (answer.success.status === "connector_not_started") {
    return yield* fail(
      "Remote control is on for your Bottega account, but the connection helper did not start on this computer. Restart Bottega to finish.",
    );
  }
  if (answer.success.status === "tunnel_limit") {
    const others = (
      computers ?? (yield* readComputers.pipe(Effect.orElseSucceed(() => [])))
    ).filter(
      (computer) =>
        hasRemoteControlOn(computer) && computer.environmentId !== request.environmentId,
    );
    return yield* fail(
      formatTunnelLimitReached(
        others.map(({ label }) => label),
        onCommand,
      ),
    );
  }
  yield* Console.log(
    "✓ Remote control is on. Your other devices can use this computer when they sign in to the same Bottega account.",
  );
});

const turnOff = Effect.fn("cli.connect.remote.off")(function* (flags: {
  readonly baseDir: Option.Option<string>;
}) {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;
  const alreadyOff = Console.log("Remote control is already off for this computer.");
  const settingUp = fail(
    "Remote control is still being set up on this computer. Try again in a moment.",
  );
  const readLinked = secrets.get(CLOUD_LINKED_USER_ID).pipe(Effect.map(Option.isSome));
  const readCredential = secrets
    .get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET)
    .pipe(Effect.map(Option.map((bytes) => new TextDecoder().decode(bytes))));
  const wish = yield* readWish;
  const wantsTunnel = wish.desired && wish.mode === "managed";
  const linked = yield* readLinked;
  const onHere = wantsTunnel || (yield* isRemoteControlOn(secrets));
  // The link this command turns off. A link made later holds another credential.
  const credential = yield* readCredential;

  // No link here and none with a tunnel at the relay: nothing is on. A wish without a
  // tunnel, such as `connect link --publish-only` leaves, stays as it is. A "managed" wish
  // waits for a first link: a running server is making it; with no server, the wish is
  // withdrawn under the lock that keeps one from starting.
  const withdrawPendingWish = Effect.gen(function* () {
    if (!wantsTunnel) return yield* alreadyOff;
    const firstLink = yield* RunningServer.changeState({
      scopes: [AuthRelayWriteScope],
      viaServer: () => Effect.succeed("in-progress" as const),
      locally: Effect.gen(function* () {
        if (yield* readLinked) return "in-progress" as const;
        yield* CliState.setCliDesiredCloudLink(false);
        return "cancelled" as const;
      }),
    });
    return yield* firstLink === "in-progress"
      ? settingUp
      : Console.log("✓ Remote control will stay off for this computer.");
  });

  const request = yield* readAccountRequest;
  if (request === null) {
    // Nobody can be asked, so the stored state is all there is.
    if (!linked) return yield* withdrawPendingWish;
    if (!onHere) return yield* alreadyOff;
    return yield* fail(
      `Sign in to turn remote control off: run \`${yield* resolveHostCliHint("connect login", flags.baseDir)}\`, then run this command again. You can also turn it off from the Bottega app.`,
    );
  }
  // The relay's listing decides, not what this computer stores. A wish changed while it was
  // stopped, or a link `connect link` dropped for its revoked mark, says nothing about the
  // tunnel link the relay still holds.
  const readHeld = listAccountComputers(request).pipe(
    Effect.map((computers) => {
      const listed = computers.find(({ environmentId }) => environmentId === request.environmentId);
      if (listed === undefined) return "not-listed" as const;
      return hasRemoteControlOn(listed) ? ("tunnel" as const) : ("no-tunnel" as const);
    }),
  );
  const held = yield* readHeld.pipe(Effect.result);
  if (Result.isFailure(held)) return yield* notChanged(held.failure.message);
  if (held.success !== "tunnel") {
    if (!linked) return yield* withdrawPendingWish;
    if (!onHere) return yield* alreadyOff;
    if (held.success === "not-listed") return yield* notThisAccount;
  } else {
    // The stored state changes only on evidence that the relay holds this computer as off:
    // its own answer, or the listing. `false` means the relay changed nothing: a turn-on is
    // in progress, or another device turned it off in between.
    const turnedOff = yield* turnOffAccountRemoteControl(request).pipe(
      Effect.flatMap((changed) =>
        changed ? Effect.succeed(true) : Effect.map(readHeld, (again) => again !== "tunnel"),
      ),
      Effect.result,
    );
    if (Result.isFailure(turnedOff)) return yield* notChanged(turnedOff.failure.message);
    if (!turnedOff.success) return yield* settingUp;
  }

  // The tunnel must be gone before this reports success. A running server rewrites its own
  // wish under its lock, so nothing is written here after it answers: a later write could
  // overwrite a turn-on. With no server, the off state is written under the lock that keeps
  // one from starting, and only for the link that was turned off.
  const closed = yield* RunningServer.changeState({
    scopes: [AuthRelayWriteScope],
    viaServer: (client) =>
      client.connect
        .syncRemoteControl({ headers: {} })
        .pipe(
          Effect.map((state) =>
            state.managedTunnelActive === false ? ("closed" as const) : ("active" as const),
          ),
        ),
    locally: Effect.gen(function* () {
      if (!Equal.equals(yield* readCredential, credential)) return "replaced" as const;
      yield* closeRemoteControlLocally({
        secrets,
        stopTunnel: Effect.void,
        revokeConnectAccess: environmentAuth.revokeConnectAccess(),
      });
      return "closed" as const;
    }),
  }).pipe(Effect.result);
  if (Result.isSuccess(closed) && closed.success === "replaced") {
    return yield* fail(
      `Remote control was turned on again on this computer while this command ran. Check with \`${yield* resolveHostCliHint("connect status", flags.baseDir)}\`.`,
    );
  }
  if (Result.isFailure(closed) || closed.success === "active") {
    return yield* fail(
      `Remote control is off for your Bottega account, but Bottega on this computer did not confirm it. Restart Bottega to finish: \`${yield* resolveHostCliHint("service restart", flags.baseDir)}\` for the background service, or stop the server and start it again.`,
    );
  }
  yield* Console.log(
    `✓ Remote control is off for this computer. It stays signed in to your Bottega account.\n\nTurn it on again with \`${yield* resolveHostCliHint("connect remote on", flags.baseDir)}\`.`,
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
