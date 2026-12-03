/**
 * [INPUT]: Uses locale validation, localized Compare hub metadata, and CompareHubPageView.
 * [OUTPUT]: Statically renders four canonical locale-prefixed Compare hub pages.
 * [POS]: Canonical non-English /{locale}/compare/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { CompareHubPageView } from "@/components/compare/compare-hub-page";
import { getCompareCatalog } from "@/lib/compare";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  const compare = getCompareCatalog(locale);
  return buildMetadata({
    locale,
    logicalPath: "/compare/",
    title: compare.hub.metaTitle,
    description: compare.hub.metaDescription,
    catalog,
  });
}

export default async function LocalizedCompareHubPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <CompareHubPageView locale={locale} />;
}
