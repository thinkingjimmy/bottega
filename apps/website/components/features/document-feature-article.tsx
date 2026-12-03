/**
 * [INPUT]: Uses next/image, localized breadcrumb and download copy, one DocumentFeatureRecord, DownloadButton, shared icons, and optional per-section figures.
 * [OUTPUT]: Exports the homepage-style feature landing page used by Apps, Customizable, and Base.
 * [POS]: Shared feature landing page with left-aligned hero and 2fr/3fr left-copy / right-visual rows matching homepage sections.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import type { SiteCatalog } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { D, Stroke } from "../icons";
import type { DocumentFeatureRecord } from "./catalog";

const WALL_POSITIONS = ["50% 38%", "56% 58%", "44% 52%"] as const;

export function DocumentFeatureArticle({
  feature,
  breadcrumb,
  download,
  figures = [],
}: {
  feature: DocumentFeatureRecord;
  breadcrumb: string;
  download: SiteCatalog["download"];
  figures?: ReactNode[];
}) {
  const hasFigures = figures.some(Boolean);
  const [firstSection, ...restSections] = feature.sections;

  return (
    <main className="feature-landing">
      <section className="feature-hero" aria-labelledby="feature-hero-title">
        <div className="wrap feature-hero-intro">
          <p className="mono eyebrow eyebrow--num">
            {breadcrumb} / {feature.label}
          </p>
          <h1 id="feature-hero-title">{feature.title}</h1>
          <p className="feature-hero-deck">{feature.deck}</p>
          <div className="feature-hero-action">
            <DownloadButton copy={download} variant="hero" />
          </div>
        </div>
      </section>

      {hasFigures ? (
        <div className="feature-rows">
          {feature.sections.map((section, index) => {
            const figure = figures[index];
            const isSketch = index === 2;
            if (!figure) {
              return (
                <section
                  className="feature-row feature-row--text"
                  id={`section-${index + 1}`}
                  key={section.heading}
                >
                  <div className="feature-row-copy">
                    <p className="mono eyebrow eyebrow--num">0{index + 1}</p>
                    <h2>{section.heading}</h2>
                  </div>
                  <div className="feature-row-note">
                    {section.paragraphs.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </div>
                </section>
              );
            }
            return (
              <section className="feature-row" id={`section-${index + 1}`} key={section.heading}>
                <div className="feature-row-copy">
                  <p className="mono eyebrow eyebrow--num">0{index + 1}</p>
                  <h2>{section.heading}</h2>
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                  {section.points.length > 0 ? (
                    <ul className="feature-checks">
                      {section.points.map((point) => (
                        <li key={point}>
                          <Stroke d={D.check} size={15} width={2.1} />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div
                  className={
                    isSketch ? "feature-row-stage" : "feature-row-stage feature-row-stage--wall"
                  }
                  style={
                    isSketch
                      ? undefined
                      : ({
                          "--wall-pos": WALL_POSITIONS[index % WALL_POSITIONS.length],
                        } as CSSProperties)
                  }
                >
                  {figure}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          {feature.screenshot && firstSection ? (
            <div className="feature-rows">
              <section className="feature-row" id="section-1">
                <div className="feature-row-copy">
                  <p className="mono eyebrow eyebrow--num">01</p>
                  <h2>{firstSection.heading}</h2>
                  {firstSection.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
                <div
                  className="feature-row-stage feature-row-stage--wall"
                  style={{ "--wall-pos": "50% 42%" } as CSSProperties}
                >
                  <figure className="feature-row-shot">
                    <Image
                      alt={feature.screenshot.alt}
                      height={768}
                      priority
                      sizes="(max-width: 1120px) calc(100vw - 48px), 740px"
                      src={feature.screenshot.src}
                      width={1229}
                    />
                    <figcaption>{feature.screenshot.caption}</figcaption>
                  </figure>
                </div>
              </section>
            </div>
          ) : null}

          <section className="feature-pillars feature-pillars--2" aria-label={feature.label}>
            {(feature.screenshot ? restSections : feature.sections).map((section, index) => (
              <article className="feature-pillar" key={section.heading}>
                <p className="mono eyebrow eyebrow--num">
                  0{feature.screenshot ? index + 2 : index + 1}
                </p>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.points.length > 0 ? (
                  <ul className="feature-checks">
                    {section.points.map((point) => (
                      <li key={point}>
                        <Stroke d={D.check} size={15} width={2.1} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
