"use client";

/**
 * [INPUT]: The page's query string, read in the browser; purchaseReturnKind and purchaseReturnLink; the localized purchaseDone copy; BottegaMarkIcon and website icons
 * [OUTPUT]: Exports PurchaseDoneStatus: the sentence for what the checkout returned (a payment only for a valid purchase with no state; a neutral sentence for anything the checkout does not send), the button that opens the desktop app, and the note below it
 * [POS]: The only client part of /purchase/done/; the static page holds no purchase, so nothing shows until the query is read
 * [PROTOCOL]: Update this header when making changes.
 */

import { useSyncExternalStore } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { purchaseReturnKind, purchaseReturnLink } from "@/lib/purchase/return-link";
import { BottegaMarkIcon } from "../bottega-mark";
import { D, Stroke } from "../icons";

const subscribe = () => () => {};
const readSearch = () => window.location.search;
const readNothing = () => null;

export function PurchaseDoneStatus({ copy }: { copy: SiteCatalog["purchaseDone"] }) {
  // The export is one file for every query. The server snapshot is "not read yet": it renders
  // the message that claims nothing, and the section stays hidden until the query is read.
  const search = useSyncExternalStore(subscribe, readSearch, readNothing);
  const kind = purchaseReturnKind(search ?? "");
  const message = copy.states[kind];
  const icon =
    kind === "paid" || kind === "recorded"
      ? D.circleCheck
      : kind === "unknown"
        ? null
        : D.alertTriangle;

  return (
    <section
      className="auth-return-content"
      aria-live="polite"
      data-pending={search === null ? "" : undefined}
    >
      <div className="auth-return-heading">
        {icon ? (
          <span
            className={
              icon === D.alertTriangle
                ? "auth-return-status-icon auth-return-status-icon--warn"
                : "auth-return-status-icon"
            }
          >
            <Stroke d={icon} size={26} width={1.7} />
          </span>
        ) : null}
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
