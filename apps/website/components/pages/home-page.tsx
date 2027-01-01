/**
 * [INPUT]: Uses SiteCatalog, localizedPath, page structured data, HeroShowcase, dual hero CTAs, home sections, and LazyAppsSection behind BOTTEGA_HIDDEN_FEATURES.
 * [OUTPUT]: Exports the localized homepage with its hero, accented headings, open-source credits and static JSON-LD.
 * [POS]: Locale-neutral home composition and section visibility.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/home.css";
import Link from "next/link";
import { createDemoData } from "@/lib/agents";
import { getCatalog, localizedPath, type Locale } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { DownloadSection } from "../download-section";
import { HeroShowcase } from "../hero";
import { AgentsSection } from "../home/agents-section";
import { CommunitySection } from "../home/community-section";
import { LazyAppsSection } from "../home/apps-section-lazy";
import { FaqSection } from "../home/faq-section";
import { SectionAccent } from "../home/section-accent";
import { TrustSection } from "../home/trust-section";
import { WorkflowSection } from "../home/workflow-section";
import { D, Stroke } from "../icons";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { featuresFor } from "../features/catalog";
import { PageStructuredData } from "./structured-data";

const BOTTEGA_HIDDEN_FEATURES: ReadonlySet<string> = new Set(["home-apps"]);

export function HomePageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const demo = createDemoData(catalog);
  const features = featuresFor(catalog);
  const hero = catalog.home.hero;

  return (
    <>
      <PageStructuredData locale={locale} logicalPath="/" catalog={catalog} />
      <SiteHeader locale={locale} catalog={catalog} features={features} />
      <main>
        <section className="site-hero" id="top" aria-labelledby="hero-title">
          <HeroShowcase
            demo={demo}
            copy={hero}
            actions={
              <>
                <DownloadButton copy={catalog.download} variant="hero" />
                <Link className="hero-secondary-cta" href={localizedPath(locale, "/design-notes/")}>
                  <span>{hero.designDetailsCta}</span>
                  <Stroke d={D.arrowRight} size={14} width={2} />
                </Link>
              </>
            }
          />
        </section>
        <div className="content">
          <WorkflowSection demo={demo} catalog={catalog} locale={locale} />
          <AgentsSection demo={demo} catalog={catalog} locale={locale} />
          <TrustSection copy={catalog.home.trust} />
          {!BOTTEGA_HIDDEN_FEATURES.has("home-apps") && (
            <LazyAppsSection demo={demo} catalog={catalog} locale={locale} />
          )}
          <FaqSection locale={locale} copy={catalog.home.faq} />
          <CommunitySection
            locale={locale}
            copy={catalog.thanks.home}
            notes={catalog.thanks.libraries}
          />
          <DownloadSection
            catalog={catalog}
            title={
              <SectionAccent phrase={catalog.downloadSection.highlightPhrase}>
                {catalog.downloadSection.title}
              </SectionAccent>
            }
          />
        </div>
      </main>
      <div className="content">
        <SiteFooter locale={locale} logicalPath="/" catalog={catalog} />
      </div>
    </>
  );
}
