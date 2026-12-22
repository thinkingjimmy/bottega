/**
 * [INPUT]: Uses the English catalog, return-page metadata, and PurchaseDonePageView
 * [OUTPUT]: Statically renders the unprefixed English page where Bottega Connect's checkout returns the buyer
 * [POS]: App-facing return route at /purchase/done/, excluded from the sitemap, search indexing, and website analytics
 * [PROTOCOL]: Update this header when making changes.
 */

import { PurchaseDonePageView } from "@/components/pages/purchase-done-page";
import { getCatalog } from "@/lib/i18n";
import { buildReturnPageMetadata } from "@/lib/i18n/metadata";

export const metadata = buildReturnPageMetadata(getCatalog("en").purchaseDone);

export default function EnglishPurchaseDonePage() {
  return <PurchaseDonePageView locale="en" />;
}
