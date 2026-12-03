/**
 * [INPUT]: Uses theme and platform pre-paint scripts, the local Caveat asset, and one locale.
 * [OUTPUT]: Exports SiteDocument, the shared HTML root for English and prefixed locale route trees
 * [POS]: Multi-root-layout document boundary that guarantees a build-time-correct html lang and owns the one webfont the site loads
 * [PROTOCOL]: Update this header when making changes.
 */

import localFont from "next/font/local";
import type { Locale } from "@/lib/i18n/locale";
import { PLATFORM_BOOT, THEME_BOOT } from "./boot";
import { ThemeRuntime } from "./theme";

const caveat = localFont({
  src: "../public/fonts/caveat-latin-v23.woff2",
  weight: "400 700",
  display: "swap",
  variable: "--font-caveat",
});

export function SiteDocument({ children, locale }: { children: React.ReactNode; locale: Locale }) {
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
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT + PLATFORM_BOOT }} />
      </head>
      <body>
        <ThemeRuntime />
        {children}
      </body>
    </html>
  );
}
