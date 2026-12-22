/**
 * [INPUT]: Uses one Locale, its SiteCatalog, PurchaseDoneStatus, the return-page stylesheet, and shared site chrome
 * [OUTPUT]: Exports PurchaseDonePageView: the page where Bottega Connect's checkout returns the buyer, for all five locales
 * [POS]: Locale-neutral composition of /purchase/done/; an app-facing return page, so it carries no structured data and no analytics
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/auth-return.css";
import { getCatalog, type Locale } from "@/lib/i18n";
import { featuresFor } from "../features/catalog";
import { PurchaseDoneStatus } from "../purchase/purchase-done-status";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";

const LOGICAL_PATH = "/purchase/done/";

export function PurchaseDonePageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);

  return (
    <div className="auth-return-page">
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <main className="auth-return-main">
        <PurchaseDoneStatus copy={catalog.purchaseDone} />
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
