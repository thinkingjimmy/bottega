/**
 * [INPUT]: Receives localized 404 and site chrome copy, and reads the URL's locale prefix.
 * [OUTPUT]: Renders the compass and one link to the corresponding homepage.
 * [POS]: Interactive content of the shared static 404 document.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useState } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { DEFAULT_LOCALE, isLocale, localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { SiteFooterView, type SiteFooterCopy } from "../site-footer-view";
import { SiteHeader, type SiteHeaderFeature } from "../site-header";
import styles from "./not-found.module.css";

type Translation = SiteCatalog["notFound"] &
  Pick<SiteCatalog, "nav" | "download"> & {
    locale: Locale;
    features: SiteHeaderFeature[];
    footer: SiteFooterCopy;
  };

function Compass() {
  return (
    <div className={styles.number} aria-hidden="true">
      4
      <span className={styles.compass}>
        <span className={styles.fitment}>
          <span className={styles.glass}>
            <i className={styles.ticks} />
            <i className={styles.quarter} />
            <i className={styles.axis} />
            <span className={styles.bearing}>N</span>
            <span className={styles.bearing}>E</span>
            <span className={styles.bearing}>S</span>
            <span className={styles.bearing}>W</span>
            <span className={styles.needle} />
            <i className={styles.hub} />
          </span>
        </span>
      </span>
      4
    </div>
  );
}

export function NotFoundPage({ translations }: { translations: Translation[] }) {
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);
  const copy = translations.find((entry) => entry.locale === locale)!;

  // Static hosts serve the same 404.html for every path. Keep the original URL intact.
  useEffect(() => {
    const prefix = window.location.pathname.split("/")[1];
    if (isLocale(prefix)) setLocale(prefix);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `404 · ${copy.message}`;
  }, [locale, copy.message]);

  return (
    <div className="content" lang={locale}>
      <SiteHeader locale={locale} catalog={copy} features={copy.features} />
      <main className={`site-hero ${styles.page}`}>
        <div className="hero-atelier-sky hero-atelier-dots" aria-hidden="true" />
        <Compass />
        <h1 aria-label={`404. ${copy.message}`}>{copy.message}</h1>
        <a className={styles.home} href={localizedPath(locale, "/")}>
          <Stroke d={D.arrowLeft} size={17} width={1.85} />
          {copy.home}
        </a>
      </main>
      <SiteFooterView
        locale={locale}
        copy={copy.footer}
        logicalPath="/"
        onSelectLocale={setLocale}
      />
    </div>
  );
}
