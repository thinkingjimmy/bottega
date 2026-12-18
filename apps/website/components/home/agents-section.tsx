/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, Reveal, and RemoteAgentsShowcase.
 * [OUTPUT]: Exports AgentsSection combining mobile remote control of your computer with your existing Agent CLIs, subscriptions, and multi-Agent handoff.
 * [POS]: Second homepage section after WorkflowSection, matching its 368px split accordion axis.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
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
        <h2 className="home-title">
          {copy.title[0]}
          <br />
          {copy.title[1]}
        </h2>
        <p className="home-lede">{copy.lede}</p>

        <RemoteAgentsShowcase
          copy={copy.showcase}
          demo={demo}
          locale={locale}
          phoneTime={phoneTime}
        />
      </Reveal>
    </section>
  );
}
