/**
 * [INPUT]: Uses the English catalog, canonical metadata, and TermsPageView
 * [OUTPUT]: Statically renders the unprefixed English terms of service page
 * [POS]: Canonical English and x-default terms of service entry
 * [PROTOCOL]: Update this header when making changes.
 */

import { TermsPageView } from "@/components/pages/terms-page";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

const catalog = getCatalog("en");
export const metadata = buildMetadata({
  locale: "en",
  logicalPath: "/terms-of-service/",
  title: catalog.terms.metaTitle,
  description: catalog.terms.metaDescription,
  catalog,
});

export default function EnglishTermsPage() {
  return <TermsPageView locale="en" />;
}
