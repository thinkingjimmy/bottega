/**
 * [INPUT]: Uses the English catalog, Compare catalog, canonical metadata, and CompareHubPageView.
 * [OUTPUT]: Statically renders the unprefixed English Compare hub page at /compare/.
 * [POS]: Canonical English and x-default Compare hub route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CompareHubPageView } from "@/components/compare/compare-hub-page";
import { getCompareCatalog } from "@/lib/compare";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

const catalog = getCatalog("en");
const compare = getCompareCatalog("en");

export const metadata = buildMetadata({
  locale: "en",
  logicalPath: "/compare/",
  title: compare.hub.metaTitle,
  description: compare.hub.metaDescription,
  catalog,
});

export default function EnglishCompareHubPage() {
  return <CompareHubPageView locale="en" />;
}
