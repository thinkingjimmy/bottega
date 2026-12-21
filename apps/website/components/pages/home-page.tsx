/**
 * [INPUT]: Uses SiteCatalog, page structured data, the hero sky and preview, home sections, and LazyAppsSection behind BOTTEGA_HIDDEN_FEATURES.
 * [OUTPUT]: Exports the localized homepage with its animated hero and static JSON-LD.
 * [POS]: Locale-neutral home composition and section visibility
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/home.css";
import { createDemoData } from "@/lib/agents";
import { getCatalog, type Locale } from "@/lib/i18n";
import { DownloadButton } from "../download";
import { DownloadSection } from "../download-section";
import { Hero, HeroSky } from "../hero";
import { AgentsSection } from "../home/agents-section";
import { LazyAppsSection } from "../home/apps-section-lazy";
import { FaqSection } from "../home/faq-section";
import { TrustSection } from "../home/trust-section";
import { WorkflowSection } from "../home/workflow-section";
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
          <HeroSky />
          <div className="hero-intro">
            <h1 id="hero-title">
              <span className="hero-title-line">{hero.title[0]}</span>{" "}
              <span className="hero-title-line">{hero.title[1]}</span>
            </h1>
            <p>{hero.description}</p>
            <DownloadButton copy={catalog.download} variant="hero" />
          </div>
          <Hero demo={demo} copy={hero} />
        </section>
        <div className="content">
          <WorkflowSection demo={demo} catalog={catalog} locale={locale} />
          <AgentsSection demo={demo} catalog={catalog} locale={locale} />
          <TrustSection catalog={catalog} />
          {!BOTTEGA_HIDDEN_FEATURES.has("home-apps") && (
            <LazyAppsSection demo={demo} catalog={catalog} locale={locale} />
          )}
          <FaqSection locale={locale} catalog={catalog} />
          <DownloadSection catalog={catalog} />
        </div>
      </main>
      <div className="content">
        <SiteFooter locale={locale} logicalPath="/" catalog={catalog} />
      </div>
    </>
  );
}
