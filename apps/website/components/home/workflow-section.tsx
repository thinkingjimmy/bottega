/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, Reveal, shared icons, Tile, BuildStory, ReviewUiStory, and DocsStory.
 * [OUTPUT]: Exports WorkflowSection with the five-stage overview grid and the Build apps (01), Review UI (02), and Docs & data (03) story rows.
 * [POS]: First homepage section after the hero, connecting the hero's design-preview-verify promise to interactive product stories.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { Tile } from "./figures/dock-marks";
import { BuildStory } from "./stories/workspace/build-story";
import { DocsStory } from "./stories/workspace/docs-story";
import { ReviewUiStory } from "./stories/workspace/review-ui-story";

const STAGE_TILES = [
  { id: "design", icon: D.layoutTemplate, tone: "blue" },
  { id: "preview", icon: D.smartphone, tone: "fitness" },
  { id: "verify", icon: D.shieldCheck, tone: "green" },
  { id: "docs", icon: D.fileText, tone: "graphite" },
  { id: "base", icon: D.database, tone: "violet" },
] as const;

export function WorkflowSection({
  demo,
  catalog,
  locale,
}: {
  demo: DemoData;
  catalog: SiteCatalog;
  locale: Locale;
}) {
  const copy = catalog.home.workflow;
  const readMore = catalog.common.readMore;

  return (
    <section className="home-section home-section--table-end" id="workflow">
      <Reveal>
        <h2 className="home-title">
          {copy.title[0]}
          <br />
          {copy.title[1]}
        </h2>
        <p className="home-lede">{copy.lede}</p>

        <div className="cell-grid cell-grid--5 cell-grid--full-width">
          {STAGE_TILES.map(({ id, icon, tone }) => {
            const stage = copy.stages[id];
            return (
              <div className="cell" key={id}>
                <div className="cell-head">
                  <Tile tone={tone} size={28} lifted>
                    <Stroke d={icon} size={16} width={2.1} />
                  </Tile>
                  <span>{stage.title}</span>
                </div>
                <span className="cell-note">{stage.note}</span>
                <p>{stage.body}</p>
              </div>
            );
          })}
        </div>

        <div className="stories stories--table">
          <BuildStory copy={copy.build} demo={demo} locale={locale} readMore={readMore} />
          <ReviewUiStory copy={copy.reviewUi} demo={demo} locale={locale} readMore={readMore} />
          <DocsStory copy={copy.docs} demo={demo} locale={locale} readMore={readMore} />
        </div>
      </Reveal>
    </section>
  );
}
