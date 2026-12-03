/**
 * [INPUT]: Uses the English catalog, canonical metadata, and PrivacyPageView
 * [OUTPUT]: Statically renders the unprefixed English privacy page
 * [POS]: Canonical English and x-default privacy entry; the apps link to this path
 * [PROTOCOL]: Update this header when making changes.
 */

import { PrivacyPageView } from "@/components/pages/privacy-page";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

const catalog = getCatalog("en");
export const metadata = buildMetadata({
  locale: "en",
  logicalPath: "/privacy-policy/",
  title: catalog.privacy.metaTitle,
  description: catalog.privacy.metaDescription,
  catalog,
});

export default function EnglishPrivacyPage() {
  return <PrivacyPageView locale="en" />;
}
