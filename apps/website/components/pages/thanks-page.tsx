/**
 * [INPUT]: Localized credits, shared project marks and repositories, project screenshots and site chrome.
 * [OUTPUT]: Renders the Special Thanks letter, featured projects, library credits and community acknowledgment.
 * [POS]: Server component shared by the five static /thanks/ routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";

import "@/app/styles/pages/thanks.css";
import { getCatalog, type Locale, type SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { featuresFor } from "../features/catalog";
import { D, Glyph, Stroke } from "../icons";
import { FEATURED_PROJECTS, LIBRARIES, ProjectMark } from "../project-credits";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { PageStructuredData } from "./structured-data";

const LOGICAL_PATH = "/thanks/";

function ProjectCredit({
  project,
  copy,
}: {
  project: (typeof FEATURED_PROJECTS)[number];
  copy: SiteCatalog["thanks"];
}) {
  const { id, name, domain, repo } = project;
  const { role, summary, contributors, note } = copy.projects[id];
  const [before, after] = note.split("{contributors}");
  const repository = `https://github.com/${repo}`;

  return (
    <article className="thanks-project" aria-labelledby={id}>
      <a
        id={id}
        className="thanks-site"
        href={`https://${domain}/`}
        target="_blank"
        rel="noopener noreferrer"
        title={domain}
        aria-label={`${name} · ${domain}`}
      >
        <span className="thanks-preview">
          <Image src={`/thanks/${id}.webp`} alt="" fill />
        </span>
        <h2>
          {name}
          <Stroke d={D.arrowUpRight} size={24} width={1.5} />
        </h2>
      </a>
      <p className="thanks-role">{role}</p>
      <p className="thanks-summary">{summary}</p>
      <p className="thanks-note">
        {before}
        <strong>{contributors}</strong>
        {after}
      </p>
      <div className="thanks-links">
        <a
          className="thanks-github"
          href={repository}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${copy.visitRepo} · ${name}`}
        >
          <Glyph d={D.github} size={15} />
          {copy.visitRepo}
          <Stroke d={D.arrowUpRight} size={14} width={1.8} />
        </a>
        <a className="thanks-repo mono" href={repository} target="_blank" rel="noopener noreferrer">
          {repo}
        </a>
      </div>
    </article>
  );
}

export function ThanksPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.thanks;

  return (
    <>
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
      <main className="site-hero thanks-page">
        <div className="hero-atelier-sky" aria-hidden="true" />
        <header className="wrap thanks-intro">
          <div className="thanks-title">
            <h1>{copy.title}</h1>
            <a
              className="thanks-envelope"
              href="#credits"
              aria-label={copy.eyebrow}
              title={copy.eyebrow}
            >
              <Image src="/thanks/envelope.svg" alt="" width={104} height={78} />
            </a>
          </div>
          <p>{copy.introduction}</p>
        </header>
        <section id="credits" className="wrap thanks-grid" aria-label={copy.eyebrow}>
          {FEATURED_PROJECTS.map((project) => (
            <ProjectCredit key={project.id} project={project} copy={copy} />
          ))}
        </section>
        <section className="wrap thanks-libraries" aria-labelledby="libraries-title">
          <h2 id="libraries-title">{copy.librariesTitle}</h2>
          <ul>
            {LIBRARIES.map((project) => (
              <li key={project.id}>
                <a
                  className="thanks-library"
                  id={project.id}
                  href={`https://github.com/${project.repo}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ProjectMark project={project} />
                  <span>
                    <strong>
                      {project.name}
                      <Stroke d={D.arrowUpRight} size={15} width={1.8} />
                    </strong>
                    <span>{copy.libraries[project.id]}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section className="wrap thanks-closing">
          <h2>{copy.closingTitle}</h2>
          <p>{copy.closingBody}</p>
          <a
            className="thanks-licenses"
            href={`${REPO}#license`}
            rel="noopener noreferrer"
            target="_blank"
          >
            {copy.licensesLink}
            <Stroke d={D.arrowUpRight} size={14} width={1.8} />
          </a>
        </section>
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </>
  );
}
