/**
 * [INPUT]: Uses global CSS, four static prefixed-locale params, locale validation, and SiteDocument with website analytics disabled
 * [OUTPUT]: Exports the root layouts of the four locale-prefixed /purchase/done/ routes, with build-time-correct html lang values
 * [POS]: Isolated root layout so the page where the checkout returns the buyer never loads third-party analytics scripts
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../globals.css";
import { notFound } from "next/navigation";
import { SiteDocument } from "@/components/site-document";
import { PREFIXED_LOCALES, parseLocale } from "@/lib/i18n";

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => PREFIXED_LOCALES.map((locale) => ({ locale }));

export default async function LocalePurchaseLayout({ children, params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return (
    <SiteDocument locale={locale} analytics={false}>
      {children}
    </SiteDocument>
  );
}
