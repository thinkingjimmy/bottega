/**
 * [INPUT]: What a purchase needs of the world, as ports: the signed-in account, a fresh reading of its plan, the relay's link requests, and a place where the user is told why a purchase stopped. Each call brings what the screen knows: this computer, a way to take a page of the system browser, and the account's two ways to turn a computer off.
 * [OUTPUT]: createConnectPurchaseFlow: the one owner of a purchase from the click to the open checkout. It takes the browser page inside the click, reads the plan again, asks which computer to keep when Basic has more than one on, turns the others off, asks for the link and opens it. It belongs to the account that started it and stops when another account signs in. It remembers the computers it turned off and names them when the purchase stops after that.
 * [POS]: Bottega Connect billing: every Buy, Renew and Upgrade of a client goes through this flow, so one purchase runs at a time and none starts while a payment waits.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  BillingOffer,
  EnvironmentId,
  RelayPlanOrdersLinkRequest,
  RelayPlanPurchaseLinkRequest,
} from "@t3tools/contracts";

import { type ConnectPlan, type KeepComputerStep, resolveKeepComputerStep } from "./connectPlan.ts";

/** A place in the system browser that was taken inside a click. */
export interface PlanPage {
  /** Rejects when the address is not a web address or the browser refused it. */
  readonly open: (url: string) => Promise<void>;
  /** The address did not arrive: nothing stays open. */
  readonly cancel: () => void;
}

/** What the screen that starts a purchase knows. */
export interface PurchaseSurroundings {
  /** This computer; null where the app has none. */
  readonly thisEnvironmentId: EnvironmentId | null;
  /** This computer is linked to the signed-in account. Only then the purchase names it. */
  readonly thisComputerInAccount: boolean;
  /** The app's language, for the checkout page. */
  readonly locale: string;
  /** Takes a page of the system browser. Called inside the click. Null when the browser refused. */
  readonly reservePage: () => PlanPage | null;
  /** The account's own turn-off: this computer also stops serving its devices. */
  readonly turnOffThisComputer: () => Promise<{ readonly ok: boolean }>;
  readonly turnOffOtherComputer: (
    environmentId: EnvironmentId,
  ) => Promise<{ readonly ok: boolean }>;
}

/** Why a purchase stopped, for the one message the user gets. */
export type PurchaseFlowReport =
  /** The browser refused the page. Nothing was asked or turned off. */
  | { readonly kind: "pop-up-blocked" }
  /** The plan, the link or the page failed. Nothing was turned off. */
  | { readonly kind: "page-failed" }
  /** The purchase stopped after these computers were turned off. They stay off. */
  | { readonly kind: "computers-off"; readonly computers: ReadonlyArray<string> };

export interface ConnectPurchaseFlowState {
  /** The account the rest belongs to. */
  readonly accountId: string | null;
  /** The page that is being opened, for the button that shows progress. */
  readonly opening: BillingOffer | "orders" | null;
  /** The choice the purchase of Basic waits for. */
  readonly keepStep: KeepComputerStep | null;
  /** The computer whose turn-off failed before any other was turned off. */
  readonly failedComputer: string | null;
}

export interface ConnectPurchaseFlowPorts {
  /** The signed-in account, or null. */
  readonly accountId: () => string | null;
  /** The plan as the screens last read it, for what a click can decide at once. */
  readonly plan: () => ConnectPlan | null;
  /** Reads the plan again. Null when the relay gave no plan. */
  readonly readPlan: () => Promise<ConnectPlan | null>;
  /** A payment is being confirmed or checked: nothing more is bought. */
  readonly paymentWaits: () => boolean;
  readonly createPurchaseLink: (payload: RelayPlanPurchaseLinkRequest) => Promise<string | null>;
  readonly createOrdersLink: (payload: RelayPlanOrdersLinkRequest) => Promise<string | null>;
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
  /** The signed-in account changed: a choice of the last account does not stay. */
  readonly accountChanged: () => void;
}

const idle = (accountId: string | null): ConnectPurchaseFlowState => ({
  accountId,
  opening: null,
  keepStep: null,
  failedComputer: null,
});

