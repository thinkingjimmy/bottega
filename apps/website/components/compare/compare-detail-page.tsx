/**
 * [INPUT]: Uses Locale, CompareSlug, SiteCatalog, CompareCatalog, FeatureSidebar, DownloadSection, icons, and site chrome
 * [OUTPUT]: Renders a localized comparison with a verdict, optional T3 Code design-experience section, matrix, differences, and FAQ
 * [POS]: Locale-neutral competitor comparison detail page
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/compare-detail.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { compareBySlug } from "@/lib/compare";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { FeatureSidebar } from "../features/feature-sidebar";
import { D, Stroke } from "../icons";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { CompareDesignSection } from "./compare-design-section";

export function CompareDetailPageView({ locale, slug }: { locale: Locale; slug: string }) {
  const match = compareBySlug(locale, slug);
  if (!match) notFound();

  const { slug: compareSlug, entry, catalog: compare } = match;
  const siteCatalog = getCatalog(locale);
  const logicalPath = `/compare/${compareSlug}/`;
  const ui = compare.ui;
  const sections = [
    { id: "summary", label: ui.sectionSummary },
    ...(compareSlug === "t3-code" ? [{ id: "design", label: ui.sectionDesign }] : []),
    { id: "matrix", label: ui.sectionMatrix },
    { id: "differences", label: ui.sectionDifferences },
    { id: "faq", label: ui.sectionFaq },
  ];

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={siteCatalog}
        title={entry.metaTitle}
        description={entry.metaDescription}
      />
      <SiteHeader locale={locale} catalog={siteCatalog} features={featuresFor(siteCatalog)} />
      <div className="feature-layout">
        <main className="feature-article compare-article">
          <p className="mono eyebrow">
            <Link href={localizedPath(locale, "/compare/")}>{ui.breadcrumb}</Link> /{" "}
            {entry.competitor}
          </p>
          <h1>{entry.title}</h1>
          <p className="feature-deck">{entry.deck}</p>
          <p className="mono compare-meta">
            <span>{ui.updated}</span>
            <span aria-hidden="true">·</span>
            <span>{ui.methodology}</span>
          </p>

          <section className="compare-section" id="summary">
            <h2>{ui.sectionSummary}</h2>
            <div className="compare-verdict">
              <div className="compare-verdict-col" data-highlight>
                <h3>{ui.chooseBottega}</h3>
                <ul>
                  {entry.chooseBottega.map((item) => (
                    <li key={item}>
                      <Stroke d={D.check} size={15} width={2.2} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="compare-verdict-col">
                <h3>{ui.chooseOther.replace("{name}", entry.competitor)}</h3>
                <ul>
                  {entry.chooseOther.map((item) => (
                    <li key={item}>
                      <Stroke d={D.check} size={15} width={2.2} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {compareSlug === "t3-code" && (
            <CompareDesignSection
              locale={locale}
              title={ui.sectionDesign}
              body={ui.designExperienceBody}
              ctaLabel={ui.readDesignNotes}
            />
          )}

          <section className="compare-section" id="matrix">
            <h2>{ui.sectionMatrix}</h2>
            <div className="compare-table-wrap">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th scope="col">{ui.dimension}</th>
                    <th scope="col">{ui.bottega}</th>
                    <th scope="col">{entry.competitor}</th>
                  </tr>
                </thead>
                <tbody>
                  {entry.matrix.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td className="compare-cell-bottega">{row.bottega}</td>
                      <td>{row.other}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="compare-section" id="differences">
            <h2>{ui.sectionDifferences}</h2>
            <div className="compare-differences">
              {entry.differences.map((item, index) => (
                <article className="compare-diff-item" key={item.heading}>
                  <p className="mono compare-diff-num">0{index + 1}</p>
                  <div>
                    <h3>{item.heading}</h3>
                    <p>{item.body}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="compare-section" id="faq">
            <h2>{ui.sectionFaq}</h2>
            <div className="faq-list">
              {entry.faq.map((item, index) => (
                <details className="faq-item" key={item.question} open={index === 0}>
                  <summary>
                    <span>{item.question}</span>
                    <Stroke d={D.plus} size={18} width={1.8} />
                  </summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
        <FeatureSidebar label={ui.onThisPage} sections={sections} />
      </div>
      <DownloadSection catalog={siteCatalog} />
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={siteCatalog} />
    </div>
  );
}
