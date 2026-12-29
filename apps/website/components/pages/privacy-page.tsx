/**
 * [INPUT]: Uses the localized privacy policy, its stable section anchors and the shared legal page.
 * [OUTPUT]: Renders the privacy statement with a folder link to the local storage section.
 * [POS]: Public privacy page for all website locales.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale } from "@/lib/i18n";
import { LegalPage } from "./legal-page";
import art from "./legal-art.module.css";

const SECTIONS = [
  { id: "collection" },
  { id: "local" },
  { id: "network" },
  { id: "website" },
  {
    id: "connect",
    // These entries in the longer Connect section also appear in the reading index.
    topics: {
      0: "plan",
      3: "purchase",
      5: "payment-details",
      9: "account-deletion",
      10: "questions",
    },
  },
] as const;

export function PrivacyPageView({ locale }: { locale: Locale }) {
  return (
    <LegalPage locale={locale} kind="privacy" sections={SECTIONS} illustrationTarget="local">
      <span className={art.folder} aria-hidden="true">
        <i className={art.tab} />
        <i className={art.sheet} />
        <i className={art.sheet} />
        <i className={art.pocket}>
          <i className={art.clasp} />
        </i>
      </span>
    </LegalPage>
  );
}
