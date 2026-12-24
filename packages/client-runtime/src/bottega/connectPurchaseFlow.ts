/**
 * [INPUT]: What a purchase needs of the world, as ports: the sign-in of now, a fresh reading of the account's plan and of its computers, whether the relay bills and whether a payment waits, the relay's link requests, and a place where the user is told why a purchase stopped. Each call brings what the screen knows: this computer, a way to take a page of the system browser, and the account's two ways to turn a computer off.
 * [OUTPUT]: createConnectPurchaseFlow: the one owner of a purchase from the click to the open checkout. It takes the browser page inside every click that can end in a checkout, reads the plan and the computers again, checks that the offer the user clicked is still the plan's, asks which computer to keep when Basic has more than one on, turns the others off and goes on only when the relay confirmed each turn-off, asks for the link, says that the link was made, and opens it. Before each step it checks that the sign-in is the one that started it, that the relay still bills and that no payment began to wait. It remembers the computers it turned off and names them when the purchase stops after that.
 * [POS]: Bottega Connect billing: every Buy, Renew and Upgrade of a client goes through this flow, so one purchase runs at a time and none starts while a payment waits.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  BillingOffer,
  BillingOfferView,
  RelayPlanComputer,
  RelayPlanOrdersLinkRequest,
  RelayPlanPurchaseLinkRequest,
} from "@t3tools/contracts/bottega";

import {
  type ConnectPlan,
  findPlanOffer,
  type KeepComputerStep,
  resolveKeepComputerStep,
} from "./connectPlan.ts";

/** A place in the system browser that was taken inside a click. */
export interface PlanPage {
  /** Rejects when the address is not a web address or the browser refused it. */
  readonly open: (url: string) => Promise<void>;
  /** The address did not arrive: nothing stays open. */
  readonly cancel: () => void;
}

/**
 * One sign-in. A sign-out and a sign-in make a new one, also for the same account, so a
 * purchase is compared by this object and not by the account's id.
 */
export interface PurchaseSession {
  readonly accountId: string;
}

/**
 * What a turn-off did, as the one fact a purchase reads: true when the relay confirmed that
 * the computer is off there, false when it was not asked, absent when its answer was lost.
 * A computer that is off only by its own word still counts in the plan.
 */
export interface PurchaseTurnOffResult {
  readonly relayTurnedOff?: boolean | undefined;
}

/** What the screen that starts a purchase knows. */
export interface PurchaseSurroundings {
  /** This computer; null where the app has none. */
  readonly thisEnvironmentId: EnvironmentId | null;
  /** The app's language, for the checkout page. */
  readonly locale: string;
  /** Takes a page of the system browser. Called inside the click. Null when the browser refused. */
  readonly reservePage: () => PlanPage | null;
  /** The account's own turn-off: this computer also stops serving its devices. */
  readonly turnOffThisComputer: () => Promise<PurchaseTurnOffResult>;
  readonly turnOffOtherComputer: (environmentId: EnvironmentId) => Promise<PurchaseTurnOffResult>;
}

/** Why a purchase stopped, for the one message the user gets. */
export type PurchaseFlowReport =
  /** The browser refused the page. Nothing was asked or turned off. */
  | { readonly kind: "pop-up-blocked" }
  /** The relay gave no plan to go by. Nothing was turned off. */
  | { readonly kind: "plan-failed" }
  /**
   * The plan of now is not what the user agreed to: the offer is gone or has another price,
   * or the keep step would do more than it said. Nothing was turned off.
   */
  | { readonly kind: "plan-changed" }
  /** The link or the page failed. Nothing was turned off. */
  | { readonly kind: "page-failed" }
  /**
   * The purchase stopped after a turn-off. `computers` are off and stay off. `maybeOff` are
   * computers whose turn-off failed while nobody could say what the relay did.
   */
  | {
      readonly kind: "computers-off";
      readonly computers: ReadonlyArray<string>;
      readonly maybeOff: ReadonlyArray<string>;
    };

export interface ConnectPurchaseFlowState {
  /** The account the rest belongs to. */
  readonly accountId: string | null;
  /** The page that is being opened, for the button that shows progress. */
  readonly opening: BillingOffer | "orders" | null;
  /** The choice the purchase of Basic waits for. */
  readonly keepStep: KeepComputerStep | null;
  /** The computer whose turn-off failed while nothing was turned off. */
  readonly failedComputer: string | null;
}

