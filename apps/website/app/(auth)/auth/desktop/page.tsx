/**
 * [INPUT]: Uses DesktopAuthReturnPage, server-side SiteCatalog/CompareCatalog via LOCALES, featuresFor, buildSiteFooterCopy, and non-indexed no-referrer page metadata.
 * [OUTPUT]: Statically exports /auth/desktop/ for desktop OAuth browser return handoff with server-assembled localized header/footer chrome.
 * [POS]: Utility return route excluded from sitemap and search indexing.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Metadata } from "next";
import { featuresFor } from "@/components/features/catalog";
import {
  DesktopAuthReturnPage,
  type DesktopAuthChrome,
} from "@/components/pages/desktop-auth-return-page";
import { buildSiteFooterCopy } from "@/components/site-footer";
import { getCatalog, LOCALES, type Locale } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "Signed in · Bottega",
  description: "Return to Bottega Desktop after signing in.",
  referrer: "no-referrer",
  robots: {
    index: false,
    follow: false,
  },
};

function buildChromeByLocale(): Record<Locale, DesktopAuthChrome> {
  return Object.fromEntries(
    LOCALES.map((locale) => {
      const catalog = getCatalog(locale);
      const chrome: DesktopAuthChrome = {
        nav: catalog.nav,
        features: featuresFor(catalog).map(({ slug, icon, label, menuCopy }) => ({
          slug,
          icon,
          label,
          menuCopy,
        })),
        footer: buildSiteFooterCopy(locale, catalog),
      };
      return [locale, chrome];
    }),
  ) as Record<Locale, DesktopAuthChrome>;
}

export default function DesktopAuthReturnRoute() {
  return <DesktopAuthReturnPage chromeByLocale={buildChromeByLocale()} />;
}
