/**
 * [INPUT]: Localized locale + official packageId params, localized catalog, return-page metadata, and AppInstallPageView.
 * [OUTPUT]: Statically exports /{locale}/apps/install/x-reader/ with noindex, nofollow, no-referrer, and zero analytics.
 * [POS]: Localized App-facing install handoff routes excluded from sitemap, search indexing, and website analytics.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppInstallPageView } from "@/components/pages/app-install-page";
import { INSTALLABLE_APP_PACKAGES, isInstallableAppPackageId } from "@/lib/apps/install-link";
import { PREFIXED_LOCALES, getCatalog, parseLocale } from "@/lib/i18n";
import { buildReturnPageMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string; packageId: string }> };

export const dynamicParams = false;
export const generateStaticParams = () =>
  PREFIXED_LOCALES.flatMap((locale) =>
    INSTALLABLE_APP_PACKAGES.map((packageId) => ({ locale, packageId })),
  );

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return buildReturnPageMetadata(getCatalog(locale).appInstall);
}

export default async function LocaleAppInstallPage({ params }: Props) {
  const { locale: rawLocale, packageId } = await params;
  const locale = parseLocale(rawLocale);
  if (!locale || !isInstallableAppPackageId(packageId)) notFound();
  return <AppInstallPageView locale={locale} packageId={packageId} />;
}