export interface ConnectPurchaseFlowPorts {
  /** The sign-in of now, or null. The same object for as long as that sign-in lasts. */
  readonly session: () => PurchaseSession | null;
  /** The plan as the screens last read it: what the user saw when they clicked. */
  readonly plan: () => ConnectPlan | null;
  /** Reads the plan again. Null when the relay gave no plan: an older answer is not one. */
  readonly readPlan: () => Promise<ConnectPlan | null>;
  /** Reads the account's computers again. Null when the relay gave no listing. */
  readonly readAccountComputers: () => Promise<ReadonlyArray<EnvironmentId> | null>;
  /** The relay said that it does not bill: nothing is bought. */
  readonly billingOff: () => boolean;
  /** A payment is being confirmed or checked: nothing more is bought. */
  readonly paymentWaits: () => boolean;
  readonly createPurchaseLink: (payload: RelayPlanPurchaseLinkRequest) => Promise<string | null>;
  readonly createOrdersLink: (payload: RelayPlanOrdersLinkRequest) => Promise<string | null>;
  /** The relay made the purchase link: from now on it answers this computer sooner. */
  readonly purchaseLinkCreated?: () => void;
  /** The checkout is open in the browser. */
  readonly checkoutOpened: () => void;
  readonly report: (report: PurchaseFlowReport) => void;
}

export interface ConnectPurchaseFlow {
  readonly getState: () => ConnectPurchaseFlowState;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Call inside the click on Buy, Renew or Upgrade. Resolves true when the checkout was
   * opened. Basic with more than one computer on stops at the keep step instead.
   */
  readonly buy: (offer: BillingOffer, surroundings: PurchaseSurroundings) => Promise<boolean>;
  /** Call inside the click that confirms the keep step. Resolves true when the checkout was opened. */
  readonly keep: (
    keepEnvironmentId: EnvironmentId,
    surroundings: PurchaseSurroundings,
  ) => Promise<boolean>;
  /** Leaves the keep step without a purchase. */
  readonly leaveKeepStep: () => void;
  /** Call inside the click. Opens the account's orders and receipts. */
  readonly openOrders: (
    surroundings: Pick<PurchaseSurroundings, "locale" | "reservePage">,
  ) => Promise<void>;
  /** A sign-in or a sign-out happened: a choice of the last sign-in does not stay. */
  readonly accountChanged: () => void;
}

const idle = (accountId: string | null): ConnectPurchaseFlowState => ({
  accountId,
  opening: null,
  keepStep: null,
  failedComputer: null,
});

const sameOffer = (shown: BillingOfferView | null, now: BillingOfferView | null) =>
  shown !== null &&
  now !== null &&
  shown.amountMinor === now.amountMinor &&
  shown.currency === now.currency;

/**
 * True when confirming the step the user saw would do more than it said: turn computers
 * off now where it said that nothing changes before the new year, or turn off a computer
 * that was not in its list.
 */
const promisedLess = (shown: KeepComputerStep, now: KeepComputerStep) =>
  (now.turnOffOthersNow && !shown.turnOffOthersNow) ||
  now.choices.some(
    (computer) => !shown.choices.some((seen) => seen.environmentId === computer.environmentId),
  );

