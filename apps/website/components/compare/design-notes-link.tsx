/**
 * [INPUT]: Locale, localized design notes copy, and a themed crop of the model picker.
 * [OUTPUT]: Links to the model picker note from the comparison index and T3 Code detail.
 * [POS]: Shared entry to Design Notes within the website comparison pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { D, Stroke } from "../icons";

export function DesignNotesLink({ locale }: { locale: Locale }) {
  const { nav, designNotes } = getCatalog(locale);
  const { teaser } = designNotes;
  return (
    <Link className="compare-design-note" href={localizedPath(locale, "/design-notes/")}>
      <div>
        <p className="compare-design-topic">
          <span className="mono">{nav.designNotes}</span>
          {teaser.topic}
        </p>
        <h2>{teaser.title}</h2>
        <p>{teaser.description}</p>
        <span className="compare-design-action">
          {teaser.link}
          <Stroke d={D.arrowRight} size={16} width={1.75} />
        </span>
      </div>
      <span className="compare-design-preview" aria-hidden="true" />
    </Link>
  );
}
