/**
 * [INPUT]: Uses one Locale, its SiteCatalog privacy section, page structured data, LegalText, and shared site chrome
 * [OUTPUT]: Exports PrivacyPageView: the privacy statement as titled sections of paragraphs and lists, for all five locales
 * [POS]: Locale-neutral privacy page composition; the facts mirror docs/bottega/privacy.md in the product repository
 * [PROTOCOL]: Update this header when making changes.
 */

import { getCatalog, type Locale } from "@/lib/i18n";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { featuresFor } from "../features/catalog";
import { LegalText } from "./legal-text";
import { PageStructuredData } from "./structured-data";

const LOGICAL_PATH = "/privacy-policy/";

export function PrivacyPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.privacy;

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
              {copy.sections.map((section) => (
                <article className="entry" key={section.title}>
                  <div />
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
                  </div>
                </article>
              ))}
            </div>
            <div className="legal-footer">
              <div />
              <div className="legal-footer-body">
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
