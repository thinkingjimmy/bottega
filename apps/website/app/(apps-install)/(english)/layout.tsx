/**
 * [INPUT]: Global CSS and SiteDocument with English locale and website analytics disabled.
 * [OUTPUT]: Isolated root layout for the unprefixed English /apps/install/[packageId]/ route.
 * [POS]: Ensures the App install guide route never loads Google Tag or third-party analytics scripts.
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../globals.css";
import { SiteDocument } from "@/components/site-document";

export default function EnglishAppInstallLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteDocument locale="en" analytics={false}>
      {children}
    </SiteDocument>
  );
}
