"use client";

/**
 * [INPUT]: The page's query string, read in the browser; readPurchaseReturn and purchaseReturnLink; the localized purchaseDone copy; BottegaMarkIcon and website icons
 * [OUTPUT]: Exports PurchaseDoneStatus: the sentence for what the checkout returned, the button that opens the desktop app, and the note below it
 * [POS]: The only client part of /purchase/done/; the static page holds no purchase, so nothing shows until the query is read
 * [PROTOCOL]: Update this header when making changes.
 */

import { useSyncExternalStore } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { purchaseReturnLink, readPurchaseReturn } from "@/lib/purchase/return-link";
import { BottegaMarkIcon } from "../bottega-mark";
import { D, Stroke } from "../icons";

const subscribe = () => () => {};
const readSearch = () => window.location.search;
const readNothing = () => null;

export function PurchaseDoneStatus({ copy }: { copy: SiteCatalog["purchaseDone"] }) {
  // The export is one file for every query. The server snapshot is "not read yet", and the
  // section stays hidden until then: a payment that was not made must never flash as received.
  const search = useSyncExternalStore(subscribe, readSearch, readNothing);
  const state = readPurchaseReturn(search ?? "").state;
  const message = copy.states[state ?? "paid"];
  const succeeded = state === null || state === "recorded";

  return (
    <section
      className="auth-return-content"
      aria-live="polite"
      data-pending={search === null ? "" : undefined}
    >
      <div className="auth-return-heading">
        <span
          className={
            succeeded
              ? "auth-return-status-icon"
              : "auth-return-status-icon auth-return-status-icon--warn"
          }
        >
          <Stroke d={succeeded ? D.circleCheck : D.alertTriangle} size={26} width={1.7} />
        </span>
        <h1 className="auth-return-title">{message.title}</h1>
      </div>

      {"body" in message ? <p className="auth-return-desc">{message.body}</p> : null}

      <div className="auth-return-actions">
        <a className="auth-return-primary" href={purchaseReturnLink(search ?? "")}>
          <BottegaMarkIcon height={15} />
          <span>{copy.backToBottega}</span>
        </a>
      </div>

      <p className="auth-return-note">{copy.ifNotOpened}</p>
    </section>
  );
}
