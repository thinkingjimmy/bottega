/**
 * [INPUT]: Localized design details, site navigation, picker, image and thread comparisons, and the agent switching guide.
 * [OUTPUT]: Provides metadata and feature walkthroughs with a related guide for every website locale.
 * [POS]: Server-rendered content shared by the English and localized design notes routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/design-notes.css";
import Link from "next/link";
import { directoryDays } from "@/lib/design-notes";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { ImageStackComparison } from "../design-notes/image-stack-comparison";
import { ModelPickerComparison } from "../design-notes/model-picker-comparison";
import { ThreadDirectoryComparison } from "../design-notes/thread-directory-comparison";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { PageStructuredData } from "./structured-data";

export function designNotesMetadata(locale: Locale) {
  const catalog = getCatalog(locale);
  return {
    locale,
    catalog,
    logicalPath: "/design-notes/",
    title: catalog.nav.designNotes,
    description: catalog.designNotes.metaDescription,
  };
}

export function DesignNotesPageView({ locale }: { locale: Locale }) {
  const page = designNotesMetadata(locale);
  const { catalog, logicalPath } = page;
  const { introduction, modelPicker, controls, imageStack, threadDirectory, switching } =
    catalog.designNotes;

  return (
    <div className="content">
      <PageStructuredData {...page} />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={logicalPath}
      />
      <main className="design-notes">
        <header className="page-intro">
          <h1>{page.title}</h1>
          <p>{introduction}</p>
        </header>
        <section className="design-note" id="model-picker" aria-labelledby="model-picker-heading">
          <h2 id="model-picker-heading">{modelPicker.title}</h2>
          <p>{modelPicker.rationale}</p>
          <ModelPickerComparison description={modelPicker.description} controls={controls} />
          <p className="design-note-caption">{modelPicker.motion}</p>
        </section>
        <section className="design-note" id="image-stack" aria-labelledby="image-stack-heading">
          <h2 id="image-stack-heading">{imageStack.title}</h2>
          <p>{imageStack.rationale}</p>
          <ImageStackComparison copy={imageStack.demo} />
          <p className="design-note-caption">{imageStack.caption}</p>
        </section>
        <section
          className="design-note"
          id="thread-directory"
          aria-labelledby="thread-directory-heading"
        >
          <h2 id="thread-directory-heading">{threadDirectory.title}</h2>
          <p>{threadDirectory.rationale}</p>
          <ThreadDirectoryComparison
            key={locale}
            days={directoryDays(locale, catalog.designNotes)}
            copy={threadDirectory.demo}
            replay={controls.replay}
          />
          <p className="design-note-caption" data-markdown-ignore="true">
            <span className="directory-pointer">{threadDirectory.caption}</span>
            <span className="directory-touch">{threadDirectory.touchCaption}</span>
          </p>
        </section>
        <section className="design-note" id="switching-agents" aria-labelledby="switching-heading">
          <h2 id="switching-heading">{switching.title}</h2>
          <p>{switching.description}</p>
          <Link
            className="design-note-link"
            href={localizedPath(locale, "/blog/why-switching-agents-matters/")}
          >
            {switching.link}
            <Stroke d={D.arrowRight} size={16} width={1.8} />
          </Link>
        </section>
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
