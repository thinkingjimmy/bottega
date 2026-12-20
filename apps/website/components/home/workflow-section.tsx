/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, next/link, localizedPath, shared icons, Reveal, and WorkflowShowcase.
 * [OUTPUT]: Exports WorkflowSection with the editorial header, right-aligned CTA button to /features/why-all-in-one/, and the 6-step interactive workflow showcase.
 * [POS]: First homepage section after the hero, showing specs, Canvas design, live iPhone preview, UI review, Base/Slides, and PR/Issue management all in one place.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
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
            href={localizedPath(locale, "/features/why-all-in-one/")}
          >
            <span>{copy.featureCta}</span>
            <Stroke d={D.arrowRight} size={14} width={1.9} />
          </Link>
        </div>

        <WorkflowShowcase copy={copy.showcase} demo={demo} locale={locale} />
      </Reveal>
    </section>
  );
}
