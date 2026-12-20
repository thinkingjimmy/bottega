/**
 * [INPUT]: Uses localized SiteCatalog, the repository URL, Reveal, shared icons, and TrustShowcase.
 * [OUTPUT]: Exports TrustSection with the editorial header, single right-aligned GitHub CTA, and the 2-step open-source & relay-only showcase.
 * [POS]: Third homepage section after AgentsSection, matching the 368px split accordion axis of the preceding sections.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { D, Glyph, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { LazyTrustShowcase } from "./lazy-showcases";

export function TrustSection({ catalog }: { catalog: SiteCatalog }) {
  const copy = catalog.home.trust;

  return (
    <section className="home-section home-section--table-end" id="local-first">
      <Reveal>
        <div className="home-section-head">
          <div className="home-section-intro">
            <h2 className="home-title">
              {copy.title[0]}
              <br />
              {copy.title[1]}
            </h2>
            <p className="home-lede">{copy.lede}</p>
          </div>

          <a
            className="home-section-cta home-section-cta--external"
            href={REPO}
            rel="noreferrer"
            target="_blank"
          >
            <Glyph d={D.github} size={16} />
            <span>{copy.github}</span>
            <Stroke d={D.arrowUpRight} size={13} width={1.9} />
          </a>
        </div>

        <LazyTrustShowcase copy={copy.showcase} />
      </Reveal>
    </section>
  );
}
