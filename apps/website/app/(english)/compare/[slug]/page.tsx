/**
 * [INPUT]: Uses COMPARE_SLUGS, English compare/site catalogs, canonical metadata, and CompareDetailPageView.
 * [OUTPUT]: Statically renders the four unprefixed English competitor comparison routes.
 * [POS]: Canonical English and x-default /compare/[slug]/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CompareDetailPageView } from "@/components/compare/compare-detail-page";
import { COMPARE_SLUGS, compareBySlug } from "@/lib/compare";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => COMPARE_SLUGS.map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const catalog = getCatalog("en");
  const match = compareBySlug("en", (await params).slug);
  if (!match) return {};
  return buildMetadata({
    locale: "en",
    logicalPath: `/compare/${match.slug}/`,
    title: match.entry.metaTitle,
    description: match.entry.metaDescription,
    catalog,
  });
}

export default async function EnglishCompareDetailPage({ params }: Props) {
  return <CompareDetailPageView locale="en" slug={(await params).slug} />;
}
