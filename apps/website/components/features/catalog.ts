/**
 * [INPUT]: Uses SiteCatalog feature copy for feature pages and navigation
 * [OUTPUT]: Exports stable feature identities, localized feature records, slug lookup, and public types
 * [POS]: Assembly boundary shared by home CTAs, header, sidebar, metadata, and feature pages
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";

export const FEATURE_SLUGS = ["why-all-in-one", "remote-control", "review-ui"] as const;
export type FeatureSlug = (typeof FEATURE_SLUGS)[number];

type FeatureIdentity = {
  slug: FeatureSlug;
  label: string;
  menuCopy: string;
  deck: string;
};

export type AllInOneFeatureRecord = FeatureIdentity & {
  slug: "why-all-in-one";
  layout: "all-in-one";
  titleLines: readonly [string, string];
};

export type RemoteControlFeatureRecord = FeatureIdentity & {
  slug: "remote-control";
  layout: "remote-control";
  title: string;
};

export type ReviewUiFeatureRecord = FeatureIdentity & {
  slug: "review-ui";
  layout: "review-ui";
  title: string;
};

export type FeatureRecord =
  | AllInOneFeatureRecord
  | RemoteControlFeatureRecord
  | ReviewUiFeatureRecord;

export function featuresFor(catalog: SiteCatalog): FeatureRecord[] {
  const whyAllInOne = catalog.features["why-all-in-one"];
  const remoteControl = catalog.features["remote-control"];
  const reviewUi = catalog.features["review-ui"];
  return [
    {
      slug: "why-all-in-one",
      layout: "all-in-one",
      label: whyAllInOne.label,
      menuCopy: whyAllInOne.menuCopy,
      titleLines: catalog.home.workflow.title,
      deck: whyAllInOne.deck,
    },
    {
      slug: "remote-control",
      layout: "remote-control",
      label: remoteControl.label,
      menuCopy: remoteControl.menuCopy,
      title: remoteControl.title,
      deck: remoteControl.deck,
    },
    {
      slug: "review-ui",
      layout: "review-ui",
      label: reviewUi.label,
      menuCopy: reviewUi.menuCopy,
      title: reviewUi.title,
      deck: reviewUi.deck,
    },
  ];
}

export const featureBySlug = (catalog: SiteCatalog, slug: string) =>
  featuresFor(catalog).find((feature) => feature.slug === slug);
