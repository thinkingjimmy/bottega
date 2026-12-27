"use client";

/**
 * [INPUT]: Official packageId, localized appInstall copy, and downloadHref for Bottega.
 * [OUTPUT]: Renders the no-analytics install handoff card with automatic desktop deep-link launch attempt, Open Bottega, Copy install link, and Download Bottega actions.
 * [POS]: Client island inside /apps/install/[packageId]/; never grants permissions and relies on Bottega Desktop to independently verify the official package.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import {
  buildCanonicalInstallLink,
  buildWebsiteAppInstallDeepLink,
  readInstallVersionParam,
  type InstallableAppPackageId,
} from "@/lib/apps/install-link";
import { BottegaMarkIcon } from "../bottega-mark";
import { D, Stroke } from "../icons";

const subscribe = () => () => {};
const readSearch = () => window.location.search;
const readEmpty = () => "";

function isLikelyMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function AppInstallHandoff({
  packageId,
  copy,
  downloadHref,
}: {
  readonly packageId: InstallableAppPackageId;
  readonly copy: SiteCatalog["appInstall"];
  readonly downloadHref: string;
}) {
  const search = useSyncExternalStore(subscribe, readSearch, readEmpty);
  const [copied, setCopied] = useState(false);

  const deepLink = buildWebsiteAppInstallDeepLink(packageId, search);
  const canonicalLink = buildCanonicalInstallLink(packageId, search);
  const version = readInstallVersionParam(search);

  useEffect(() => {
    if (isLikelyMobileDevice()) return;
    const timer = window.setTimeout(() => {
      window.location.href = deepLink;
    }, 150);
    return () => {
      window.clearTimeout(timer);
    };
  }, [deepLink]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(canonicalLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="auth-return-content" aria-live="polite">
      <div className="auth-return-heading">
        <span className="auth-return-status-icon">
          <Stroke d={D.download} size={24} width={1.7} />
        </span>
        <h1 className="auth-return-title">{copy.title}</h1>
      </div>

      <p className="auth-return-desc">{copy.description}</p>
      {version ? (
        <p className="auth-return-note">{copy.versionLabel.replace("{version}", version)}</p>
      ) : null}

      <div className="auth-return-actions" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <a className="auth-return-primary" href={deepLink}>
          <BottegaMarkIcon height={15} />
          <span>{copy.openBottega}</span>
        </a>
        <button type="button" className="auth-return-store-btn" onClick={() => void handleCopy()}>
          <span>{copied ? copy.copiedLink : copy.copyLink}</span>
        </button>
      </div>

      <p className="auth-return-note">{copy.verificationNote}</p>

      <div className="auth-return-mobile">
        <p className="auth-return-mobile-copy">{copy.fallbackCopy}</p>
        <div className="auth-return-stores">
          <a className="auth-return-store-btn" href={downloadHref}>
            <span>{copy.downloadBottega}</span>
          </a>
        </div>
      </div>
    </section>
  );
}
