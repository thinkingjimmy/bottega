/**
 * [INPUT]: Uses next/link, Locale, localizedPath, SiteCatalog, PricingCatalog, the list prices, DownloadButton, ConnectDiagram, PricingFaq, LegalText, PageStructuredData, and shared chrome
 * [OUTPUT]: Exports PricingPageView composing the 4-section Bottega pricing page (including the why-we-charge editorial strip below the plan ledger) for all five locales
 * [POS]: Locale-neutral pricing page composition rendered by app/(english)/pricing and app/[locale]/pricing
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/pricing.css";
import Link from "next/link";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { getPricingCatalog } from "@/lib/pricing";
import { listPrice } from "@/lib/pricing/prices";
import { RELEASES_URL } from "@/lib/release";
import { DownloadButton } from "../download";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { ConnectDiagram } from "../pricing/connect-diagram";
import { PricingFaq } from "../pricing/pricing-faq";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { LegalText } from "./legal-text";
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
        {/* 1. Hero Section */}
        <section className="pricing-hero" id="top" aria-labelledby="pricing-hero-title">
          <h1 id="pricing-hero-title">{copy.hero.title}</h1>
          <p className="pricing-hero-description">{copy.hero.description}</p>
          <div className="pricing-hero-actions">
            <DownloadButton copy={catalog.download} variant="hero" />
          </div>
          <p className="pricing-hero-note">{copy.hero.note}</p>
        </section>

        {/* 2. Pricing Plans */}
        <section className="pricing-plans-band" id="plans" aria-label={copy.metaTitle}>
          <div className="pricing-plans-grid">
            {copy.plans.map((plan) => (
              <article key={plan.id} className={`pricing-plan-card pricing-plan-card--${plan.id}`}>
                <div className="pricing-plan-body">
                  <div className="pricing-plan-head">
                    <div className="pricing-plan-title-row">
                      <h2>{plan.name}</h2>
                      {plan.badge ? <span className="pricing-plan-badge">{plan.badge}</span> : null}
                    </div>
                    <p className="pricing-plan-summary">{plan.summary}</p>
                  </div>

                  <div className="pricing-plan-price">
                    <span className="pricing-plan-amount">{listPrice(plan.id)}</span>
                    <span className="pricing-plan-unit">{plan.unit}</span>
                  </div>

                  <ul className="pricing-plan-features">
                    {plan.features.map((feature) => (
                      <li
                        key={feature.text}
                        className={`pricing-plan-feature pricing-plan-feature--${feature.kind}`}
                      >
                        <span className="pricing-plan-check" aria-hidden="true">
                          {feature.kind === "excluded" ? (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            >
                              <path d="M5 12h14" />
                            </svg>
                          ) : (
                            <Stroke d={D.check} size={18} width={2.2} />
                          )}
                        </span>
                        <span>
                          <LegalText text={feature.text} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pricing-plan-foot">
                  <a
                    className={`pricing-plan-cta pricing-plan-cta--${plan.id}`}
                    href={RELEASES_URL}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {plan.cta}
                  </a>
                </div>
              </article>
            ))}
          </div>

          <div className="pricing-why-strip">
            <p className="pricing-why-copy">
              <strong>{copy.whyWeCharge.lead}</strong> {copy.whyWeCharge.body}
            </p>
            <Link className="pricing-why-link" href={localizedPath(locale, "/blog/why-we-charge/")}>
              <span>{copy.whyWeCharge.cta}</span>
              <Stroke d={D.arrowRight} size={14} width={1.9} />
            </Link>
          </div>
        </section>

        {/* 3. Visual Explanation of Bottega Connect */}
        <ConnectDiagram copy={copy.connect} />

        {/* 4. FAQ Section */}
        <PricingFaq locale={locale} copy={copy.faq} />
      </main>

      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
