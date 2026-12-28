"use client";

/**
 * [INPUT]: Uses next/image, localized SiteCatalog trust showcase relayPanel copy, and shared Stroke icons.
 * [OUTPUT]: Exports RelayFlowPanel, rendering the minimal 3-node Connect tunnel pass-through diagram.
 * [POS]: Shared tunnel pass-through visual reused by RemoteControlFeatureArticle.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../../icons";

type RelayPanelCopy = SiteCatalog["home"]["trust"]["showcase"]["relayPanel"];

export function RelayFlowPanel({ copy }: { copy: RelayPanelCopy }) {
  return (
    <div className="trust-relay">
      <div className="trust-relay-grid">
        <div className="trust-node">
          <span className="trust-node-icon">
            <Stroke d={D.smartphone} size={24} width={1.8} />
          </span>
          <div className="trust-node-text">
            <strong>{copy.phoneTitle}</strong>
            <span>{copy.phoneSub}</span>
          </div>
        </div>

        <div className="trust-conduit">
          <div className="trust-track trust-track--fwd">
            <span className="trust-packet trust-packet--fwd-1" />
          </div>
          <div className="trust-track trust-track--ret">
            <span className="trust-packet trust-packet--ret-1" />
          </div>
        </div>

        <div className="trust-node trust-node--relay">
          <Image src="/app-icon.png" alt="" width={34} height={34} className="trust-relay-icon" />
          <div className="trust-node-text">
            <strong>{copy.relayTitle}</strong>
            <span className="trust-relay-status">{copy.relayStatus}</span>
            <span className="trust-relay-sub">{copy.relaySub}</span>
          </div>
        </div>

        <div className="trust-conduit">
          <div className="trust-track trust-track--fwd">
            <span className="trust-packet trust-packet--fwd-2" />
          </div>
          <div className="trust-track trust-track--ret">
            <span className="trust-packet trust-packet--ret-2" />
          </div>
        </div>

        <div className="trust-node">
          <span className="trust-node-icon">
            <Stroke d={D.monitor} size={24} width={1.8} />
          </span>
          <div className="trust-node-text">
            <strong>{copy.computerTitle}</strong>
            <span className="trust-node-local">{copy.computerSub}</span>
          </div>
        </div>
      </div>

      <p className="trust-relay-caption">{copy.caption}</p>
    </div>
  );
}
