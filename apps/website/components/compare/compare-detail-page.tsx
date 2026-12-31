/**
 * [INPUT]: Localized product comparisons, shared brand icons, page metadata and site chrome.
 * [OUTPUT]: Product choices, a responsive table, key differences and the T3 Code thank-you letter.
 * [POS]: Server composition for every localized /compare/[slug]/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/compare-detail.css";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { compareBySlug } from "@/lib/compare";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { CompareChoice } from "./compare-choice";
import { ProductIcon } from "./product-icon";

export function CompareDetailPageView({ locale, slug }: { locale: Locale; slug: string }) {
  const match = compareBySlug(locale, slug);
  if (!match) notFound();

  const {
    slug: compareSlug,
    entry,
    catalog: { ui },
  } = match;
  const siteCatalog = getCatalog(locale);
  const logicalPath = `/compare/${compareSlug}/`;
  const letter = "letter" in entry ? entry.letter : null;
  const backLink = (
    <Link className="compare-back" href={localizedPath(locale, "/compare/")}>
      <Stroke d={D.arrowLeft} size={16} width={1.8} />
      {ui.allComparisons}
    </Link>
  );

  return (
    <div className="content compare-detail">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={siteCatalog}
        title={entry.metaTitle}
        description={entry.metaDescription}
      />
      <SiteHeader
        locale={locale}
        catalog={siteCatalog}
        features={featuresFor(siteCatalog)}
        currentPath={logicalPath}
      />
      <main className="site-hero compare-page compare-article">
        <div className="hero-atelier-sky hero-atelier-dots" aria-hidden="true" />
        {backLink}
        <header className="compare-intro">
          <h1>
            <span>
              <ProductIcon product="bottega" />
              {ui.bottega}
            </span>{" "}
            <span className="compare-versus">{ui.versus}</span>{" "}
            <span>
              <ProductIcon product={compareSlug} />
              {entry.competitor}
            </span>
          </h1>
          <p>{entry.deck}</p>
          <div className="hero-actions">
            <DownloadButton copy={siteCatalog.download} variant="hero" />
          </div>
        </header>
        <p className="compare-meta">
          <span>{ui.updated}</span>
          <span>{ui.methodology}</span>
        </p>

        {letter && (
          <section className="compare-letter" aria-labelledby="t3-greeting">
            <a
              className="compare-envelope"
              href={localizedPath(locale, "/thanks/")}
              target="_blank"
              rel="noreferrer"
              title={siteCatalog.thanks.eyebrow}
            >
              <Image
                src="/thanks/envelope.svg"
                alt={siteCatalog.thanks.eyebrow}
                width={76}
                height={57}
              />
            </a>
            <p id="t3-greeting">{letter.greeting}</p>
            <p>{letter.body}</p>
            <p>
              {letter.closing}
              <span>Jimmy</span>
            </p>
          </section>
        )}

        <section className="compare-choices" id="summary" aria-label={ui.sectionSummary}>
          <CompareChoice title={ui.chooseBottega} reasons={entry.chooseBottega} />
          <CompareChoice
            title={ui.chooseOther.replace("{name}", entry.competitor)}
            reasons={entry.chooseOther}
          />
        </section>

        <section className="compare-matrix" id="matrix" aria-labelledby="matrix-heading">
          <h2 id="matrix-heading">{ui.sectionMatrix}</h2>
          <table aria-label={entry.title}>
            <thead>
              <tr>
                <th scope="col">{ui.dimension}</th>
                <th scope="col">
                  <span className="compare-brand">
                    <ProductIcon product="bottega" />
                    {ui.bottega}
                  </span>
                </th>
                <th scope="col">
                  <span className="compare-brand">
                    <ProductIcon product={compareSlug} />
                    {entry.competitor}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entry.matrix.map((row) => (
                <tr key={row.label}>
                  <th scope="row">
                    {"designNote" in row ? (
                      <a
                        className="compare-note"
                        href={localizedPath(locale, "/design-notes/#model-picker")}
                        target="_blank"
                        rel="noreferrer"
                        title={row.designNote}
                        aria-label={`${row.label} — ${row.designNote}`}
                      >
                        <span>{row.label}</span>
                        <Stroke d={D.arrowUpRight} size={16} width={1.8} />
                      </a>
                    ) : "guide" in row ? (
                      <Link
                        className="compare-note"
                        href={localizedPath(locale, row.guide.path)}
                        title={row.guide.label}
                        aria-label={`${row.label} — ${row.guide.label}`}
                      >
                        <span>{row.label}</span>
                        <Stroke d={D.arrowUpRight} size={16} width={1.8} />
                      </Link>
                    ) : (
                      row.label
                    )}
                  </th>
                  <td>{row.bottega}</td>
                  <td>{row.other}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section
          className="compare-differences"
          id="differences"
          aria-labelledby="differences-heading"
        >
          <h2 id="differences-heading">{ui.sectionDifferences}</h2>
          <ol>
            {entry.differences.map((item, index) => (
              <li key={item.heading}>
                <span className="mono" aria-hidden="true">
                  0{index + 1}
                </span>
                <div>
                  <h3>{item.heading}</h3>
                  <p>{item.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        {backLink}
      </main>
      <DownloadSection catalog={siteCatalog} />
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={siteCatalog} />
    </div>
  );
}
