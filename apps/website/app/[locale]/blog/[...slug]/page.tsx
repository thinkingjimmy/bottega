/**
 * [INPUT]: Uses locale validation, getBlogSlugs, buildBlogDynamicParams, buildBlogRouteMetadata, and BlogRoutePageView.
 * [OUTPUT]: Statically renders localized MDX blog posts (/{locale}/blog/[slug]/) and paginated hub pages (/{locale}/blog/page/[n]/).
 * [POS]: Canonical non-English dynamic Blog route.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-post.css";
import { notFound } from "next/navigation";
import { BlogRoutePageView, buildBlogRouteMetadata } from "@/components/blog/blog-route";
import { buildBlogDynamicParams } from "@/lib/blog/pagination";
import { getBlogSlugs } from "@/lib/blog/posts";
import { parseLocale } from "@/lib/i18n";

type Props = { params: Promise<{ locale: string; slug: string[] }> };

export const dynamicParams = false;
export const generateStaticParams = () => buildBlogDynamicParams(getBlogSlugs());

export async function generateMetadata({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale) return {};
  return buildBlogRouteMetadata(locale, values.slug);
}

export default async function LocalizedBlogRoutePage({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale) notFound();
  return <BlogRoutePageView locale={locale} segments={values.slug} />;
}
