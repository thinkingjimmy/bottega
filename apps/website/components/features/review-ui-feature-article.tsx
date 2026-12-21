"use client";

/**
 * [INPUT]: Uses localized Review UI feature copy, DemoData, DownloadButton, Tile, Story/FigureCard, shared icons, and ReviewUiWindow.
 * [OUTPUT]: Exports ReviewUiFeatureArticle rendering the /features/review-ui/ landing page with integrity pillars and three full-fidelity StoryWindow rows.
 * [POS]: Dedicated Review UI feature landing page matching the homepage's table grid and product window visual system.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import type { DemoData } from "@/lib/agents";
import type { Locale, SiteCatalog } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { Tile } from "../home/figures/dock-marks";
import {
  ReviewUiThemeToggle,
  ReviewUiWindow,
  type ReviewUiMode,
  type ReviewUiTheme,
} from "../home/stories/workspace/review-ui-panel";
import { FigureCard, Story } from "../home/story";
import { D, Stroke } from "../icons";
import type { ReviewUiFeatureRecord } from "./catalog";

const PILLAR_TILES = [
  { icon: D.camera, tone: "blue" },
  { icon: D.shieldCheck, tone: "green" },
  { icon: D.fileText, tone: "graphite" },
] as const;

const STORY_SPECS: readonly { number: string; mode: ReviewUiMode; wallPos: string }[] = [
  { number: "01", mode: "journey", wallPos: "50% 42%" },
  { number: "02", mode: "branch", wallPos: "60% 38%" },
  { number: "03", mode: "evidence", wallPos: "42% 60%" },
];

export function ReviewUiFeatureArticle({
  feature,
  catalog,
  demo,
  locale,
}: {
  feature: ReviewUiFeatureRecord;
  catalog: SiteCatalog;
  demo: DemoData;
  locale: Locale;
}) {
  const copy = catalog.features["review-ui"];
  const toggleCopy = catalog.home.workflow.reviewUi;
  const [theme, setTheme] = useState<ReviewUiTheme>("light");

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

      <section
        className="home-section home-section--table-end review-ui-band"
        aria-label={feature.label}
      >
        <div className="cell-grid cell-grid--3 cell-grid--full-width">
          {copy.pillars.map((pillar, index) => {
            const tile = PILLAR_TILES[index];
            return (
              <div className="cell" key={pillar.title}>
                <div className="cell-head">
                  <Tile tone={tile.tone} size={28} lifted>
                    <Stroke d={tile.icon} size={16} width={2.1} />
                  </Tile>
                  <span>{pillar.title}</span>
                </div>
                <p>{pillar.body}</p>
              </div>
            );
          })}
        </div>

        <div className="stories stories--table">
          {copy.stories.map((story, index) => {
            const spec = STORY_SPECS[index];
            return (
              <section className="ws-story" aria-label={story.eyebrow} key={story.eyebrow}>
                <Story
                  number={spec.number}
                  eyebrow={story.eyebrow}
                  title={story.title}
                  body={story.body}
                  locale={locale}
                  readMore={catalog.common.readMore}
                  headingLevel="h2"
                  figure={
                    <FigureCard position={spec.wallPos} flow>
                      <ReviewUiWindow mode={spec.mode} theme={theme} demo={demo} locale={locale} />
                    </FigureCard>
                  }
                >
                  <ul className="feature-checks">
                    {story.points.map((point) => (
                      <li key={point}>
                        <Stroke d={D.check} size={15} width={2.1} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                  {index === 0 ? (
                    <ReviewUiThemeToggle
                      theme={theme}
                      onChange={setTheme}
                      label={toggleCopy.themeSwitchLabel}
                      lightLabel={toggleCopy.themeLight}
                      darkLabel={toggleCopy.themeDark}
                    />
                  ) : null}
                </Story>
              </section>
            );
          })}
        </div>
      </section>
    </main>
  );
}
