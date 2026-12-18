/**
 * [INPUT]: Uses the English catalog, pricing catalog, canonical metadata, and PricingPageView
 * [OUTPUT]: Statically renders the unprefixed English pricing page
 * [POS]: Canonical English and x-default pricing entry at /pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import { PricingPageView } from "@/components/pages/pricing-page";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";
import { getPricingCatalog } from "@/lib/pricing";

const catalog = getCatalog("en");
const pricing = getPricingCatalog("en");

export const metadata = buildMetadata({
  locale: "en",
  logicalPath: "/pricing/",
  title: pricing.metaTitle,
  description: pricing.metaDescription,
  catalog,
});

export default function EnglishPricingPage() {
  return <PricingPageView locale="en" />;
}
