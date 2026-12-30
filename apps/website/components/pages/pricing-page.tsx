/**
 * [INPUT]: Uses Locale, localizedPath, SiteCatalog, PricingCatalog, DownloadButton, PricingShowcase, PricingFaq, PageStructuredData, and shared chrome
 * [OUTPUT]: Exports PricingPageView composing the 4-section Atelier Tactile Bottega pricing page across all five locales
 * [POS]: Locale-neutral pricing page composition rendered by app/(english)/pricing and app/[locale]/pricing
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/pricing.css";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { getPricingCatalog } from "@/lib/pricing";
import { DownloadButton } from "../download";
import { featuresFor } from "../features/catalog";
import { PricingFaq } from "../pricing/pricing-faq";
import { PricingShowcase } from "../pricing/pricing-showcase";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { PageStructuredData } from "./structured-data";

const LOGICAL_PATH = "/pricing/";

export function PricingPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = getPricingCatalog(locale);

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={LOGICAL_PATH}
        catalog={catalog}
        title={copy.metaTitle}
        description={copy.metaDescription}
      />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={LOGICAL_PATH}
      />

      <main className="pricing-page">
        <PricingShowcase
          copy={copy}
          downloadAction={<DownloadButton copy={catalog.download} variant="hero" />}
          whyWeChargeHref={localizedPath(locale, "/blog/why-we-charge/")}
        />
        <PricingFaq locale={locale} copy={copy.faq} />
      </main>

      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
