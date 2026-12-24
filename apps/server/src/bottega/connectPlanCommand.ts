/**
 * [INPUT]: The CLI's stored sign-in, the relay's plan requests for an account, the running server's plan check, and what this computer stores about its link.
 * [OUTPUT]: The `bottega connect buy [basic|pro|upgrade]` command.
 * [POS]: How a computer without a window buys a plan: the command prints a link to the checkout that any browser on any device can open, and tells the running server to ask for its tunnel soon. It prints no price.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthRelayWriteScope } from "@t3tools/contracts/auth";
import type { BillingOffer } from "@t3tools/contracts/bottega";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as CliError from "effect/cli/CliError";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { projectLocationFlags } from "../cli/config.ts";
import { requireConnectAllowed, runCloudCommand } from "../cli/connect.ts";
import { resolveHostCliHint } from "../cli/invocation.ts";
import * as RunningServer from "../cli/runningServer.ts";
import { CLOUD_LINKED_USER_ID } from "../cloud/config.ts";
import * as ServerConfig from "../config.ts";
import { readLiveServerRuntimeState } from "../serverRuntimeState.ts";
import { createAccountPurchaseLink, readAccountPlan } from "./connectPlanAccount.ts";
import { isRemoteControlPaused } from "./remoteControl.ts";
import { readAccountRequest } from "./remoteControlAccount.ts";

const fail = (message: string) =>
  Effect.fail(new CliError.UserError({ cause: "connect-plan", userMessage: message }));

const NOT_AVAILABLE = "Bottega Connect plans are not available yet.";
// The server answers once the relay answered it, or after a moment when the tunnel is on its way.
const PLAN_CHECK_TIMEOUT = Duration.seconds(20);

/** What the user types, and what the relay calls it. */
const OFFERS = [
  ["basic", "basic"],
  ["pro", "pro"],
  ["upgrade", "upgrade-pro"],
] as const satisfies ReadonlyArray<readonly [string, BillingOffer]>;
const offerWord = (offer: BillingOffer) => OFFERS.find(([, name]) => name === offer)?.[0] ?? offer;

const buy = Effect.fn("cli.connect.buy")(function* (flags: {
  readonly baseDir: Option.Option<string>;
  readonly offer: Option.Option<BillingOffer>;
}) {
  yield* requireConnectAllowed;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const config = yield* ServerConfig.ServerConfig;
  const buyCommand = yield* resolveHostCliHint("connect buy", flags.baseDir);
  const account = yield* readAccountRequest;
  if (account === null) {
    return yield* fail(
      `Sign in first: run \`${yield* resolveHostCliHint("connect login", flags.baseDir)}\`, then run \`${buyCommand}\` again.`,
    );
  }
  const notReached = (cause: { readonly message: string }) =>
    fail(`Could not reach Bottega Connect, so no link was made. ${cause.message}`);

  // The plan is read in every case: the link names the version the user saw, so it cannot
  // open a second checkout after the payment, and without a word the plan decides the offer.
  const plan = yield* readAccountPlan(account).pipe(Effect.result);
  if (Result.isFailure(plan)) return yield* notReached(plan.failure);
  if (plan.success.billing === "off") return yield* Console.log(NOT_AVAILABLE);
  let offer = Option.getOrNull(flags.offer);
  if (offer === null) {
    const [only, ...others] = plan.success.offers;
    if (only === undefined) {
      return yield* Console.log("There is nothing to buy for your Bottega account now.");
    }
    if (others.length > 0) {
      const choices = yield* Effect.forEach(plan.success.offers, ({ offer: name, name: label }) =>
        Effect.map(
          resolveHostCliHint(`connect buy ${offerWord(name)}`, flags.baseDir),
          (command) => `  ${label}: ${command}`,
        ),
      );
      return yield* fail(["Say which plan to buy:", ...choices].join("\n"));
    }
    offer = only.offer;
  }

  // The purchase names this computer, so the relay tells it to ask for its tunnel soon.
  const linked = Option.isSome(yield* secrets.get(CLOUD_LINKED_USER_ID));
  const link = yield* createAccountPurchaseLink({
    ...account,
    payload: {
      offer,
      locale: "en",
      ...(linked ? { environmentId: account.environmentId } : {}),
      seenVersion: plan.success.version,
    },
  }).pipe(Effect.result);
  if (Result.isFailure(link)) {
    switch (link.failure._tag) {
      case "RelayBillingOffError":
        return yield* Console.log(NOT_AVAILABLE);
      case "RelayPlanComputerNotFoundError":
        return yield* fail(
          "No link was made: the Bottega account signed in here does not have this computer. Sign the command line in with the account that has this computer, or buy the plan in the Bottega app.",
        );
      default:
        return yield* notReached(link.failure);
    }
  }
  yield* Console.log(
    `Open this link in any browser to pay. It is valid for 10 minutes.\n\n  ${link.success.url}`,
  );

  // The running server asks the relay now. For the next half hour the relay tells this
  // computer to ask often, so a paused computer comes back soon after the payment. A server
  // that does not answer asks at its own next time.
  const running = yield* readLiveServerRuntimeState(config.serverRuntimeStatePath);
  if (Option.isSome(running)) {
    yield* RunningServer.serverClient(running.value.origin, [AuthRelayWriteScope]).pipe(
      Effect.flatMap((client) => client.connect.checkPlan({ headers: {} })),
      Effect.timeout(PLAN_CHECK_TIMEOUT),
      Effect.scoped,
      Effect.ignore,
    );
  }
  if (!(yield* isRemoteControlPaused(secrets))) return;
  yield* Console.log(
    Option.isSome(running)
      ? "\nRemote control is paused for this computer. It turns on again by itself after you pay."
      : `\nRemote control is paused for this computer. Start Bottega here (\`${yield* resolveHostCliHint("serve", flags.baseDir)}\`), and remote control turns on again by itself after you pay.`,
  );
});

export const connectBuyCommand = Command.make("buy", {
  ...projectLocationFlags,
  offer: Argument.ChoiceWithValue("plan", OFFERS).pipe(
    Argument.withDescription(
      "basic, pro, or upgrade (from Basic to Pro). Default: the one plan your account can buy now.",
    ),
    Argument.optional,
  ),
}).pipe(
  Command.withDescription(
    "Print a link to buy a Bottega Connect plan. Open it in a browser on any device.",
  ),
  Command.withHandler((flags) => runCloudCommand(flags, buy(flags), { quietLogs: true })),
);
