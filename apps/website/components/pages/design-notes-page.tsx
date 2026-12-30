/**
 * [INPUT]: Localized design details, the homepage sky and DownloadSection, hero showcase, and picker, prompt stash, image, and thread comparisons.
 * [OUTPUT]: Provides metadata and numbered comparisons with a mobile product switcher for every website locale.
 * [POS]: Server-rendered content shared by the English and localized design notes routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/pages/design-notes.css";
import Image from "next/image";
import {
  DESIGN_NOTE_ITEMS,
  directoryDays,
  directorySnapshot,
  type DesignNoteId,
} from "@/lib/design-notes";
import { getCatalog, type Locale } from "@/lib/i18n";
import { DesignNotesShowcase, type DesignNoteSlot } from "../design-notes/design-notes-showcase";
import { ImageStackComparison } from "../design-notes/image-stack-comparison";
import { ModelPickerComparison } from "../design-notes/model-picker-comparison";
import { PromptStashComparison } from "../design-notes/prompt-stash-comparison";
import { ThreadDirectoryComparison } from "../design-notes/thread-directory-comparison";
import { DownloadButton } from "../download";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { AgentLogo, T3CodeMark } from "../icons";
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

  const snapshot = directorySnapshot(days);
  const marks = (count: number) => threadDirectory.demo.marks.replace("{count}", String(count));
  const sections = {
    "model-picker": {
      copy: modelPicker,
      demo: <ModelPickerComparison copy={modelPicker} controls={controls} />,
    },
    "prompt-stash": {
      copy: promptStash,
      demo: <PromptStashComparison key={locale} copy={promptStash.demo} />,
    },
    "image-stack": {
      copy: imageStack,
      demo: <ImageStackComparison copy={imageStack.demo} />,
    },
    "thread-directory": {
      copy: {
        ...threadDirectory,
        original: marks(snapshot.flat.length),
        bottega: marks(snapshot.daily.length),
      },
      demo: (
        <ThreadDirectoryComparison key={locale} snapshot={snapshot} copy={threadDirectory.demo} />
      ),
    },
  };

  const notes: DesignNoteSlot[] = DESIGN_NOTE_ITEMS.map((item, index) => {
    const { id } = item;
    const { copy, demo } = sections[id];
    const heading = `${id}-heading`;
    return {
      ...item,
      content: (
        <section className="design-note" id={id} aria-labelledby={heading}>
          <div className="design-note-intro">
            <div className="design-note-label">
              <span className="mono">{String(index + 1).padStart(2, "0")}</span>
              {copy.label}
            </div>
            <h2 id={heading}>{copy.title}</h2>
            <p>{copy.rationale}</p>
          </div>
          <div
            className="design-comparison"
            role="group"
            aria-labelledby={heading}
            data-markdown-ignore="true"
          >
            <ComparisonLabels id={id} original={copy.original} bottega={copy.bottega} />
            <div className="design-demo">{demo}</div>
          </div>
        </section>
      ),
    };
  });

  return (
    <>
      <PageStructuredData {...page} />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={logicalPath}
      />
      <main>
        <div id="top" className="site-hero">
          <div className="hero-atelier-sky" aria-hidden="true" />
          <DesignNotesShowcase
            copy={{
              hero,
              introduction,
              categories,
              directoryDate: wednesday.weekdayDate,
              directoryTurns: wednesdayTurns,
            }}
            action={<DownloadButton copy={catalog.download} variant="hero" />}
            notes={notes}
          />
        </div>
        <div className="content">
          <DownloadSection catalog={catalog} />
        </div>
      </main>
      <div className="content">
        <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
      </div>
    </>
  );
}

function ComparisonLabels({
  id,
  original,
  bottega,
}: {
  id: DesignNoteId;
  original: string;
  bottega: string;
}) {
  const codex = id === "thread-directory";
  return (
    <>
      <input
        className="design-choice"
        type="radio"
        id={`${id}-original`}
        name={id}
        value="original"
      />
      <label className="design-product" htmlFor={`${id}-original`}>
        {codex ? <AgentLogo backend="codex" size={18} /> : <T3CodeMark />}
        {codex ? "Codex" : "T3 Code"}
        <span>{original}</span>
      </label>
      <input
        className="design-choice"
        type="radio"
        id={`${id}-bottega`}
        name={id}
        value="bottega"
        defaultChecked
      />
      <label className="design-product" htmlFor={`${id}-bottega`}>
        <Image src="/mark.png" alt="" width={18} height={18} />
        Bottega
        <span>{bottega}</span>
      </label>
    </>
  );
}
