/**
 * [INPUT]: The localized design notes, site navigation, and model picker comparison.
 * [OUTPUT]: Provides metadata and the single-page design notes for every website locale.
 * [POS]: Server-rendered content shared by the English and localized design notes routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/design-notes.css";
import { getCatalog, type Locale } from "@/lib/i18n";
import { ModelPickerComparison } from "../design-notes/model-picker-comparison";
import { featuresFor } from "../features/catalog";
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
  const { introduction, modelPicker, controls } = catalog.designNotes;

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
        <header className="design-notes-intro">
          <h1>{page.title}</h1>
          <p>{introduction}</p>
        </header>
        <section className="design-note" id="model-picker" aria-labelledby="model-picker-heading">
          <h2 id="model-picker-heading">{modelPicker.title}</h2>
          <p>{modelPicker.rationale}</p>
          <p>{modelPicker.motion}</p>
          <ModelPickerComparison description={modelPicker.description} controls={controls} />
        </section>
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
