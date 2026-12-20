/**
 * [INPUT]: Uses global CSS and SiteDocument with website analytics disabled
 * [OUTPUT]: Exports the root layout for app-facing auth utility routes (/auth/desktop/)
 * [POS]: Isolated root layout so desktop OAuth return pages never load third-party analytics scripts
 * [PROTOCOL]: Update this header when making changes.
 */

import "../globals.css";
import { SiteDocument } from "@/components/site-document";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteDocument locale="en" analytics={false}>
      {children}
    </SiteDocument>
  );
}
