"use client";

/**
 * [INPUT]: The page's query string, read in the browser; purchaseReturnKind and purchaseReturnLink; the localized purchaseDone copy, DesktopHandoff and website icons
 * [OUTPUT]: Exports PurchaseDoneStatus: the sentence for what the checkout returned (a payment only for a valid purchase with no state; a neutral sentence for anything the checkout does not send), the button that opens the desktop app, and the note below it
 * [POS]: The only client part of /purchase/done/; the static page holds no purchase, so nothing shows until the query is read
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, useSyncExternalStore } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import {
  purchaseReturnKind,
  purchaseReturnLink,
  type PurchaseReturnKind,
} from "@/lib/purchase/return-link";
import { BottegaMarkIcon } from "../bottega-mark";
import { AppBadge, CheckSeal, DesktopHandoff, OpenBottegaLink } from "../desktop-handoff";
import { BottegaWordmark, Stroke } from "../icons";

const subscribe = () => () => {};
const readSearch = () => window.location.search;
const readNothing = () => null;

export function PurchaseDoneStatus({ copy }: { copy: SiteCatalog["purchaseDone"] }) {
  // The export is one file for every query. The server snapshot is "not read yet": it renders
  // the message that claims nothing, and the section stays hidden until the query is read.
  const search = useSyncExternalStore(subscribe, readSearch, readNothing);
  const kind = purchaseReturnKind(search ?? "");
  const message = copy.states[kind];
  const [attempted, setAttempted] = useState(false);

  return (
    <DesktopHandoff
      className={kind === "paid" ? "handoff-purchase handoff-paid" : "handoff-purchase"}
      pending={search === null}
    >
      <PurchaseBadge kind={kind} />
      <h1 className={kind === "paid" || kind === "recorded" ? undefined : "handoff-long"}>
        {message.title}
      </h1>
      {"body" in message && <p className="handoff-explain">{message.body}</p>}
      <div className="handoff-actions">
        <OpenBottegaLink
          href={purchaseReturnLink(search ?? "")}
          label={copy.backToBottega}
          opening={copy.opening}
          onAttempt={() => setAttempted(true)}
        />
      </div>
      <p className="handoff-hint">
        {attempted && <span className="handoff-follow">{copy.closeAfter}</span>}
        {copy.ifNotOpened}
      </p>
    </DesktopHandoff>
  );
}

function PurchaseBadge({ kind }: { kind: PurchaseReturnKind }) {
  if (kind === "unknown") return <AppBadge state="unknown" />;
  if (kind === "paid" || kind === "recorded") {
    return (
      <div className="handoff-object handoff-receipt" aria-hidden="true">
        <span className="handoff-slip">
          <BottegaWordmark decorative />
          <span className="handoff-paper-lines">
            <i />
            <i />
            <i />
          </span>
          <b />
        </span>
        {kind === "paid" ? (
          <CheckSeal />
        ) : (
          <span className="handoff-seal handoff-blue">
            <Stroke d="M6 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15l-6-4-6 4z" width={2.25} />
          </span>
        )}
      </div>
    );
  }

  const symbol = {
    "link-expired": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3.3 2",
    "not-allowed":
      "M7.6 10V7a4.4 4.4 0 0 1 8.8 0v3M6 10h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 6 10Z",
    unavailable: "M4.5 10.5a7.8 7.8 0 1 1 1.1 6.1M4 4.7v6.2h6.1",
  }[kind];
  return (
    <div className="handoff-object handoff-card-object" aria-hidden="true">
      <span className="handoff-bank-card">
        <BottegaMarkIcon />
      </span>
      <span className="handoff-seal handoff-copper">
        <Stroke d={symbol} width={2.3} />
      </span>
    </div>
  );
}