export function createConnectPurchaseFlow(ports: ConnectPurchaseFlowPorts): ConnectPurchaseFlow {
  let state = idle(null);
  const listeners = new Set<() => void>();

  const show = (patch: Partial<ConnectPurchaseFlowState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  /** Brings the state to the signed-in account. The account, or null when nobody is signed in. */
  const sync = (): string | null => {
    const accountId = ports.accountId();
    if (accountId !== state.accountId) {
      state = idle(accountId);
      for (const listener of listeners) listener();
    }
    return accountId;
  };

  /** One purchase runs at a time, and none starts while a payment waits. */
  const mayStart = (): string | null => {
    const accountId = sync();
    return accountId !== null && state.opening === null && !ports.paymentWaits() ? accountId : null;
  };

  /** Takes the page inside the click. Null, with the message, when the browser refused. */
  const takePage = (surroundings: Pick<PurchaseSurroundings, "reservePage">) => {
    const page = surroundings.reservePage();
    if (page === null) ports.report({ kind: "pop-up-blocked" });
    return page;
  };

  /**
   * One purchase from the taken page to the open checkout. `keepEnvironmentId` is the
   * answer of the keep step; without it the purchase stops at that step when the fresh plan
   * needs one.
   */
  const run = async (input: {
    readonly accountId: string;
    readonly offer: BillingOffer;
    readonly page: PlanPage;
    readonly surroundings: PurchaseSurroundings;
    readonly keepEnvironmentId: EnvironmentId | null;
  }): Promise<boolean> => {
    const { accountId, offer, page, surroundings } = input;
    const turnedOff: Array<string> = [];
    const sameAccount = () => ports.accountId() === accountId;
    const keepStepOf = (plan: ConnectPlan | null) =>
      plan === null
        ? null
        : resolveKeepComputerStep({
            offer,
            plan,
            thisEnvironmentId: surroundings.thisEnvironmentId,
          });

    /** Every exit without a checkout. Computers that were turned off are named, once. */
    const stop = async (
      end: { readonly report?: PurchaseFlowReport["kind"]; readonly failedComputer?: string } = {},
    ): Promise<false> => {
      page.cancel();
      let keepStep = state.accountId === accountId ? state.keepStep : null;
      if (turnedOff.length > 0 && sameAccount()) {
        // The computers that did turn off leave the list.
        keepStep = keepStepOf(await ports.readPlan().catch(() => null));
      }
      if (sync() === accountId) {
        show({
          opening: null,
          keepStep,
          failedComputer: turnedOff.length === 0 ? (end.failedComputer ?? null) : null,
        });
      }
      if (turnedOff.length > 0) {
        ports.report({ kind: "computers-off", computers: turnedOff });
      } else if (end.report === "page-failed" && sameAccount()) {
        ports.report({ kind: "page-failed" });
      }
      return false;
    };

    show({ opening: offer, failedComputer: null });
    // The facts of now: the plan may have ended and computers may have gone on or off since
    // the screen last read them.
    const plan = await ports.readPlan().catch(() => null);
    if (!sameAccount()) return stop();
    if (plan === null) return stop({ report: "page-failed" });

    const keepStep = keepStepOf(plan);
    const kept =
      input.keepEnvironmentId !== null &&
      plan.computersOn.some((computer) => computer.environmentId === input.keepEnvironmentId)
        ? input.keepEnvironmentId
        : null;
    if (kept === null && (keepStep !== null || input.keepEnvironmentId !== null)) {
      // The user chooses, or chooses again: the computer they chose is no longer on.
      page.cancel();
      show({ opening: null, keepStep });
      return false;
    }

    if (keepStep !== null && kept !== null && keepStep.turnOffOthersNow) {
      for (const computer of keepStep.choices) {
        if (computer.environmentId === kept) continue;
        if (!sameAccount()) return stop();
        const result = await (
          computer.environmentId === surroundings.thisEnvironmentId
            ? surroundings.turnOffThisComputer()
            : surroundings.turnOffOtherComputer(computer.environmentId)
        ).catch(() => ({ ok: false }));
        if (!result.ok) return stop({ failedComputer: computer.name });
        turnedOff.push(computer.name);
      }
    }

    if (!sameAccount()) return stop();
    const url = await ports
      .createPurchaseLink({
        offer,
        ...(surroundings.thisComputerInAccount && surroundings.thisEnvironmentId !== null
          ? { environmentId: surroundings.thisEnvironmentId }
          : {}),
        ...(keepStep !== null && kept !== null ? { keepEnvironmentId: kept } : {}),
        locale: surroundings.locale,
        seenVersion: plan.version,
      })
      .catch(() => null);
    if (!sameAccount()) return stop();
    if (url === null) return stop({ report: "page-failed" });
    const opened = await page.open(url).then(
      () => true,
      () => false,
    );
    if (!opened) return stop({ report: "page-failed" });
    if (!sameAccount()) return false;
    ports.checkoutOpened();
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
      const accountId = mayStart();
      if (accountId === null) return false;
      const known = ports.plan();
      const choiceExpected =
        known !== null &&
        resolveKeepComputerStep({
          offer,
          plan: known,
          thisEnvironmentId: surroundings.thisEnvironmentId,
        }) !== null;
      if (choiceExpected) {
        // This click opens no page: the step that follows has its own click. The step shows
        // the computers that are on now.
        show({ opening: offer, failedComputer: null });
        const plan = await ports.readPlan().catch(() => null);
        if (sync() !== accountId) return false;
        const keepStep =
          plan === null
            ? null
            : resolveKeepComputerStep({
                offer,
                plan,
                thisEnvironmentId: surroundings.thisEnvironmentId,
              });
        show({ opening: null, keepStep });
        if (plan === null) ports.report({ kind: "page-failed" });
        // The other computers went off meanwhile, so there is nothing to choose. A browser
        // may refuse the page now, after the click; the message then asks for one more click.
        if (plan === null || keepStep !== null) return false;
      }
      const page = takePage(surroundings);
      if (page === null) return false;
      return run({ accountId, offer, page, surroundings, keepEnvironmentId: null });
    },
    keep: async (keepEnvironmentId, surroundings) => {
      const accountId = mayStart();
      if (accountId === null || state.keepStep === null) return false;
      const page = takePage(surroundings);
      if (page === null) return false;
      return run({ accountId, offer: "basic", page, surroundings, keepEnvironmentId });
    },
    leaveKeepStep: () => {
      if (state.opening === null && (state.keepStep !== null || state.failedComputer !== null)) {
        show({ keepStep: null, failedComputer: null });
      }
    },
    openOrders: async (surroundings) => {
      const accountId = sync();
      if (accountId === null || state.opening !== null) return;
      const page = takePage(surroundings);
      if (page === null) return;
      show({ opening: "orders" });
      const url = await ports.createOrdersLink({ locale: surroundings.locale }).catch(() => null);
      const sameAccount = ports.accountId() === accountId;
      const opened =
        sameAccount &&
        url !== null &&
        (await page.open(url).then(
          () => true,
          () => false,
        ));
      if (!opened) page.cancel();
      if (sync() === accountId) show({ opening: null });
      if (!opened && sameAccount) ports.report({ kind: "page-failed" });
    },
    accountChanged: () => void sync(),
  };
}
