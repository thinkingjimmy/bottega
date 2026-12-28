/**
 * [INPUT]: Uses localized SiteCatalog, the repository URL, Reveal, shared icons, and TrustTerminalCard.
 * [OUTPUT]: Exports TrustSection rendering the Atelier Tactile 44/56 pure open-source split (left narrative + 3 verifiable commitments + dark keycap GitHub CTA; right porcelain verification terminal card).
 * [POS]: Third homepage section after AgentsSection, breaking the full-width-header rhythm before FaqSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Fragment } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { D, Glyph, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { TrustTerminalCard } from "./trust/trust-terminal-card";

const POINT_ICONS = [D.shieldCheck, D.folder, D.circleCheck] as const;

export function TrustSection({ catalog }: { catalog: SiteCatalog }) {
  const copy = catalog.home.trust;

  return (
    <section
      className="home-section home-section--trust"
      id="local-first"
      aria-labelledby="trust-title"
    >
      <Reveal>
        <div className="trust-wrap">
          <div className="trust-split">
            <div className="trust-left">
              <h2 className="trust-title" id="trust-title">
                {copy.title.map((line, index) => (
                  <Fragment key={line}>
                    {index > 0 ? <br /> : null}
                    {line}
                  </Fragment>
                ))}
              </h2>

              <p className="trust-lede">{copy.lede}</p>

              <ul className="trust-points">
                {copy.points.map((point, index) => (
                  <li className="trust-point" key={point.title}>
                    <span className="trust-point-ico" aria-hidden="true">
                      <Stroke d={POINT_ICONS[index] ?? D.circleCheck} size={17} width={1.9} />
                    </span>
                    <span>
                      <strong>{point.title}</strong> {point.body}
                    </span>
                  </li>
                ))}
              </ul>

              <a className="trust-gh-cta" href={REPO} rel="noreferrer" target="_blank">
                <Glyph d={D.github} size={16} />
                <span>{copy.github}</span>
                <Stroke d={D.arrowUpRight} size={13} width={2} />
              </a>
            </div>

            <TrustTerminalCard copy={copy.showcase} />
          </div>
        </div>
      </Reveal>
    </section>
  );
}