export function createConnectPurchaseFlow(ports: ConnectPurchaseFlowPorts): ConnectPurchaseFlow {
  let state = idle(null);
  let session: PurchaseSession | null = null;
  /** The offer of Basic as the user saw it when the keep step began, with the version of the plan the step was made from. */
  let keepShown: {
    readonly offer: BillingOfferView | null;
    readonly version: number;
  } | null = null;
  const listeners = new Set<() => void>();

  const show = (patch: Partial<ConnectPurchaseFlowState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  /** Brings the state to the sign-in of now. That sign-in, or null when nobody is signed in. */
  const sync = (): PurchaseSession | null => {
    const now = ports.session();
    if (now !== session) {
      session = now;
      keepShown = null;
      state = idle(now?.accountId ?? null);
      for (const listener of listeners) listener();
    }
    return now;
  };

  /** One purchase runs at a time, and none starts without billing or while a payment waits. */
  const mayStart = (): PurchaseSession | null => {
    const now = sync();
    return now !== null && state.opening === null && !ports.billingOff() && !ports.paymentWaits()
      ? now
      : null;
  };

  /** Takes the page inside the click. Null, with the message, when the browser refused. */
  const takePage = (surroundings: Pick<PurchaseSurroundings, "reservePage">) => {
    const page = surroundings.reservePage();
    if (page === null) ports.report({ kind: "pop-up-blocked" });
    return page;
  };

  /**
   * One purchase from the taken page to the open checkout. `keep` is the answer of the keep
   * step with the step as the user saw it; without it the purchase stops at that step when
   * the plan of now needs one.
   */
  const run = async (input: {
    readonly session: PurchaseSession;
    readonly offer: BillingOffer;
    /** The offer as the screen showed it when the user clicked. */
    readonly shown: BillingOfferView | null;
    /** The version of the plan the screen showed. Null when it showed none: nothing matches then. */
    readonly seenVersion: number | null;
    readonly page: PlanPage;
    readonly surroundings: PurchaseSurroundings;
    readonly keep: {
      readonly environmentId: EnvironmentId;
      readonly step: KeepComputerStep;
    } | null;
  }): Promise<boolean> => {
    const { offer, page, surroundings } = input;
    /** The computers the relay took remote control from. */
    const turnedOff: Array<RelayPlanComputer> = [];
    /** The computers whose turn-off failed while nobody could say what the relay did. */
    let maybeOff: Array<RelayPlanComputer> = [];
    const sameSession = () => ports.session() === input.session;
    /**
     * The purchase is still the one that was started: the same sign-in, a relay that still
     * bills, and no payment of the account that began to wait meanwhile.
     */
    const still = () => sameSession() && !ports.billingOff() && !ports.paymentWaits();
    /** The plan the screens show moved from the one the user agreed to. */
    const planMoved = () => ports.plan()?.version !== input.seenVersion;
    const keepStepOf = (plan: ConnectPlan) =>
      resolveKeepComputerStep({ offer, plan, thisEnvironmentId: surroundings.thisEnvironmentId });

    /**
     * Every exit without a checkout. The page is closed, the computers that are off are named
     * once, and `keepStep` is what the dialog shows next: by default what it showed.
     */
    const stop = async (
      end: {
        readonly report?: "plan-failed" | "plan-changed" | "page-failed";
        readonly failedComputer?: string;
        readonly keepStep?: KeepComputerStep | null;
      } = {},
    ): Promise<false> => {
      page.cancel();
      let keepStep = end.keepStep !== undefined ? end.keepStep : state.keepStep;
      if (turnedOff.length > 0 || maybeOff.length > 0) {
        // The plan of now lists the computers that are still on: the ones that went off leave
        // the step, and it settles what a failed turn-off left open.
        const plan =
          sameSession() && !ports.billingOff() ? await ports.readPlan().catch(() => null) : null;
        keepStep = plan === null ? null : keepStepOf(plan);
        if (plan !== null) {
          const on = new Set(plan.computersOn.map((computer) => computer.environmentId));
          turnedOff.push(...maybeOff.filter((computer) => !on.has(computer.environmentId)));
          maybeOff = [];
        }
      }
      const touched = turnedOff.length > 0 || maybeOff.length > 0;
      if (sync() === input.session) {
        if (!still()) keepStep = null;
        if (keepStep === null) keepShown = null;
        show({
          opening: null,
          keepStep,
          failedComputer: touched ? null : (end.failedComputer ?? null),
        });
      }
      if (touched) {
        ports.report({
          kind: "computers-off",
          computers: turnedOff.map((computer) => computer.name),
          maybeOff: maybeOff.map((computer) => computer.name),
        });
      } else if (end.report !== undefined && still()) {
        ports.report({ kind: end.report });
      }
      return false;
    };

    show({ opening: offer, failedComputer: null });
    // The facts of now: the plan may have ended, computers may have gone on or off, and this
    // computer may have left the account since the screen last read them.
    const [plan, listed] = await Promise.all([
      ports.readPlan().catch(() => null),
      ports.readAccountComputers().catch(() => null),
    ]);
    if (!still()) return stop();
    if (plan === null) return stop({ report: "plan-failed" });
    if (
      !sameOffer(input.shown, findPlanOffer(plan, offer)) ||
      plan.version !== input.seenVersion ||
      planMoved()
    ) {
      // The user agreed to another offer, another price, or another plan than the plan has now.
      return stop({ report: "plan-changed", keepStep: null });
    }

    const keepStep = keepStepOf(plan);
    if (input.keep === null) {
      if (keepStep !== null) {
        // The user chooses first. That click takes its own page.
        keepShown = { offer: input.shown, version: plan.version };
        return stop({ keepStep });
      }
    } else {
      const { environmentId, step: shownStep } = input.keep;
      const keptIsOn = plan.computersOn.some(
        (computer) => computer.environmentId === environmentId,
      );
      if (!keptIsOn || (keepStep !== null && promisedLess(shownStep, keepStep))) {
        // The step is shown again with the facts of now instead of acting on older ones.
        return stop({ report: "plan-changed", keepStep });
      }
    }
    const kept = input.keep !== null && keepStep !== null ? input.keep.environmentId : null;

    if (keepStep !== null && kept !== null && keepStep.turnOffOthersNow) {
      for (const computer of keepStep.choices) {
        if (computer.environmentId === kept) continue;
        if (!still()) return stop();
        if (planMoved()) return stop({ report: "plan-changed", keepStep: null });
        const result: PurchaseTurnOffResult = await (
          computer.environmentId === surroundings.thisEnvironmentId
            ? surroundings.turnOffThisComputer()
            : surroundings.turnOffOtherComputer(computer.environmentId)
        ).catch(() => ({}));
        // The plan's place is free whatever the computer's own part did: it converges by itself.
        if (result.relayTurnedOff === true) {
          turnedOff.push(computer);
          continue;
        }
        if (result.relayTurnedOff === undefined) maybeOff.push(computer);
        // The checkout opens only for computers that the relay released.
        return stop({ failedComputer: computer.name, keepStep });
      }
    }

    if (!still()) return stop();
    // The plan can have moved while the computers turned off: the user agreed to the old one.
    if (planMoved()) return stop({ report: "plan-changed", keepStep: null });
    // The relay refuses a link that names a computer of another account, so this computer is
    // named only when the listing of now has it.
    const { thisEnvironmentId } = surroundings;
    const url = await ports
      .createPurchaseLink({
        offer,
        ...(thisEnvironmentId !== null && listed !== null && listed.includes(thisEnvironmentId)
          ? { environmentId: thisEnvironmentId }
          : {}),
        ...(kept !== null ? { keepEnvironmentId: kept } : {}),
        locale: surroundings.locale,
        seenVersion: plan.version,
      })
      .catch(() => null);
    // A link that arrives for a sign-in that ended, for billing that went off, or beside a
    // payment that began to wait is not opened.
    if (!still()) return stop();
    // The plan can have moved while the link was made: the user agreed to the old one.
    if (planMoved()) return stop({ report: "plan-changed", keepStep: null });
    if (url === null) return stop({ report: "page-failed" });
    ports.purchaseLinkCreated?.();
    const opened = await page.open(url).then(
      () => true,
      () => false,
    );
    if (!opened) return stop({ report: "page-failed" });
    if (!sameSession()) return false;
    ports.checkoutOpened();
    keepShown = null;
    show({ opening: null, keepStep: null, failedComputer: null });
    return true;
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    buy: async (offer, surroundings) => {
      const started = mayStart();
      if (started === null) return false;
      // Always inside the click and before the first wait: a browser opens a tab at no later
      // moment. It is closed again when the purchase stops or the keep step comes first.
      const page = takePage(surroundings);
      if (page === null) return false;
      const known = ports.plan();
      return run({
        session: started,
        offer,
        shown: known === null ? null : findPlanOffer(known, offer),
        seenVersion: known?.version ?? null,
        page,
        surroundings,
        keep: null,
      });
    },
    keep: async (environmentId, surroundings) => {
      const started = mayStart();
      const step = state.keepStep;
      if (started === null || step === null) return false;
      const page = takePage(surroundings);
      if (page === null) return false;
      return run({
        session: started,
        offer: "basic",
        shown: keepShown?.offer ?? null,
        seenVersion: keepShown?.version ?? null,
        page,
        surroundings,
        keep: { environmentId, step },
      });
    },
    leaveKeepStep: () => {
      if (state.opening === null && (state.keepStep !== null || state.failedComputer !== null)) {
        keepShown = null;
        show({ keepStep: null, failedComputer: null });
      }
    },
    openOrders: async (surroundings) => {
      const started = sync();
      if (started === null || state.opening !== null || ports.billingOff()) return;
      const page = takePage(surroundings);
      if (page === null) return;
      show({ opening: "orders" });
      const url = await ports.createOrdersLink({ locale: surroundings.locale }).catch(() => null);
      const still = ports.session() === started && !ports.billingOff();
      const opened =
        still &&
        url !== null &&
        (await page.open(url).then(
          () => true,
          () => false,
        ));
      if (!opened) page.cancel();
      if (sync() === started) show({ opening: null });
      if (!opened && still) ports.report({ kind: "page-failed" });
    },
    accountChanged: () => void sync(),
  };
}
