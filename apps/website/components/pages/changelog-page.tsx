/**
 * [INPUT]: Reads localized Markdown milestones and their editorial labels at export time.
 * [OUTPUT]: Composes the Changelog with static release bodies, shared site chrome and structured data.
 * [POS]: Server component shared by the English and localized Changelog routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { getCatalog, type Locale, type SiteCatalog } from "@/lib/i18n";
import { readEntries, renderInline, type Entry } from "@/lib/changelog";
import { releaseDates } from "@/lib/release-calendar";
import { ReleaseLog } from "../changelog/release-log";
import { ReleaseImage } from "../changelog/release-image";
import styles from "../changelog/changelog.module.css";
import { DownloadButton } from "../download";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { featuresFor } from "../features/catalog";
import { PageStructuredData } from "./structured-data";

function Inline({ text }: { text: string }) {
  return renderInline(text).map((part, index) =>
    part.kind === "strong" ? (
      <strong key={index}>{part.value}</strong>
    ) : part.kind === "code" ? (
      <code key={index} className="mono">
        {part.value}
      </code>
    ) : (
      <span key={index}>{part.value}</span>
    ),
  );
}

type Copy = SiteCatalog["changelog"];

function preview(index: number) {
  if (index < 4) return;
  return index < 6 ? "desktop" : "more";
}

function ReleaseBody({ entry, copy, latest }: { entry: Entry; copy: Copy; latest: boolean }) {
  const sections: Record<string, Record<number, string>> = copy.sections;
  const labels = sections[entry.title] ?? {};
  // The headings mark the first bullet in each section, without duplicating the Markdown.
  const starts = entry.items.flatMap((_, i) => (i === 0 || labels[i] ? [i] : []));

  return (
    <>
      {starts.map((start, section) => (
        <div className={styles.part} key={start} data-preview={latest ? preview(start) : undefined}>
          {labels[start] && <h3>{labels[start]}</h3>}
          <ul className={styles.points}>
            {entry.items.slice(start, starts[section + 1]).map((item, i) => (
              <li
                key={item.text}
                data-preview={latest ? preview(start + i) : undefined}
                data-index={latest ? start + i : undefined}
                tabIndex={latest && (start + i === 4 || start + i === 6) ? -1 : undefined}
              >
                <div className={styles.changeText}>
                  <Inline text={item.text} />
                </div>
                {item.images.map((image) => (
                  <ReleaseImage
                    key={image.src}
                    image={image}
                    version={entry.title}
                    copy={copy.image}
                  />
                ))}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {entry.paragraphs.map((text, i) => (
        <p key={i}>
          <Inline text={text} />
        </p>
      ))}
    </>
  );
}

export function ChangelogPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.changelog;
  const entries = readEntries(locale);
  const features = featuresFor(catalog);
  const summaries: Record<string, string> = copy.summaries;
  const dates = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const releases = entries.map((entry, i) => ({
    version: entry.title,
    date: entry.date,
    dateLabel: dates.format(Date.parse(entry.date)),
    title:
      summaries[entry.title] ??
      renderInline(entry.items[0]?.text ?? entry.paragraphs[0])
        .map((part) => part.value)
        .join(""),
    count: entry.items.length,
    body: <ReleaseBody entry={entry} copy={copy} latest={i === 0} />,
  }));
  return (
    <>
      <PageStructuredData
        locale={locale}
        logicalPath="/changelog/"
        catalog={catalog}
        title={copy.metaTitle}
        description={copy.metaDescription}
      />
      <SiteHeader locale={locale} catalog={catalog} features={features} currentPath="/changelog/" />
      <main className={`site-hero ${styles.page}`}>
        <div className="hero-atelier-sky" aria-hidden="true" />
        <ReleaseLog
          releases={releases}
          dates={releaseDates(releases, locale)}
          locale={locale}
          copy={copy}
          today={new Date().toISOString().slice(0, 10)}
          download={<DownloadButton copy={catalog.download} variant="release" />}
        />
      </main>
      <SiteFooter locale={locale} logicalPath="/changelog/" catalog={catalog} />
    </>
  );
}
