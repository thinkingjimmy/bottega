/**
 * [INPUT]: Uses the privacy or terms catalog, its anchors, a title illustration and site chrome.
 * [OUTPUT]: Renders the complete localized document, a chapter index and related links.
 * [POS]: Shared server-rendered reading layout for PrivacyPageView and TermsPageView.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { LegalContents } from "./legal-contents";
import { LegalText } from "./legal-text";
import { PageStructuredData } from "./structured-data";
import art from "./legal-art.module.css";
import styles from "./legal.module.css";

type SectionAnchor = {
  id: string;
  topics?: Readonly<Record<number, string>>;
};

type Props = {
  locale: Locale;
  kind: "privacy" | "terms";
  sections: readonly SectionAnchor[];
  illustrationTarget: string;
  children: ReactNode;
};

export function LegalPage({ locale, kind, sections, illustrationTarget, children }: Props) {
  const catalog = getCatalog(locale);
  const copy = catalog[kind];
  const terms = kind === "terms";
  const logicalPath = terms ? "/terms-of-service/" : "/privacy-policy/";
  const [start, end] = copy.title.split("{icon}");
  const chapters = copy.sections.map((section, index) => {
    const { id, topics } = sections[index];
    const items = section.items.map((text, itemIndex) => {
      // Keep each locale's punctuation and spacing in the text, including French and CJK colons.
      const lead = text.match(/^[^:：。]{1,82}[:：]/u)?.[0] ?? "";
      return { id: topics?.[itemIndex], lead, body: text.slice(lead.length) };
    });
    return { id, title: section.title, paragraphs: section.paragraphs, items };
  });
  const outline = chapters.map(({ id, title, items }) => ({
    id,
    label: title,
    topics: items.flatMap((item) =>
      item.id ? [{ id: item.id, label: item.lead.slice(0, -1).trim() }] : [],
    ),
  }));
  const target = outline.find(({ id }) => id === illustrationTarget);
  const back = catalog.changelog.back;

  return (
    <div className={`content ${styles.page}`} id="top">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={catalog}
        title={copy.metaTitle}
        description={copy.metaDescription}
      />
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <main className={`site-hero ${styles.reader}`}>
        <div className="hero-atelier-sky hero-atelier-dots" aria-hidden="true" />
        <header className={styles.opening}>
          <div className={styles.byline}>
            <span>{copy.eyebrow}</span>
            <span className={styles.separator} aria-hidden="true" />
            <span>{copy.updated}</span>
          </div>
          <h1 className={styles.title} aria-label={start + end}>
            <span className={styles.titleStart}>
              {start}
              <a
                className={art.insert}
                data-object={kind}
                href={`#${illustrationTarget}`}
                aria-label={target?.label}
                title={target?.label}
              >
                {children}
              </a>
            </span>
            <span>{end}</span>
          </h1>
          <p className={styles.intro}>{copy.introduction}</p>
        </header>
        <div className={styles.reading}>
          <LegalContents sections={outline} label={catalog.features.onThisPage} back={back} />
          <div className={styles.manuscript}>
            <article className={styles.document}>
              {chapters.map(({ id, title, paragraphs, items }, index) => (
                <section className={styles.chapter} id={id} key={id} tabIndex={-1}>
                  <h2>
                    <a href={`#${id}`}>
                      {terms && (
                        <span className={styles.number} aria-hidden="true">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                      )}
                      <span>{title}</span>
                    </a>
                  </h2>
                  {paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                  <ul className={styles.points}>
                    {items.map((item) => (
                      <li key={item.body} id={item.id} tabIndex={item.id ? -1 : undefined}>
                        {item.lead && <strong>{item.lead}</strong>}
                        <LegalText text={item.body} />
                      </li>
                    ))}
                  </ul>
                  {id === "billing" && (
                    <Link className={styles.link} href={localizedPath(locale, "/pricing/")}>
                      {catalog.terms.pricingLink}
                      <Stroke d={D.arrowRight} width={1.85} />
                    </Link>
                  )}
                </section>
              ))}
            </article>
            <div className={styles.afterword}>
              <div>
                {terms && <p>{catalog.terms.privacyNote}</p>}
                <Link
                  className={styles.link}
                  href={localizedPath(locale, terms ? "/privacy-policy/" : "/terms-of-service/")}
                >
                  {terms ? catalog.terms.privacyLink : catalog.terms.eyebrow}
                  <Stroke d={D.arrowRight} width={1.85} />
                </Link>
              </div>
              <a href="#top" className={styles.rise} data-markdown-ignore="true">
                <Stroke d={D.arrowUp} size={15} width={1.85} />
                {back}
              </a>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
