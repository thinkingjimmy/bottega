/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, next/link, localizedPath, shared icons, Reveal, and LazyRemoteAgentsBento.
 * [OUTPUT]: Exports AgentsSection rendering the Atelier Tactile Bento layout via LazyRemoteAgentsBento with the interactive R2-A title widgets (realistic iPhone + flat real Agent ceramic tiles), right-aligned /features/remote-control/ dark keycap CTA, unified 3-scene Remote Control theater, Obsidian 16-plan keycap anchor, and frameless Multi-Agent handoff reel.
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
          <LazyRemoteAgentsBento
            agentsCopy={copy}
            workflowCopy={catalog.home.workflow.showcase}
            demo={demo}
            locale={locale}
            phoneTime={phoneTime}
            cta={
              <Link className="wfa-cta" href={localizedPath(locale, "/features/remote-control/")}>
                <span>{copy.featureCta}</span>
                <Stroke d={D.arrowRight} size={14} width={2} />
              </Link>
            }
          />
        </div>
      </Reveal>
    </section>
  );
}
