/**
 * [INPUT]: Uses locale validation, localized Special Thanks metadata, and ThanksPageView.
 * [OUTPUT]: Statically renders four canonical locale-prefixed Special Thanks pages.
 * [POS]: Canonical non-English Special Thanks route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { ThanksPageView } from "@/components/pages/thanks-page";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  return buildMetadata({
    locale,
    logicalPath: "/thanks/",
    title: catalog.thanks.metaTitle,
    description: catalog.thanks.metaDescription,
    catalog,
  });
}

export default async function LocalizedThanksPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <ThanksPageView locale={locale} />;
}
