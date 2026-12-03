/**
 * [INPUT]: Uses one Locale, its SiteCatalog thanks section, page structured data, shared icons, repository URL, and shared site chrome.
 * [OUTPUT]: Exports ThanksPageView: the Special Thanks page crediting T3 Code and Open Artifact across all five locales.
 * [POS]: Locale-neutral Special Thanks page composition linked from SiteFooter.
 * [PROTOCOL]: Update this header when making changes.
 */

import { getCatalog, type Locale } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { featuresFor } from "../features/catalog";
import { D, Glyph, Stroke } from "../icons";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { PageStructuredData } from "./structured-data";

const LOGICAL_PATH = "/thanks/";

export function ThanksPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.thanks;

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
      <main className="thanks-page">
        <div className="wrap thanks-intro">
          <p className="mono eyebrow eyebrow--num">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.introduction}</p>
        </div>

        <section className="thanks-grid" aria-label={copy.eyebrow}>
          {copy.projects.map((project) => (
            <article className="thanks-card" key={project.id}>
              <p className="mono thanks-card-role">{project.role}</p>
              <div className="thanks-card-head">
                <h2>{project.name}</h2>
                <span className="mono thanks-card-repo">{project.repo}</span>
              </div>
              <p>{project.summary}</p>
              <p className="thanks-card-note">{project.note}</p>
              <a className="thanks-card-link" href={project.url} rel="noreferrer" target="_blank">
                <Glyph d={D.github} size={15} />
                <span>{copy.visitRepo}</span>
                <Stroke d={D.arrowUpRight} size={14} width={1.8} />
              </a>
            </article>
          ))}
        </section>

        <section className="thanks-closing">
          <h2>{copy.closingTitle}</h2>
          <p>{copy.closingBody}</p>
          <a
            className="thanks-licenses"
            href={`${REPO}#component-licenses`}
            rel="noreferrer"
            target="_blank"
          >
            <span>{copy.licensesLink}</span>
            <Stroke d={D.arrowUpRight} size={14} width={1.8} />
          </a>
        </section>
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
