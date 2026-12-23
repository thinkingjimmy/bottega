/**
 * [INPUT]: Localized section title, summary body, CTA label, locale path helper, and shared arrow icon.
 * [OUTPUT]: Renders the dedicated Design & experience section on /compare/t3-code/ with a left-side abstract order SVG and right-side guidance copy + button to /design-notes/.
 * [POS]: Comparison detail section bridging Bottega vs T3 Code to Design Notes without duplicating note content.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";

function CalmOrderArtwork() {
  return (
    <svg viewBox="0 0 320 168" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <line x1="160" y1="20" x2="160" y2="148" stroke="var(--line)" />

      {/* Left: scattered, tilted blocks */}
      <rect
        x="22"
        y="28"
        width="52"
        height="28"
        rx="6"
        fill="var(--card)"
        stroke="var(--line-2)"
        transform="rotate(-3 48 42)"
      />
      <rect
        x="82"
        y="34"
        width="56"
        height="22"
        rx="6"
        fill="var(--card)"
        stroke="var(--line)"
        transform="rotate(2 110 45)"
      />
      <rect
        x="30"
        y="66"
        width="64"
        height="32"
        rx="6"
        fill="var(--card)"
        stroke="var(--line)"
        transform="rotate(1.5 62 82)"
      />
      <rect
        x="102"
        y="68"
        width="40"
        height="44"
        rx="6"
        fill="var(--card)"
        stroke="var(--line-2)"
        transform="rotate(-2.5 122 90)"
      />
      <rect
        x="24"
        y="110"
        width="46"
        height="26"
        rx="6"
        fill="var(--card)"
        stroke="var(--line)"
        transform="rotate(2.5 47 123)"
      />
      <rect
        x="78"
        y="116"
        width="58"
        height="20"
        rx="6"
        fill="var(--card)"
        stroke="var(--line)"
        transform="rotate(-1.5 107 126)"
      />
      <rect
        x="30"
        y="37"
        width="24"
        height="3.5"
        rx="1.75"
        fill="var(--line-2)"
        transform="rotate(-3 48 42)"
      />
      <rect
        x="40"
        y="77"
        width="38"
        height="3.5"
        rx="1.75"
        fill="var(--line-2)"
        transform="rotate(1.5 62 82)"
      />
      <rect
        x="40"
        y="85"
        width="24"
        height="3.5"
        rx="1.75"
        fill="var(--line)"
        transform="rotate(1.5 62 82)"
      />

      {/* Right: aligned calm composition */}
      <rect
        x="184"
        y="28"
        width="112"
        height="112"
        rx="12"
        fill="var(--card)"
        stroke="var(--line-2)"
      />
      <rect x="198" y="42" width="46" height="6" rx="3" fill="var(--ink)" />
      <rect x="198" y="54" width="84" height="4.5" rx="2.25" fill="var(--line-2)" />
      <rect x="198" y="64" width="64" height="4.5" rx="2.25" fill="var(--line)" />
      <line x1="198" y1="80" x2="282" y2="80" stroke="var(--line)" />
      <rect
        x="198"
        y="92"
        width="38"
        height="34"
        rx="7"
        fill="var(--ground)"
        stroke="var(--line)"
      />
      <rect
        x="244"
        y="92"
        width="38"
        height="34"
        rx="7"
        fill="var(--ground)"
        stroke="var(--line)"
      />
      <circle cx="217" cy="109" r="5" fill="var(--accent)" />
      <rect x="253" y="106" width="20" height="6" rx="3" fill="var(--ink)" opacity="0.82" />
    </svg>
  );
}

export function CompareDesignSection({
  locale,
  title,
  body,
  ctaLabel,
}: {
  locale: Locale;
  title: string;
  body: string;
  ctaLabel: string;
}) {
  return (
    <section className="compare-section" id="design">
      <h2>{title}</h2>
      <div className="compare-design-card">
        <div className="compare-design-artwork" aria-hidden="true">
          <CalmOrderArtwork />
        </div>
        <div className="compare-design-copy">
          <p>{body}</p>
          <Link className="compare-design-cta" href={localizedPath(locale, "/design-notes/")}>
            <span>{ctaLabel}</span>
            <Stroke d={D.arrowRight} size={15} width={1.85} />
          </Link>
        </div>
      </div>
    </section>
  );
}
