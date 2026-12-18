/**
 * [INPUT]: Uses localized SiteCatalog, the repository URL, Reveal, shared icons, Tile, TerminalFigure, and Story/FigureCard.
 * [OUTPUT]: Exports TrustSection as the standalone Source & privacy section with five local-first/open-source claims and the terminal build verification row.
 * [POS]: Third homepage section, dedicated to open source, local files, relay-only Connect transport, and zero telemetry.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { REPO } from "@/lib/release";
import { D, Glyph, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { Tile } from "./figures/dock-marks";
import { TerminalFigure } from "./figures/terminal-figure";
import { FigureCard, Story } from "./story";

const CLAIM_TILES = [
  { id: "folder", icon: D.folder, tone: "blue" },
  { id: "relayOnly", icon: D.shieldCheck, tone: "green" },
  { id: "noTelemetry", icon: D.chartColumn, tone: "graphite" },
  { id: "accounts", icon: D.bot, tone: "fitness" },
  { id: "openSource", icon: D.gitFork, tone: "violet" },
] as const;

export function TrustSection({ catalog, locale }: { catalog: SiteCatalog; locale: Locale }) {
  const copy = catalog.home.trust;
  return (
    <section className="home-section home-section--table-end" id="local-first">
      <Reveal>
        <h2 className="home-title">
          {copy.title[0]}
          <br />
          {copy.title[1]}
        </h2>
        <p className="home-lede">{copy.lede}</p>

        <div className="cell-grid cell-grid--5 cell-grid--full-width">
          {CLAIM_TILES.map(({ id, icon, tone }) => {
            const claim = copy.claims[id];
            return (
              <div className="cell" key={id}>
                <div className="cell-head">
                  <Tile tone={tone} size={28} lifted>
                    <Stroke d={icon} size={16} width={2.1} />
                  </Tile>
                  <span>{claim.title}</span>
                </div>
                <p>{claim.body}</p>
              </div>
            );
          })}
        </div>

        <div className="stories stories--table">
          <Story
            number="01"
            eyebrow={copy.source.eyebrow}
            title={copy.source.title}
            body={copy.source.body}
            locale={locale}
            readMore={catalog.common.readMore}
            figure={
              <FigureCard position="40% 50%" fill>
                <TerminalFigure copy={copy.source} />
              </FigureCard>
            }
          >
            {/* 开源说的是两件事：能读它（隐私声明可查证），也能拿走它发自己的版本。 */}
            <div className="source-actions">
              <a
                className="source-button source-button--primary"
                href={REPO}
                rel="noreferrer"
                target="_blank"
              >
                <Glyph d={D.github} size={16} />
                {copy.source.fork}
              </a>
              <a className="source-button" href={REPO} rel="noreferrer" target="_blank">
                {copy.source.browse}
              </a>
            </div>
          </Story>
        </div>
      </Reveal>
    </section>
  );
}
