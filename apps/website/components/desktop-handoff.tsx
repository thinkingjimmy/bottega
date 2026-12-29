"use client";

/**
 * [INPUT]: Screen content, a validated desktop URL, the localized action label and shared brand assets.
 * [OUTPUT]: The common return layout, application badge and manual desktop handoff link.
 * [POS]: Shared by the sign-in, checkout and app installation routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { BottegaMarkIcon } from "./bottega-mark";
import { Stroke } from "./icons";

export function DesktopHandoff({
  className = "",
  pending,
  children,
}: {
  className?: string;
  pending?: boolean;
  children: ReactNode;
}) {
  return (
    <main className={`site-hero handoff ${className}`}>
      <div className="hero-atelier-sky hero-atelier-dots" aria-hidden="true" />
      <section
        className="handoff-message"
        aria-live="polite"
        data-pending={pending ? "" : undefined}
      >
        {children}
      </section>
    </main>
  );
}

export function AppBadge({ state }: { state: "signed-in" | "failed" | "unknown" }) {
  return (
    <div className="handoff-object" aria-hidden="true">
      <span className="handoff-app-face">
        <Image src="/app-icon.png" alt="" width={84} height={84} />
      </span>
      {state === "unknown" ? (
        <span className="handoff-seal handoff-slate">
          <Stroke d="M19 6v8H4m5.5-5.5L4 14l5.5 5.5" width={2.4} />
        </span>
      ) : state === "failed" ? (
        <span className="handoff-seal handoff-copper">
          <Stroke d="M12 5v8m0 5h.01" width={3.3} />
        </span>
      ) : (
        <CheckSeal />
      )}
    </div>
  );
}

export function CheckSeal() {
  return (
    <span className="handoff-seal">
      <Stroke d="m5.3 12.5 4.3 4.25 9.35-10" width={3.2} />
    </span>
  );
}

export function OpenBottegaLink({
  href,
  label,
  opening,
  autoOpening = false,
  onAttempt,
}: {
  href: string;
  label: string;
  opening: string;
  autoOpening?: boolean;
  onAttempt: () => void;
}) {
  const [manual, setManual] = useState(false);
  const busy = manual || autoOpening;
  // A browser cannot confirm the app opened. Leave the link available for another attempt.
  useEffect(() => {
    if (!manual) return;
    const timer = window.setTimeout(() => setManual(false), 1200);
    return () => window.clearTimeout(timer);
  }, [manual]);

  return (
    <a
      className="handoff-key handoff-primary"
      href={href}
      aria-busy={busy}
      onClick={() => {
        setManual(true);
        onAttempt();
      }}
    >
      {busy ? (
        <span className="handoff-busy" aria-hidden="true" />
      ) : (
        <BottegaMarkIcon height={20} />
      )}
      <span>{busy ? opening : label}</span>
    </a>
  );
}
