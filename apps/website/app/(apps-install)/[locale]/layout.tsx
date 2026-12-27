/**
 * [INPUT]: Global CSS, prefixed locale params, locale validation, and SiteDocument with analytics disabled.
 * [OUTPUT]: Isolated root layouts for locale-prefixed /apps/install/[packageId]/ routes.
 * [POS]: Ensures localized App install guide routes never load Google Tag or third-party analytics scripts.
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../globals.css";
import { notFound } from "next/navigation";
import { SiteDocument } from "@/components/site-document";
import { PREFIXED_LOCALES, parseLocale } from "@/lib/i18n";

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => PREFIXED_LOCALES.map((locale) => ({ locale }));

export default async function LocaleAppInstallLayout({ children, params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return (
    <SiteDocument locale={locale} analytics={false}>
      {children}
    </SiteDocument>
  );
}
