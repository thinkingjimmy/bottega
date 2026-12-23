/**
 * [INPUT]: Uses Locale, SiteCatalog, CompareCatalog, page structured data, DownloadButton, icons, and site chrome
 * [OUTPUT]: Renders the localized comparison overview with product links and the model picker design note
 * [POS]: Locale-neutral Compare hub composition
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/compare/compare.css";
import Link from "next/link";
import { COMPARE_SLUGS, getCompareCatalog } from "@/lib/compare";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { DesignNotesLink } from "./design-notes-link";

const LOGICAL_PATH = "/compare/";

export function CompareHubPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const compare = getCompareCatalog(locale);
  const { hub, pages } = compare;

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={LOGICAL_PATH}
        catalog={catalog}
        title={hub.metaTitle}
        description={hub.metaDescription}
      />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={LOGICAL_PATH}
      />
      <main className="compare-hub">
        <div className="wrap compare-hub-intro">
          <p className="mono eyebrow eyebrow--num">{hub.eyebrow}</p>
          <h1>{hub.title}</h1>
          <p>{hub.introduction}</p>
        </div>

        <section className="compare-hub-grid" aria-label={hub.eyebrow}>
          {COMPARE_SLUGS.map((slug) => {
            const item = pages[slug];
            return (
              <Link
                className="compare-hub-card"
                href={localizedPath(locale, `/compare/${slug}/`)}
                key={slug}
              >
                <p className="mono compare-hub-tag">{item.tag}</p>
                <h2>{item.title}</h2>
                <p className="compare-hub-summary">{item.cardSummary}</p>
                <span className="compare-hub-link">
                  <span>{hub.readComparison}</span>
                  <Stroke d={D.arrowRight} size={15} width={1.8} />
                </span>
              </Link>
            );
          })}
        </section>

        <div className="wrap">
          <DesignNotesLink locale={locale} />
        </div>

        <section className="compare-hub-overview">
          <div className="wrap">
            <h2>{hub.overviewTitle}</h2>
            <div className="compare-table-wrap">
              <table className="compare-table compare-table--overview">
                <thead>
                  <tr>
                    {hub.overviewColumns.map((column) => (
                      <th scope="col" key={column}>
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {hub.overviewRows.map((row, index) => (
                    <tr data-highlight={index === 0 || undefined} key={row.name}>
                      <th scope="row">{row.name}</th>
                      <td>{row.multiAgent}</td>
                      <td>{row.editors}</td>
                      <td>{row.telemetry}</td>
                      <td>{row.openSource}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
