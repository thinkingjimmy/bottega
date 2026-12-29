"use client";

/**
 * [INPUT]: An official package identifier, localized copy, the browser's version query and a desktop download link.
 * [OUTPUT]: One desktop handoff attempt, a manual return, a shareable installation link and confirmation guidance.
 * [POS]: The website opens the review screen. Only Bottega Desktop can verify and install the package.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  buildCanonicalInstallLink,
  buildWebsiteAppInstallDeepLink,
  readInstallVersionParam,
  type InstallableAppPackageId,
} from "@/lib/apps/install-link";
import type { SiteCatalog } from "@/lib/i18n";
import { BottegaMarkIcon } from "../bottega-mark";
import { DesktopHandoff, OpenBottegaLink } from "../desktop-handoff";
import { D, Stroke } from "../icons";

const NARROW = "(max-width: 640px)";
function subscribe(onChange: () => void) {
  const media = window.matchMedia(NARROW);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isPhoneLayout() {
  return (
    window.matchMedia(NARROW).matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

const packageNames: Record<InstallableAppPackageId, string> = { "x-reader": "X Reader" };

export function AppInstallHandoff({
  packageId,
  copy,
  downloadHref,
}: {
  packageId: InstallableAppPackageId;
  copy: SiteCatalog["appInstall"];
  downloadHref: string;
}) {
  const mobile = useSyncExternalStore(subscribe, isPhoneLayout, () => null);
  const search = mobile === null ? "" : window.location.search;
  const version = readInstallVersionParam(search);
  const deepLink = buildWebsiteAppInstallDeepLink(packageId, search);
  const canonicalLink = buildCanonicalInstallLink(packageId, search);
  const [launch, setLaunch] = useState<"ready" | "opening" | "attempted">("ready");

  useEffect(() => {
    if (launch === "attempted") return;
    if (launch === "opening") {
      const help = window.setTimeout(() => setLaunch("attempted"), 1200);
      return () => window.clearTimeout(help);
    }

    // Only on arrival. An early click cancels the timer, and resizing never schedules a launch.
    if (isPhoneLayout()) return;
    const attempt = window.setTimeout(() => {
      if (isPhoneLayout()) return;
      setLaunch("opening");
      window.location.assign(buildWebsiteAppInstallDeepLink(packageId, window.location.search));
    }, 150);
    return () => window.clearTimeout(attempt);
  }, [launch, packageId]);

  return (
    <DesktopHandoff className="handoff-install" pending={mobile === null}>
      <div className="handoff-object handoff-parcel" aria-hidden="true">
        <div className="handoff-crate">
          <i className="handoff-lid" />
          <i className="handoff-box-left" />
          <i className="handoff-box-right" />
          <i className="handoff-tape" />
          <i className="handoff-stamp">
            <BottegaMarkIcon />
          </i>
          <i className="handoff-barcode" />
        </div>
      </div>
      <p className="handoff-package-name">
        <span>{packageNames[packageId]}</span>
        {version && (
          <span className="handoff-version">{copy.versionLabel.replace("{version}", version)}</span>
        )}
      </p>
      <h1>{mobile ? copy.mobile : copy.title}</h1>
      <p className="handoff-explain">
        {mobile ? (
          <>
            <span className="handoff-send">{copy.send}</span> {copy.path}
          </>
        ) : (
          copy.confirm
        )}
      </p>
      <div className="handoff-actions">
        {!mobile && (
          <OpenBottegaLink
            href={deepLink}
            label={copy.openBottega}
            opening={copy.opening}
            autoOpening={launch === "opening"}
            onAttempt={() => setLaunch("attempted")}
          />
        )}
        <CopyInstallLink link={canonicalLink} copy={copy} primary={!!mobile} />
      </div>
      {!mobile && launch === "attempted" && (
        <p className="handoff-hint handoff-install-help">{copy.paste}</p>
      )}
      <details className="handoff-review">
        <summary>
          {copy.before}
          <Stroke d={D.chevronDown} size={14} />
        </summary>
        <div className="handoff-review-copy">
          <p>{copy.description}</p>
          <p>{copy.verificationNote}</p>
        </div>
      </details>
      <p className="handoff-download-fallback">
        <span>{copy.missing}</span>
        <a className="handoff-get-link" href={downloadHref}>
          {copy.downloadBottega}
          <Stroke d={D.arrowRight} size={14} />
        </a>
      </p>
    </DesktopHandoff>
  );
}

function CopyInstallLink({
  link,
  copy,
  primary,
}: {
  link: string;
  copy: SiteCatalog["appInstall"];
  primary: boolean;
}) {
  const [feedback, setFeedback] = useState<"idle" | "copied" | "manual">("idle");
  const reset = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reset.current), []);
  const copied = feedback === "copied";

  async function handleCopy() {
    window.clearTimeout(reset.current);
    try {
      await navigator.clipboard.writeText(link);
      setFeedback("copied");
      reset.current = window.setTimeout(() => setFeedback("idle"), 2200);
    } catch {
      setFeedback("manual");
    }
  }

  return (
    <>
      <button
        type="button"
        className={`handoff-key handoff-copy-key ${primary ? "handoff-primary" : "handoff-secondary"}`}
        data-copied={copied}
        onClick={() => void handleCopy()}
      >
        <span className="handoff-copy-rest">
          <Stroke d={D.copy} />
          {copy.copyLink}
        </span>
        <span className="handoff-copy-done">
          <Stroke d={D.check} />
          {copy.copiedLink}
        </span>
      </button>
      {feedback === "manual" && (
        <label className="handoff-copy-manual">
          {copy.copyManually}
          <input readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </>
  );
}
