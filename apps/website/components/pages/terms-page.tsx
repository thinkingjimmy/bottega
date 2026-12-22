/**
 * [INPUT]: Uses one Locale, its SiteCatalog terms section, page structured data, LegalText, icons, next/link, localizedPath, and shared site chrome
 * [OUTPUT]: Exports TermsPageView: the terms of service and no-refund policy as numbered anchored sections for all five locales; the section on paid plans links to the pricing page, where the prices are
 * [POS]: Locale-neutral terms of service page composition matching PrivacyPageView's layout and linking to the privacy policy
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { LegalText } from "./legal-text";
import { PageStructuredData } from "./structured-data";

const LOGICAL_PATH = "/terms-of-service/";

const SECTION_IDS = [
  "scope",
  "usage-rules",
  "licenses",
  "billing",
  "refunds",
  "breach",
  "liability",
  "changes",
] as const;

export function TermsPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.terms;

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={LOGICAL_PATH}
        catalog={catalog}
        title={copy.metaTitle}
        description={copy.metaDescription}
      />
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <main>
        <section className="section" style={{ paddingTop: 96 }}>
          <div className="wrap">
            <p className="mono eyebrow">{copy.eyebrow}</p>
            <h1 style={{ fontSize: 56, lineHeight: 1.03, maxWidth: "18ch", marginBottom: 22 }}>
              {copy.title}
            </h1>
            <p style={{ fontSize: 18, lineHeight: 1.62, color: "var(--ink-2)", maxWidth: "62ch" }}>
              {copy.introduction}
            </p>
            <div style={{ marginTop: 56 }}>
              {copy.sections.map((section, index) => (
                <article
                  className="entry"
                  id={SECTION_IDS[index]}
                  key={section.title}
                  style={{ scrollMarginTop: 88 }}
                >
                  <div>
                    <p className="mono" style={{ fontSize: 13, color: "var(--ink-3)" }}>
                      {String(index + 1).padStart(2, "0")}
                    </p>
                  </div>
                  <div>
                    <h2 style={{ fontSize: 22, lineHeight: 1.3, marginBottom: 16 }}>
                      {section.title}
                    </h2>
                    {section.paragraphs.map((paragraph) => (
                      <p
                        key={paragraph}
                        style={{
                          marginTop: 0,
                          marginBottom: 16,
                          fontSize: 15.5,
                          lineHeight: 1.62,
                          color: "var(--ink-2)",
                        }}
                      >
                        {paragraph}
                      </p>
                    ))}
                    <ul>
                      {section.items.map((item) => (
                        <li key={item}>
                          <LegalText text={item} />
                        </li>
                      ))}
                    </ul>
                    {SECTION_IDS[index] === "billing" ? (
                      <Link
                        className="legal-related-link"
                        href={localizedPath(locale, "/pricing/")}
                        style={{ marginTop: 18 }}
                      >
                        <span>{copy.pricingLink}</span>
                        <Stroke d={D.arrowRight} size={14} width={1.8} />
                      </Link>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
            <div className="legal-footer">
              <div />
              <div className="legal-footer-body">
                <div className="legal-related">
                  <p className="legal-related-copy">{copy.privacyNote}</p>
                  <Link
                    className="legal-related-link"
                    href={localizedPath(locale, "/privacy-policy/")}
                  >
                    <span>{copy.privacyLink}</span>
                    <Stroke d={D.arrowRight} size={14} width={1.8} />
                  </Link>
                </div>
                <p className="mono legal-updated">{copy.updated}</p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
