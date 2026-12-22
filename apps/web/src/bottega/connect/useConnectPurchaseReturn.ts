/**
 * [INPUT]: The Connect page's address, which the "purchase done" page of the website sends the buyer back to (in the desktop app through the `connect/purchase` protocol link), and the shared plan store.
 * [OUTPUT]: useConnectPurchaseReturn: takes what the buyer came back with once. The relay is asked about a paid purchase before it shows anything, and the purchase is then followed until it is recorded; a recorded one reads the plan again; both tell this computer's server to check its plan; a checkout that did not open says why in one toast. The two values then leave the address.
 * [POS]: Bottega Connect billing: the way back from the checkout into the Connect page.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type ConnectPurchaseReturn,
  readConnectPurchaseReturn,
} from "@t3tools/shared/bottega/connectPurchaseReturn";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { toastManager } from "~/components/ui/toast";
import { useConnectPlanReading } from "./useConnectPlan";

export function useConnectPurchaseReturn(): void {
  const gt = useGT();
  const navigate = useNavigate();
  const search = useLocation({ select: (location) => location.searchStr });
  const { store, accountId, billing } = useConnectPlanReading();
  const taken = useRef<string | null>(null);

  const take = useEffectEvent((returned: ConnectPurchaseReturn) => {
    switch (returned.kind) {
      case "confirming":
      case "recorded":
        break;
      case "link-expired":
        toastManager.add({
          type: "error",
          title: gt`That payment link has expired.`,
          description: gt`Open the plans again to get a new one.`,
        });
        break;
      case "not-allowed":
        toastManager.add({
          type: "error",
          title: gt`That purchase is not available for your account now.`,
          description: gt`This page shows your plan as it is.`,
        });
        break;
      case "unavailable":
        toastManager.add({
          type: "error",
          title: gt`The payment page is not available right now.`,
          description: gt`Try again in a moment.`,
        });
        break;
    }
    if (returned.kind === "confirming") {
      // One request: the relay is asked about the purchase itself, and it changes nothing
      // here before the relay knows it. The plan is read when the purchase is recorded.
      store.purchaseReturned(returned.purchaseId);
    } else if (returned.kind === "recorded") {
      // The plan is read again, and this computer's server is told all the same: the plan
      // may read here as it did before the buyer left.
      store.purchaseRecorded();
    } else {
      // Whatever happened at the checkout, the plan may differ from what this page shows.
      void store.refresh({ force: true });
    }
    // The settings route keeps only its own values, so the purchase leaves the address.
    void navigate({ to: "/settings/access", replace: true });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The address is the external event: the buyer arrives from the checkout with a purchase in it, and it is taken once the account is known.
  useEffect(() => {
    // The purchase belongs to an account whose relay bills, so it waits for the sign-in and
    // for the plan. A relay that does not bill sold nothing: the address is left as it is.
    if (accountId === null || billing !== "on" || taken.current === search) return;
    const returned = readConnectPurchaseReturn(search);
    if (returned === null) return;
    taken.current = search;
    take(returned);
  }, [search, accountId, billing]);
}
