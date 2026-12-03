/**
 * [INPUT]: Uses locale/feature static params, localized metadata, and FeaturePageView
 * [OUTPUT]: Statically renders sixteen canonical locale-prefixed feature pages
 * [POS]: Canonical non-English feature route
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { FeaturePageView } from "@/components/pages/feature-page";
import { FEATURE_SLUGS, featureBySlug, featureOpenGraphImage } from "@/components/features/catalog";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string; slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => FEATURE_SLUGS.map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  const feature = featureBySlug(catalog, values.slug);
  if (!feature) return {};
  return buildMetadata({
    locale,
    logicalPath: `/features/${feature.slug}/`,
    title: catalog.features[feature.slug].metaTitle,
    description: catalog.features[feature.slug].metaDescription,
    catalog,
    image: featureOpenGraphImage(feature),
  });
}

export default async function LocalizedFeaturePage({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale || !FEATURE_SLUGS.includes(values.slug as (typeof FEATURE_SLUGS)[number])) notFound();
  return <FeaturePageView locale={locale} slug={values.slug} />;
}
