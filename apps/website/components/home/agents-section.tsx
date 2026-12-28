/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, next/link, localizedPath, shared icons, Reveal, and LazyRemoteAgentsBento.
 * [OUTPUT]: Exports AgentsSection rendering the Atelier Tactile Bento layout with the clean open-gallery header, right-aligned /features/remote-control/ dark keycap CTA, unified 3-scene Remote Control theater, Obsidian 16-plan keycap anchor, and frameless Multi-Agent handoff reel.
 * [POS]: Second homepage section after WorkflowSection, sharing its open-gallery horizontal rail and Atelier display typography.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { LazyRemoteAgentsBento } from "./lazy-showcases";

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
  const phoneTime = catalog.home.hero.phoneTime;

  return (
    <section className="home-section home-section--agents" id="agents">
      <Reveal>
        <div className="rab-wrap">
          <div className="rab-head">
            <h2 className="rab-title">
              {copy.title[0]}
              <br />
              {copy.title[1]}
            </h2>
            <div className="rab-subrow">
              <p className="rab-lede">{copy.lede}</p>
              <div className="rab-cta-slot">
                <Link className="wfa-cta" href={localizedPath(locale, "/features/remote-control/")}>
                  <span>{copy.featureCta}</span>
                  <Stroke d={D.arrowRight} size={14} width={2} />
                </Link>
              </div>
            </div>
          </div>

          <LazyRemoteAgentsBento
            copy={copy.showcase}
            workflowCopy={catalog.home.workflow.showcase}
            demo={demo}
            locale={locale}
            phoneTime={phoneTime}
          />
        </div>
      </Reveal>
    </section>
  );
}
