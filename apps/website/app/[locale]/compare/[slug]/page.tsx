/**
 * [INPUT]: Uses locale and COMPARE_SLUGS static params, localized Compare metadata, and CompareDetailPageView.
 * [OUTPUT]: Statically renders sixteen canonical locale-prefixed competitor comparison pages.
 * [POS]: Canonical non-English /{locale}/compare/[slug]/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { CompareDetailPageView } from "@/components/compare/compare-detail-page";
import { COMPARE_SLUGS, compareBySlug, isCompareSlug } from "@/lib/compare";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string; slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => COMPARE_SLUGS.map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  const match = compareBySlug(locale, values.slug);
  if (!match) return {};
  return buildMetadata({
    locale,
    logicalPath: `/compare/${match.slug}/`,
    title: match.entry.metaTitle,
    description: match.entry.metaDescription,
    catalog,
  });
}

export default async function LocalizedCompareDetailPage({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale || !isCompareSlug(values.slug)) notFound();
  return <CompareDetailPageView locale={locale} slug={values.slug} />;
}
