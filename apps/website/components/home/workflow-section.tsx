/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, Reveal, and WorkflowShowcase.
 * [OUTPUT]: Exports WorkflowSection with the editorial header and the 5-step interactive workflow showcase.
 * [POS]: First homepage section after the hero, showing specs, Canvas design, live iPhone preview, UI review, and Base/Slides all in one place.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { Reveal } from "../reveal";
import { WorkflowShowcase } from "./workflow/workflow-showcase";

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

  return (
    <section className="home-section home-section--table-end" id="workflow">
      <Reveal>
        <h2 className="home-title">
          {copy.title[0]}
          <br />
          {copy.title[1]}
        </h2>
        <p className="home-lede">{copy.lede}</p>

        <WorkflowShowcase copy={copy.showcase} demo={demo} locale={locale} />
      </Reveal>
    </section>
  );
}
