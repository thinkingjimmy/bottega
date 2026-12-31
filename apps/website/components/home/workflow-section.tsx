/**
 * [INPUT]: Uses localized SiteCatalog and DemoData, next/link, localizedPath, shared icons, Reveal, and LazyWorkflowAtelierShowcase.
 * [OUTPUT]: Exports WorkflowSection with the All-in-one showcase and shared section action.
 * [POS]: First homepage section after the hero, flowing directly from Hero without a section divider.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { Reveal } from "../reveal";
import { LazyWorkflowAtelierShowcase } from "./lazy-showcases";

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
    <section className="home-section home-section--workflow" id="workflow">
      <Reveal>
        <LazyWorkflowAtelierShowcase
          copy={copy}
          demo={demo}
          locale={locale}
          cta={
            <Link
              className="home-section-cta"
              href={localizedPath(locale, "/features/why-all-in-one/")}
            >
              <span>{copy.featureCta}</span>
              <Stroke d={D.arrowRight} />
            </Link>
          }
        />
      </Reveal>
    </section>
  );
}
