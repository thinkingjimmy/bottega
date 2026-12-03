/**
 * [INPUT]: Uses localized feature and demo copy, DownloadButton, the Agent picker and matrix, and the Handoff workspace.
 * [OUTPUT]: Exports the localized Agents landing page matching the homepage's left-copy / right-visual table grid.
 * [POS]: Dedicated Agents feature page with left-aligned hero and 2fr/3fr showcase rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AgentsFeatureRecord } from "./catalog";
import type { DemoData } from "@/lib/agents";
import type { Locale, SiteCatalog } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { AgentPickerDemo, ConversationMatrixDemo } from "./agents-feature-visuals";
import { HandoffDemo } from "./handoff/handoff-demo";

export function AgentsFeatureArticle({
  feature,
  catalog,
  demo,
  locale,
}: {
  feature: AgentsFeatureRecord;
  catalog: SiteCatalog;
  demo: DemoData;
  locale: Locale;
}) {
  const stories = catalog.features.agentsArticle.stories;

  return (
    <main className="feature-landing">
      <section className="feature-hero" aria-labelledby="feature-hero-title">
        <div className="wrap feature-hero-intro">
          <p className="mono eyebrow eyebrow--num">
            {catalog.features.breadcrumb} / {feature.label}
          </p>
          <h1 id="feature-hero-title">{feature.title}</h1>
          <p className="feature-hero-deck">{feature.deck}</p>
          <div className="feature-hero-action">
            <DownloadButton copy={catalog.download} variant="hero" />
          </div>
        </div>
      </section>

      <div className="feature-rows">
        {stories.map((story, index) => {
          const wallPositions = ["50% 36%", "55% 58%", "44% 50%"] as const;
          const visual =
            index === 0 ? (
              <AgentPickerDemo demo={demo} />
            ) : index === 1 ? (
              <ConversationMatrixDemo demo={demo} />
            ) : (
              <figure className="afd-figure afd-figure--handoff">
                <HandoffDemo copy={demo.copy.handoff} locale={locale} />
              </figure>
            );
          return (
            <section className="feature-row" id={`section-${index + 1}`} key={story.index}>
              <div className="feature-row-copy">
                <p className="mono eyebrow eyebrow--num">{story.index}</p>
                <h2>{story.title}</h2>
                {story.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
              <div
                className="feature-row-stage feature-row-stage--wall"
                style={{ "--wall-pos": wallPositions[index] } as React.CSSProperties}
              >
                {visual}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
