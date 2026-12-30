/**
 * [INPUT]: Locale, localized comparison entries, page metadata and shared site chrome.
 * [OUTPUT]: Product links and the shared download band on the comparison overview.
 * [POS]: Server composition for the five localized /compare/ routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/compare/directory.css";
import { COMPARE_SLUGS, getCompareCatalog } from "@/lib/compare";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { ComparisonDirectory } from "./comparison-directory";

const LOGICAL_PATH = "/compare/";

export function CompareHubPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const { hub, pages } = getCompareCatalog(locale);
  const items = COMPARE_SLUGS.map((slug) => {
    const { competitor, cardSummary, shortSummary, title } = pages[slug];
    return {
      slug,
      competitor,
      cardSummary,
      shortSummary,
      title,
      href: localizedPath(locale, `/compare/${slug}/`),
    };
  });

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={LOGICAL_PATH}
        catalog={catalog}
        title={hub.metaTitle}
        description={hub.metaDescription}
      />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={LOGICAL_PATH}
      />
      <main className="site-hero compare-page compare-hub">
        <div className="hero-atelier-sky hero-atelier-dots" aria-hidden="true" />
        <ComparisonDirectory
          hub={hub}
          items={items}
          action={<DownloadButton copy={catalog.download} variant="hero" />}
        />
      </main>
      <DownloadSection catalog={catalog} />
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
