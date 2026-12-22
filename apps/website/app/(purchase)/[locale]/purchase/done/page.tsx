/**
 * [INPUT]: Uses locale validation, localized return-page metadata, and PurchaseDonePageView
 * [OUTPUT]: Statically renders the four locale-prefixed pages where Bottega Connect's checkout returns the buyer
 * [POS]: App-facing return route at /[locale]/purchase/done/, excluded from the sitemap, search indexing, and website analytics
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { PurchaseDonePageView } from "@/components/pages/purchase-done-page";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildReturnPageMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  return buildReturnPageMetadata(getCatalog(locale).purchaseDone);
}

export default async function LocalizedPurchaseDonePage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <PurchaseDonePageView locale={locale} />;
}
