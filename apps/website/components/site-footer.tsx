/**
 * [INPUT]: Localized site and comparison catalogs, route, optional download invitation and SiteFooterView.
 * [OUTPUT]: SiteFooter with or without DownloadSection, and buildSiteFooterCopy for client pages.
 * [POS]: Resolves footer labels and composes the page ending on the server.
 * [PROTOCOL]: Update this header when making changes.
 */

import { COMPARE_SLUGS, getCompareCatalog, type CompareSlug } from "@/lib/compare";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { DownloadSection } from "./download-section";
import { FEATURE_SLUGS, type FeatureSlug } from "./features/catalog";
import { SiteFooterView, type SiteFooterCopy } from "./site-footer-view";

export function buildSiteFooterCopy(
  locale: Locale,
  catalog: Pick<SiteCatalog, "footer" | "features" | "language" | "theme">,
): SiteFooterCopy {
  const compare = getCompareCatalog(locale);
  const featureLabels = Object.fromEntries(
    FEATURE_SLUGS.map((slug) => [slug, catalog.features[slug].label]),
  ) as Record<FeatureSlug, string>;
  const compareLabels = Object.fromEntries(
    COMPARE_SLUGS.map((slug) => [slug, compare.pages[slug].navLabel]),
  ) as Record<CompareSlug, string>;

  return {
    footer: catalog.footer,
    featureLabels,
    compareLabels,
    language: catalog.language,
    theme: catalog.theme,
  };
}

export function SiteFooter({
  locale,
  logicalPath,
  catalog,
  download,
}: {
  locale: Locale;
  logicalPath: string;
  catalog: SiteCatalog;
  download?: true | Pick<SiteCatalog["downloadSection"], "title" | "description">;
}) {
  return (
    <SiteFooterView
      locale={locale}
      logicalPath={logicalPath}
      copy={buildSiteFooterCopy(locale, catalog)}
    >
      {download && (
        <DownloadSection catalog={catalog} closing={download === true ? undefined : download} />
      )}
    </SiteFooterView>
  );
}
