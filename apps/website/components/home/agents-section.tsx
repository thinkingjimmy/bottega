/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, next/link, localizedPath, shared icons, Reveal, and RemoteAgentsShowcase.
 * [OUTPUT]: Exports AgentsSection with the right-aligned /features/remote-control/ CTA button and the 4-step remote control & multi-Agent showcase.
 * [POS]: Second homepage section after WorkflowSection, matching its 368px split accordion axis and header CTA grammar.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { RemoteAgentsShowcase } from "./remote-agents/remote-agents-showcase";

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
    <section className="home-section home-section--table-end" id="agents">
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

          <Link
            className="home-section-cta"
            href={localizedPath(locale, "/features/remote-control/")}
          >
            <span>{copy.featureCta}</span>
            <Stroke d={D.arrowRight} size={14} width={1.9} />
          </Link>
        </div>

        <RemoteAgentsShowcase
          copy={copy.showcase}
          workflowCopy={catalog.home.workflow.showcase}
          demo={demo}
          locale={locale}
          phoneTime={phoneTime}
        />
      </Reveal>
    </section>
  );
}
