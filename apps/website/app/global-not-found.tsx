/**
 * [INPUT]: Uses the shared document, localized navigation, footer and 404 copy.
 * [OUTPUT]: Exports the site's single static not-found document without analytics.
 * [POS]: Fallback for unmatched paths across the website's separate root layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import "./globals.css";
import { featuresFor } from "@/components/features/catalog";
import { NotFoundPage } from "@/components/pages/not-found-page";
import { SiteDocument } from "@/components/site-document";
import { buildSiteFooterCopy } from "@/components/site-footer";
import { DEFAULT_LOCALE, getCatalog, LOCALES } from "@/lib/i18n";

export const metadata = {
  title: `404 · ${getCatalog(DEFAULT_LOCALE).notFound.message}`,
};

export default function GlobalNotFound() {
  const translations = LOCALES.map((locale) => {
    const catalog = getCatalog(locale);
    return {
      locale,
      ...catalog.notFound,
      nav: catalog.nav,
      download: catalog.download,
      features: featuresFor(catalog).map(({ slug, label, menuCopy }) => ({
        slug,
        label,
        menuCopy,
      })),
      footer: buildSiteFooterCopy(locale, catalog),
    };
  });

  return (
    <SiteDocument locale={DEFAULT_LOCALE} analytics={false}>
      <NotFoundPage translations={translations} />
    </SiteDocument>
  );
}
