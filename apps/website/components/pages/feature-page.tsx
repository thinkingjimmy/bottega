/**
 * [INPUT]: Uses locale/slug, localized feature copy, routes/features.css, page structured data, DemoData, landing showcase articles, DownloadSection, and site chrome.
 * [OUTPUT]: Exports FeaturePageView rendering homepage-style static landing pages with closing DownloadSection for all localized feature routes.
 * [POS]: Locale-neutral feature landing page composition with All-in-one, Remote Control, and Review UI branches.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/features.css";
import { notFound } from "next/navigation";
import { createDemoData } from "@/lib/agents";
import { getCatalog, type Locale } from "@/lib/i18n";
import { DownloadSection } from "../download-section";
import { AllInOneFeatureArticle } from "../features/all-in-one-feature-article";
import { RemoteControlFeatureArticle } from "../features/remote-control-feature-article";
import { ReviewUiFeatureArticle } from "../features/review-ui-feature-article";
import { featureBySlug, featuresFor } from "../features/catalog";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { PageStructuredData } from "./structured-data";

export function FeaturePageView({ locale, slug }: { locale: Locale; slug: string }) {
  const catalog = getCatalog(locale);
  const features = featuresFor(catalog);
  const feature = featureBySlug(catalog, slug);
  if (!feature) notFound();
  const demo = createDemoData(catalog);
  const logicalPath = `/features/${feature.slug}/`;

  const closing = catalog.features.allInOneArticle.end;
  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={catalog}
        title={catalog.features[feature.slug].metaTitle}
        description={catalog.features[feature.slug].metaDescription}
      />
      <SiteHeader locale={locale} catalog={catalog} features={features} currentPath={logicalPath} />
      {feature.layout === "all-in-one" ? (
        <AllInOneFeatureArticle
          copy={catalog.features.allInOneArticle}
          deck={feature.deck}
          chrome={catalog.demo.chrome}
          footer={catalog.demo.sidebarFooter}
          download={catalog.download}
        />
      ) : feature.layout === "remote-control" ? (
        <RemoteControlFeatureArticle catalog={catalog} locale={locale} />
      ) : (
        <ReviewUiFeatureArticle feature={feature} catalog={catalog} demo={demo} locale={locale} />
      )}
      <DownloadSection
        catalog={
          feature.layout === "all-in-one"
            ? {
                download: catalog.download,
                downloadSection: {
                  ...catalog.downloadSection,
                  title: closing[0],
                  description: closing[1],
                },
              }
            : catalog
        }
      />
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
