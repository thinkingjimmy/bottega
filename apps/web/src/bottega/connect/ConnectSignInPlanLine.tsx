/**
 * [INPUT]: The plan store's list prices, which need no account, and what the relay last said about billing on this client.
 * [OUTPUT]: The one line under the sign-in buttons: the free trial and the lowest yearly price. Only the trial when the prices cannot be read; nothing while the relay does not bill.
 * [POS]: Bottega Connect billing: the sign-in surface of the Connect page.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveSignInPlanLine } from "@t3tools/client-runtime/bottega/connect-plan";
import type { RelayPublicOffersResponse } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react";
import { use, useEffect, useState } from "react";

import { useConnectPlanText } from "./connectPlanText";
import { ConnectPlanStoreContext } from "./useConnectPlan";

export function ConnectSignInPlanLine() {
  const gt = useGT();
  const text = useConnectPlanText();
  const store = use(ConnectPlanStoreContext);
  // Undefined until the relay answered or failed: the line does not change under the reader.
  const [answer, setAnswer] = useState<RelayPublicOffersResponse | null | undefined>(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the public list prices from the relay once, when the sign-in page is shown.
  useEffect(() => {
    let current = true;
    void store
      .readOffers()
      .catch(() => null)
      .then((offers) => {
        if (current) setAnswer(offers);
      });
    return () => {
      current = false;
    };
  }, [store]);

  if (answer === undefined) return null;
  const line = resolveSignInPlanLine({ answer, billingWasOn: store.billingOn() });
  if (line === null) return null;
  return (
    <p className="mt-2 text-xs text-foreground/75">
      {line.lowest === null
        ? gt`7-day free trial, no card needed.`
        : gt`7-day free trial, no card needed. Then from ${{ price: text.price(line.lowest) }}/year.`}
    </p>
  );
}
