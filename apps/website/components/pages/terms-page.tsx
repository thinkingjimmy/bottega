/**
 * [INPUT]: Uses the localized terms, public section anchors and the shared legal page.
 * [OUTPUT]: Renders the terms of service with an illustrated link to the first section.
 * [POS]: Public terms page for all website locales, including the refund anchor used by Pricing.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale } from "@/lib/i18n";
import { LegalPage } from "./legal-page";
import art from "./legal-art.module.css";

const SECTIONS = [
  { id: "scope" },
  { id: "usage-rules" },
  { id: "licenses" },
  { id: "billing" },
  { id: "refunds" },
  { id: "breach" },
  { id: "liability" },
  { id: "changes" },
] as const;

export function TermsPageView({ locale }: { locale: Locale }) {
  return (
    <LegalPage locale={locale} kind="terms" sections={SECTIONS} illustrationTarget="scope">
      <span className={art.papers} aria-hidden="true">
        <i className={art.back} />
        <i className={art.front}>
          <i className={art.rules} />
          <svg viewBox="0 0 45 20" fill="none">
            <path
              d="M2 14C7 11 20 0 16 2S4 17 8 17C10 17 17 7 19 7C21 7 14 16 16 15L25 9C29 7 19 15 36 11M26 16L42 13"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </i>
        <i className={art.ribbon} />
      </span>
    </LegalPage>
  );
}
