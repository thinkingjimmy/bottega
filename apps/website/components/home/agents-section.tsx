/**
 * [INPUT]: Uses BACKENDS, localized SiteCatalog and DemoData, AgentLogo, Reveal, HandoffReel, BuildStory, DocsStory, and Story.
 * [OUTPUT]: Exports AgentsSection with Agent cards and the Handoff, Build apps, and Docs & data stories as rows of the same table.
 * [POS]: First home section after the hero
 * [PROTOCOL]: Update this header when making changes.
 */

import { BACKENDS, type DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AgentLogo } from "../icons";
import { Reveal } from "../reveal";
import { HandoffReel } from "./stories/handoff/handoff-reel";
import { BuildStory } from "./stories/workspace/build-story";
import { DocsStory } from "./stories/workspace/docs-story";
import { Story } from "./story";

export function AgentsSection({
  demo,
  catalog,
  locale,
}: {
  demo: DemoData;
  catalog: SiteCatalog;
  locale: Locale;
}) {
  const copy = catalog.home.agents;
  const readMore = catalog.common.readMore;
  return (
    <section className="home-section home-section--table-end" id="agents">
      <Reveal>
        <h2 className="home-title">
          {copy.title[0]}
          <br />
          {copy.title[1]}
        </h2>
        <p className="home-lede">{copy.lede}</p>

        <div className="cell-grid cell-grid--5 cell-grid--full-width">
          {BACKENDS.map((backend) => (
            <div className="cell" key={backend.id}>
              <div className="cell-head">
                <AgentLogo backend={backend.id} size={18} />
                <span>{backend.cli}</span>
              </div>
              <span className="cell-cmd">{backend.login}</span>
              <p>{copy.roster[backend.id]}</p>
            </div>
          ))}
          <div className="cell">
            <div className="cell-head">
              <span className="cell-marks" aria-hidden="true">
                <AgentLogo backend="hermes" size={16} />
                <AgentLogo backend="pi" size={16} />
                <AgentLogo backend="deepseek" size={16} />
              </span>
              <span>{copy.more.title}</span>
            </div>
            <span className="cell-note">{copy.more.connection}</span>
            <p>{copy.more.description}</p>
          </div>
        </div>

        <div className="stories stories--table">
          <Story
            number="01"
            eyebrow={copy.handoff.eyebrow}
            title={copy.handoff.title}
            body={copy.handoff.body}
            slug="agents"
            locale={locale}
            readMore={readMore}
            figure={<HandoffReel demo={demo} locale={locale} />}
          />
          <BuildStory copy={copy.build} demo={demo} locale={locale} readMore={readMore} />
          <DocsStory copy={copy.docs} demo={demo} locale={locale} readMore={readMore} />
        </div>
      </Reveal>
    </section>
  );
}
