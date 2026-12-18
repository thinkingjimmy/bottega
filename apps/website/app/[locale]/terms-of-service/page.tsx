/**
 * [INPUT]: Uses locale validation, localized terms metadata, and TermsPageView
 * [OUTPUT]: Statically renders four canonical locale-prefixed terms of service pages
 * [POS]: Canonical non-English terms of service route
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { TermsPageView } from "@/components/pages/terms-page";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  return buildMetadata({
    locale,
    logicalPath: "/terms-of-service/",
    title: catalog.terms.metaTitle,
    description: catalog.terms.metaDescription,
    catalog,
  });
}

export default async function LocalizedTermsPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <TermsPageView locale={locale} />;
}
