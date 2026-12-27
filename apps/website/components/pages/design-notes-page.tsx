/**
 * [INPUT]: Localized design details, site navigation, hero showcase, and picker, prompt stash, image, and thread comparisons.
 * [OUTPUT]: Provides metadata and category-filterable 50/50 feature comparisons for every website locale.
 * [POS]: Server-rendered content shared by the English and localized design notes routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/design-notes.css";
import type { ReactNode } from "react";
import { DESIGN_NOTE_ITEMS, directoryDays, type DesignNoteId } from "@/lib/design-notes";
import { getCatalog, type Locale } from "@/lib/i18n";
import { DesignNotesShowcase, type DesignNoteSlot } from "../design-notes/design-notes-showcase";
import { ImageStackComparison } from "../design-notes/image-stack-comparison";
import { ModelPickerComparison } from "../design-notes/model-picker-comparison";
import { PromptStashComparison } from "../design-notes/prompt-stash-comparison";
import { ThreadDirectoryComparison } from "../design-notes/thread-directory-comparison";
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
  const {
    hero,
    introduction,
    categories,
    modelPicker,
    promptStash,
    controls,
    imageStack,
    threadDirectory,
  } = catalog.designNotes;
  const days = directoryDays(locale, catalog.designNotes);
  const wednesday = days[1];
  const wednesdayTurns = threadDirectory.demo.turns.replace(
    "{count}",
    String(wednesday.turns.length),
  );

  const sections: Record<DesignNoteId, ReactNode> = {
    "model-picker": (
      <section className="design-note" id="model-picker" aria-labelledby="model-picker-heading">
        <h2 id="model-picker-heading">{modelPicker.title}</h2>
        <p>{modelPicker.rationale}</p>
        <ModelPickerComparison description={modelPicker.description} controls={controls} />
        <p className="design-note-caption">{modelPicker.motion}</p>
      </section>
    ),
    "prompt-stash": (
      <section className="design-note" id="prompt-stash" aria-labelledby="prompt-stash-heading">
        <h2 id="prompt-stash-heading">{promptStash.title}</h2>
        <p>{promptStash.intro}</p>
        <p>{promptStash.rationale}</p>
        <PromptStashComparison key={locale} copy={promptStash.demo} />
        <p className="design-note-caption">{promptStash.caption}</p>
      </section>
    ),
    "image-stack": (
      <section className="design-note" id="image-stack" aria-labelledby="image-stack-heading">
        <h2 id="image-stack-heading">{imageStack.title}</h2>
        <p>{imageStack.rationale}</p>
        <ImageStackComparison copy={imageStack.demo} />
        <p className="design-note-caption">{imageStack.caption}</p>
      </section>
    ),
    "thread-directory": (
      <section
        className="design-note"
        id="thread-directory"
        aria-labelledby="thread-directory-heading"
      >
        <h2 id="thread-directory-heading">{threadDirectory.title}</h2>
        <p>{threadDirectory.rationale}</p>
        <ThreadDirectoryComparison key={locale} days={days} copy={threadDirectory.demo} />
        <p className="design-note-caption" data-markdown-ignore="true">
          <span className="directory-pointer">{threadDirectory.caption}</span>
          <span className="directory-touch">{threadDirectory.touchCaption}</span>
        </p>
      </section>
    ),
  };

  const notes: DesignNoteSlot[] = DESIGN_NOTE_ITEMS.map((item) => ({
    ...item,
    content: sections[item.id],
  }));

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
        <DesignNotesShowcase
          copy={{
            hero,
            introduction,
            categories,
            directoryDate: wednesday.weekdayDate,
            directoryTurns: wednesdayTurns,
          }}
          notes={notes}
        />
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
