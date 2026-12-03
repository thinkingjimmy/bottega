/**
 * [INPUT]: Uses locale validation, localized privacy metadata, and PrivacyPageView
 * [OUTPUT]: Statically renders four canonical locale-prefixed privacy pages
 * [POS]: Canonical non-English privacy route
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { PrivacyPageView } from "@/components/pages/privacy-page";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  return buildMetadata({
    locale,
    logicalPath: "/privacy-policy/",
    title: catalog.privacy.metaTitle,
    description: catalog.privacy.metaDescription,
    catalog,
  });
}

export default async function LocalizedPrivacyPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <PrivacyPageView locale={locale} />;
}
