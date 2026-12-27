/**
 * [INPUT]: Uses theme/platform pre-paint scripts, optional Google Tag scripts, local Caveat/Allo/Geist webfonts, and one locale.
 * [OUTPUT]: Exports SiteDocument, the shared HTML root for English, prefixed locale, and tracker-free auth route trees.
 * [POS]: Multi-root-layout document boundary that guarantees a build-time-correct html lang, preloads display/UI fonts, and scopes website analytics.
 * [PROTOCOL]: Update this header when making changes.
 */

import localFont from "next/font/local";
import type { Locale } from "@/lib/i18n/locale";
import { GOOGLE_TAG_BOOT, GOOGLE_TAG_SRC, PLATFORM_BOOT, THEME_BOOT } from "./boot";
import { ThemeRuntime } from "./theme";

const caveat = localFont({
  src: "../public/fonts/caveat-latin-v23.woff2",
  weight: "400 700",
  display: "swap",
  variable: "--font-caveat",
});

export function SiteDocument({
  children,
  locale,
  analytics = true,
}: {
  children: React.ReactNode;
  locale: Locale;
  analytics?: boolean;
}) {
  return (
    <html
      lang={locale}
      className={caveat.variable}
      data-theme="light"
      data-theme-mode="auto"
      data-platform="mac"
      suppressHydrationWarning
    >
      <head>
        <link
          rel="preload"
          href="/fonts/allo-friendly-1.1.0.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/geist-sans-1.9.2.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT + PLATFORM_BOOT }} />
        {analytics ? (
          <>
            <link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs.txt" />
            <script async src={GOOGLE_TAG_SRC} />
            <script dangerouslySetInnerHTML={{ __html: GOOGLE_TAG_BOOT }} />
          </>
        ) : null}
      </head>
      <body>
        <ThemeRuntime />
        {children}
      </body>
    </html>
  );
}
