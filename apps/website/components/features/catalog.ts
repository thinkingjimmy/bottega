/**
 * [INPUT]: Uses SiteCatalog feature copy for feature pages and navigation
 * [OUTPUT]: Exports stable feature identities, localized feature records, slug lookup, and public types
 * [POS]: Assembly boundary shared by home CTAs, header, sidebar, metadata, and feature pages
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";

export const FEATURE_SLUGS = ["why-all-in-one", "remote-control"] as const;
export type FeatureSlug = (typeof FEATURE_SLUGS)[number];

export type FeatureRecord = {
  slug: FeatureSlug;
  label: string;
  menuCopy: string;
  deck: string;
};

export function featuresFor(catalog: SiteCatalog): FeatureRecord[] {
  return FEATURE_SLUGS.map((slug) => {
    const { label, menuCopy, deck } = catalog.features[slug];
    return { slug, label, menuCopy, deck };
  });
}

export const featureBySlug = (catalog: SiteCatalog, slug: string) =>
  featuresFor(catalog).find((feature) => feature.slug === slug);
