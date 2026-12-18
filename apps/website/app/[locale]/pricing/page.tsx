/**
 * [INPUT]: Uses locale validation, localized pricing metadata, and PricingPageView
 * [OUTPUT]: Statically renders four canonical locale-prefixed pricing pages
 * [POS]: Canonical non-English pricing route at /[locale]/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { PricingPageView } from "@/components/pages/pricing-page";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";
import { getPricingCatalog } from "@/lib/pricing";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  const pricing = getPricingCatalog(locale);
  return buildMetadata({
    locale,
    logicalPath: "/pricing/",
    title: pricing.metaTitle,
    description: pricing.metaDescription,
    catalog,
  });
}

export default async function LocalizedPricingPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <PricingPageView locale={locale} />;
}
