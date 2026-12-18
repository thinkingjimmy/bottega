"use client";

/**
 * [INPUT]: Uses PricingCatalog["faq"] copy, Locale, localizedPath, next/link, and LegalText for inline mailto rendering
 * [OUTPUT]: Exports PricingFaq: an open 2-column editorial FAQ grid with topic filter tabs and closing contact banner
 * [POS]: Section 4 of PricingPageView across all five localized pricing routes
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { useState } from "react";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import type { PricingCatalog, PricingFaqGroupId } from "@/lib/pricing";
import { LegalText } from "../pages/legal-text";

type FilterId = "all" | PricingFaqGroupId;

export function PricingFaq({ locale, copy }: { locale: Locale; copy: PricingCatalog["faq"] }) {
  const [filter, setFilter] = useState<FilterId>("all");
  const totalCount = copy.groups.reduce((sum, group) => sum + group.items.length, 0);
  const refundHref = `${localizedPath(locale, "/terms-of-service/")}#refunds`;

  const visibleGroups =
    filter === "all" ? copy.groups : copy.groups.filter((group) => group.id === filter);

  return (
    <section className="pricing-faq" id="faq" aria-labelledby="pricing-faq-title">
      <div className="pricing-faq-head">
        <div className="pricing-faq-intro">
          <h2 id="pricing-faq-title">{copy.title}</h2>
          <p>{copy.subtitle}</p>
        </div>

        <div className="pricing-segmented" role="group" aria-label={copy.filterLabel}>
          <button
            type="button"
            aria-pressed={filter === "all"}
            className={
              filter === "all" ? "pricing-segmented-btn is-active" : "pricing-segmented-btn"
            }
            onClick={() => setFilter("all")}
          >
            {`${copy.allTab} (${totalCount})`}
          </button>
          {copy.groups.map((group) => (
            <button
              type="button"
              key={group.id}
              aria-pressed={filter === group.id}
              className={
                filter === group.id ? "pricing-segmented-btn is-active" : "pricing-segmented-btn"
              }
              onClick={() => setFilter(group.id)}
            >
              {`${group.title} (${group.items.length})`}
            </button>
          ))}
        </div>
      </div>

      <div className="pricing-faq-groups">
        {visibleGroups.map((group) => (
          <div className="pricing-faq-group" key={group.id}>
            <h3>{group.title}</h3>
            <div className="pricing-faq-grid">
              {group.items.map((item) => (
                <article className="pricing-faq-entry" key={item.question}>
                  <h4>{item.question}</h4>
                  <p>
                    <LegalText text={item.answer} />
                    {item.refundLinkLabel ? (
                      <>
                        {" "}
                        <Link className="pricing-inline-link" href={refundHref}>
                          {item.refundLinkLabel}
                        </Link>
                      </>
                    ) : null}
                  </p>
                </article>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="pricing-contact-strip">
        <div className="pricing-contact-copy">
          <h3>{copy.contactTitle}</h3>
          <p>{copy.contactDescription}</p>
        </div>
        <a className="pricing-contact-cta" href="mailto:support@getbottega.app">
          {copy.contactCta}
        </a>
      </div>
    </section>
  );
}
