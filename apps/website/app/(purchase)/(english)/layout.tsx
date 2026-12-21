/**
 * [INPUT]: Uses global CSS and SiteDocument with the English locale and website analytics disabled
 * [OUTPUT]: Exports the root layout of the unprefixed English /purchase/done/ route
 * [POS]: Isolated root layout so the page where the checkout returns the buyer never loads third-party analytics scripts
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../globals.css";
import { SiteDocument } from "@/components/site-document";

export default function EnglishPurchaseLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteDocument locale="en" analytics={false}>
      {children}
    </SiteDocument>
  );
}
