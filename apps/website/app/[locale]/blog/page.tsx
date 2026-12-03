/**
 * [INPUT]: Uses locale validation, localized Blog hub metadata, and BlogHubPageView.
 * [OUTPUT]: Statically renders four canonical locale-prefixed Blog hub pages.
 * [POS]: Canonical non-English /{locale}/blog/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { BlogHubPageView } from "@/components/blog/blog-hub-page";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  return buildMetadata({
    locale,
    logicalPath: "/blog/",
    title: catalog.blog.metaTitle,
    description: catalog.blog.metaDescription,
    catalog,
  });
}

export default async function LocalizedBlogHubPage({ params }: Props) {
  const locale = parseLocale((await params).locale);
  if (!locale) notFound();
  return <BlogHubPageView locale={locale} />;
}
