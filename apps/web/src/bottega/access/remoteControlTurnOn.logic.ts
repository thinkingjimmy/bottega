/**
 * [INPUT]: What a "turn remote control on" control knows before it sends anything (the sign-in of now, the computer's own state, whether its server knows plans, the account's plan as the relay last answered it, whether the account reads full), the two ways to turn on (the ordinary link, and a paused computer's own request for its tunnel), and what each answers.
 * [OUTPUT]: runRemoteControlTurnOn: one turn-on from the click to its outcome (turning on, offer the switch from another computer, refused for the ended plan, failed, or abandoned because the sign-in changed), and turnOnOutcomeOf for a link made outside it. linkRemoteControlOn: the ordinary link with the relay's two plan refusals as answers. resumeAnswerAsLink and linkRefusedByEndedPlan read a paused computer's answer and the relay's refusal. refusalShown: whether a refusal of an earlier turn-on still stands, given the plan the client had then and the plan it has now.
 * [POS]: Pure decisions of the one turn-on flow (useRemoteControlTurnOn.ts). An ended plan is an answer for the control to show, not an error; the relay's refusal of the link is the truth, and the plan read before it only saves the request.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isConnectPlanPaused } from "@t3tools/client-runtime/bottega/connect-plan";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import type {
  EnvironmentRemoteControlTurnOnResult,
  RelayClientPlanResponse,
} from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";

/**
 * How a turn-on ended. "account-full": the relay refused the link for the account's limit.
 * "paused": the account's plan refuses the computer, so it stays paused or stays off.
 */
export type RemoteControlTurnOnLink = "linked" | "account-full" | "paused" | "failed";

/** "abandoned": the sign-in changed under the turn-on, so nothing of it is shown. */
export type RemoteControlTurnOnOutcome =
  | "turning-on"
  | "offer-switch"
  | "refused-by-plan"
  | "failed"
  | "abandoned";

/**
 * What a paused computer answered to a turn-on. Null: it gave no answer. Only "on" and
 * "paused" come from a paused computer; any other answer means that its state moved under
 * the request, and the control reads it again.
 */
export function resumeAnswerAsLink(
  answer: EnvironmentRemoteControlTurnOnResult | null,
): RemoteControlTurnOnLink {
  if (answer?.status === "on") return "linked";
  return answer?.status === "paused" ? "paused" : "failed";
}

const isRelayRequestFailed = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);

/** True when the relay refused a link because the account's plan has ended. */
export function linkRefusedByEndedPlan(cause: unknown): boolean {
  for (let current = cause, depth = 0; current instanceof Error && depth < 4; depth += 1) {
    if (isRelayRequestFailed(current)) {
      return current.relayError?._tag === "RelayPlanExpiredError";
    }
    current = current.cause;
  }
  return false;
}

/**
 * The ordinary link of a turn-on. The relay's refusals for the account's plan are answers:
 * a full account is offered a switch, and an ended plan is said where the user asked.
 * `reconcile` is `reconcileCloudState` of the computer's link controller.
 */
export async function linkRemoteControlOn(
  reconcile: (
    desired: { readonly managedTunnel: boolean; readonly publish: boolean },
    options: {
      readonly awaitRelayListing?: boolean;
      readonly onAccountFull: () => void;
      readonly onPlanEnded: () => void;
    },
  ) => Promise<boolean>,
  publish: boolean,
  options: { readonly awaitRelayListing?: boolean } = {},
): Promise<RemoteControlTurnOnLink> {
  let refusal: "account-full" | "paused" | null = null;
  const linked = await reconcile(
    { managedTunnel: true, publish },
    {
      ...options,
      onAccountFull: () => {
        refusal = "account-full";
      },
      onPlanEnded: () => {
        refusal = "paused";
      },
    },
  );
  return linked ? "linked" : (refusal ?? "failed");
}

/** What the control does with the end of a turn-on that still belongs to its sign-in. */
export function turnOnOutcomeOf(
  link: RemoteControlTurnOnLink,
): Exclude<RemoteControlTurnOnOutcome, "abandoned"> {
  switch (link) {
    case "linked":
      return "turning-on";
    case "account-full":
      return "offer-switch";
    case "paused":
      return "refused-by-plan";
    case "failed":
      return "failed";
  }
}

/** The relay's answer says that the account's plan has ended. */
export function planAnswerReadsEnded(plan: RelayClientPlanResponse | null): boolean {
  return plan?.billing === "on" && isConnectPlanPaused(plan);
}

/**
 * Whether the control still says that the plan refused its last turn-on. The refusal belongs
 * to the sign-in that asked. It stands while the store's plan is the one that was captured
 * with it (a read with equal content, or a failed one, keeps that object), and while no plan
 * was read at all; a newer answer clears it, unless that answer says "ended" too.
 */
export function refusalShown(input: {
  /** What the turn-on left: its sign-in, and the plan the store had before it read again. */
  readonly refusal: {
    readonly session: unknown;
    readonly plan: RelayClientPlanResponse | null;
  } | null;
  /** The sign-in of now. */
  readonly session: unknown;
  /** The store's plan of now. */
  readonly plan: RelayClientPlanResponse | null;
}): boolean {
  if (input.refusal === null || input.refusal.session !== input.session) return false;
  if (input.plan === null || input.plan === input.refusal.plan) return true;
  return planAnswerReadsEnded(input.plan);
}

export interface RemoteControlTurnOnPorts {
  /** The sign-in of now: the same value for as long as that sign-in lasts. */
  readonly session: () => unknown;
  /** The computer says that the account's plan paused it. */
  readonly paused: boolean;
  /** The computer's server reports its state. Only then is the plan read before a link. */
  readonly hostKnowsPlans: boolean;
  /** The relay's last answer in this client says that the account's plan has ended. */
  readonly planReadsEnded: () => boolean;
  /** Asks the relay now. True when the plan has ended; false also when it gave no answer. */
  readonly planEndedNow: () => Promise<boolean>;
  /** The account's listing says that every place is taken. */
  readonly accountReadsFull: boolean;
  /** A paused computer asks for its tunnel itself. */
  readonly resume: () => Promise<RemoteControlTurnOnLink>;
  /** The ordinary link. */
  readonly link: () => Promise<RemoteControlTurnOnLink>;
}

/**
 * One turn-on. A paused computer asks for its tunnel itself; any other computer links, and
 * the relay decides. The turn-on belongs to the sign-in that started it: after each wait a
 * changed sign-in ends it without an outcome.
 */
export async function runRemoteControlTurnOn(
  ports: RemoteControlTurnOnPorts,
): Promise<RemoteControlTurnOnOutcome> {
  const session = ports.session();
  const abandoned = () => ports.session() !== session;
  let link: RemoteControlTurnOnLink;
  if (ports.paused) {
    // It is on for the account already, whatever the plan and the account's count read here.
    link = await ports.resume();
  } else {
    // The plan read only saves a link that the relay would refuse. It is asked again only
    // when its last answer said "ended", and only for a server that knows plans.
    if (ports.hostKnowsPlans && ports.planReadsEnded()) {
      const ended = await ports.planEndedNow();
      if (abandoned()) return "abandoned";
      // An account without a plan has no place to switch to either.
      if (ended) return "refused-by-plan";
    }
    // The link would be refused: the user is asked first, and nothing is sent until then.
    if (ports.accountReadsFull) return "offer-switch";
    link = await ports.link();
  }
  return abandoned() ? "abandoned" : turnOnOutcomeOf(link);
}
