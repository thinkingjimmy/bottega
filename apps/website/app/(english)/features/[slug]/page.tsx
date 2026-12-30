/**
 * [INPUT]: Uses feature static params, the English catalog, canonical metadata, and FeaturePageView
 * [OUTPUT]: Statically renders the unprefixed English routes in the feature catalog
 * [POS]: Canonical English and x-default feature entry
 * [PROTOCOL]: Update this header when making changes.
 */

import { FeaturePageView } from "@/components/pages/feature-page";
import { FEATURE_SLUGS, featureBySlug } from "@/components/features/catalog";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => FEATURE_SLUGS.map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const catalog = getCatalog("en");
  const feature = featureBySlug(catalog, (await params).slug);
  if (!feature) return {};
  return buildMetadata({
    locale: "en",
    logicalPath: `/features/${feature.slug}/`,
    title: catalog.features[feature.slug].metaTitle,
    description: catalog.features[feature.slug].metaDescription,
    catalog,
  });
}

export default async function EnglishFeaturePage({ params }: Props) {
  return <FeaturePageView locale="en" slug={(await params).slug} />;
}
