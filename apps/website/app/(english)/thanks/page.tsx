/**
 * [INPUT]: Uses the English catalog, canonical metadata, and ThanksPageView.
 * [OUTPUT]: Statically renders the unprefixed English Special Thanks page.
 * [POS]: Canonical English and x-default Special Thanks route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ThanksPageView } from "@/components/pages/thanks-page";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

const catalog = getCatalog("en");
export const metadata = buildMetadata({
  locale: "en",
  logicalPath: "/thanks/",
  title: catalog.thanks.metaTitle,
  description: catalog.thanks.metaDescription,
  catalog,
});

export default function EnglishThanksPage() {
  return <ThanksPageView locale="en" />;
}
