/**
 * [INPUT]: The app's plan store (or one a caller provides), the minute clock, the app's language, and a way to open a page in the system browser.
 * [OUTPUT]: useConnectPlan (reads the plan from the relay when a screen opens and when the window returns), useConnectPlanReading (the shared plan without a request), useConnectCheckout (opens the checkout and the orders page), and the two contexts a test or a preview replaces.
 * [POS]: Bottega Connect billing: the React side of the one plan source. The Connect page and the settings sidebar's account card ask; rows and dialogs below them only read.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type ConnectPlan,
  type ConnectPlanNotice,
  type ConnectPlanSummary,
  type PendingPlanPurchase,
  resolveConnectPlanNotice,
  resolveConnectPlanSummary,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { BillingOffer, EnvironmentId } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";
import { createContext, use, useEffect, useState, useSyncExternalStore } from "react";

import { toastManager } from "~/components/ui/toast";
import { useNowMinute } from "~/hooks/useNowMinute";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { connectPlanStore, type ConnectPlanStore } from "./connectPlanStore";
import { type PlanPage, reservePlanPage } from "./openPlanPage";

/** The app's store by default. A test or a preview provides its own. */
export const ConnectPlanStoreContext = createContext<ConnectPlanStore>(connectPlanStore);
/** How a page of the billing service opens. Called inside the click. */
export const PlanPageContext = createContext<() => PlanPage>(reservePlanPage);

export interface ConnectPlanReading {
  readonly store: ConnectPlanStore;
  readonly accountId: string | null;
  /** Whether the relay bills. "unknown" before its first answer for the account. */
  readonly billing: "unknown" | "off" | "on";
  /** The account's plan while the relay bills. Null while it does not, and before its first answer. */
  readonly plan: ConnectPlan | null;
  /** The purchase that waits for its confirmation. */
  readonly purchase: PendingPlanPurchase | null;
  /** The account card's second line and button. */
  readonly summary: ConnectPlanSummary | null;
  /** The notice at the top of the Connect page. */
  readonly notice: ConnectPlanNotice | null;
}

/** The shared plan, without a request: for a row or a dialog under a screen that asks. */
export function useConnectPlanReading(): ConnectPlanReading {
  const store = use(ConnectPlanStoreContext);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  // The minute clock moves the days left and the hour a payment may take.
  const now = Date.parse(`${useNowMinute()}Z`);
  const plan = state.plan?.billing === "on" ? state.plan : null;
  const purchase = plan === null ? null : state.purchase;
  return {
    store,
    accountId: state.accountId,
    billing: state.plan?.billing ?? "unknown",
    plan,
    purchase,
    summary: plan === null ? null : resolveConnectPlanSummary({ plan, now, purchase }),
    notice: plan === null ? null : resolveConnectPlanNotice({ plan, now, purchase }),
  };
}

/**
 * For a screen that shows the plan: asks the relay when it opens and when the window comes
 * back. The store itself asks again when the account changes under an open screen.
 */
export function useConnectPlan(): ConnectPlanReading {
  const reading = useConnectPlanReading();
  const { store } = reading;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the account's plan from the relay when a screen that shows it opens, and again each time the window returns to the foreground.
  useEffect(() => {
    void store.refresh();
    return subscribeDocumentReturn(() => void store.refresh());
  }, [store]);
  return reading;
}

export interface ConnectCheckout {
  /** The page that is being opened, for the button that shows progress. */
  readonly opening: BillingOffer | "orders" | null;
  /**
   * Opens the checkout of `offer` in the system browser. `prepare` runs first and stops the
   * purchase when it answers false. True when the checkout was opened.
   */
  readonly buy: (
    offer: BillingOffer,
    options?: {
      readonly keepEnvironmentId?: EnvironmentId;
      readonly prepare?: () => Promise<boolean>;
    },
  ) => Promise<boolean>;
  readonly openOrders: () => Promise<void>;
}

/** `thisEnvironmentId` is the computer the purchase is started on; null where the app has none. */
export function useConnectCheckout(thisEnvironmentId: EnvironmentId | null): ConnectCheckout {
  const gt = useGT();
  const locale = useLocale();
  const reservePage = use(PlanPageContext);
  const { store, plan } = useConnectPlanReading();
  const [opening, setOpening] = useState<ConnectCheckout["opening"]>(null);

  const openPage = async (
    kind: NonNullable<ConnectCheckout["opening"]>,
    page: PlanPage,
    link: () => Promise<string | null>,
  ): Promise<boolean> => {
    setOpening(kind);
    const url = await link().catch(() => null);
    const opened =
      url !== null &&
      (await page.open(url).then(
        () => true,
        () => false,
      ));
    setOpening(null);
    if (opened) return true;
    page.cancel();
    toastManager.add({
      type: "error",
      title: gt`Could not open the page.`,
      description: gt`Try again in a moment.`,
    });
    return false;
  };

  return {
    opening,
    buy: async (offer, options) => {
      if (opening !== null) return false;
      // Taken now: a browser opens a tab only inside the click.
      const page = reservePage();
      if (options?.prepare) {
        setOpening(offer);
        const ready = await options.prepare().catch(() => false);
        if (!ready) {
          setOpening(null);
          page.cancel();
          return false;
        }
      }
      const opened = await openPage(offer, page, () =>
        store.createPurchaseLink({
          offer,
          ...(thisEnvironmentId !== null ? { environmentId: thisEnvironmentId } : {}),
          ...(options?.keepEnvironmentId !== undefined
            ? { keepEnvironmentId: options.keepEnvironmentId }
            : {}),
          locale,
          ...(plan !== null ? { seenVersion: plan.version } : {}),
        }),
      );
      if (opened) store.checkoutOpened();
      return opened;
    },
    openOrders: async () => {
      if (opening !== null) return;
      await openPage("orders", reservePage(), () => store.createOrdersLink({ locale }));
    },
  };
}
