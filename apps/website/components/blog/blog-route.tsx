/**
 * [INPUT]: Uses Locale, dynamic blog route segments, getBlogSlugs, readBlogPost, pagination resolvers, buildMetadata, BlogHubPageView, and BlogPostPageView.
 * [OUTPUT]: Exports shared buildBlogRouteMetadata and BlogRoutePageView for both English and localized /blog/[...slug]/ routes.
 * [POS]: Locale-neutral dynamic Blog route dispatcher shared by app/(english)/blog/[...slug]/page.tsx and app/[locale]/blog/[...slug]/page.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { BlogHubPageView } from "@/components/blog/blog-hub-page";
import { BlogPostPageView } from "@/components/blog/blog-post-page";
import {
  blogPageLogicalPath,
  countBlogPages,
  parseBlogRouteSegments,
  resolveBlogHubMetadata,
} from "@/lib/blog/pagination";
import { blogOpenGraphImage, getBlogSlugs, readBlogPost } from "@/lib/blog/posts";
import { getCatalog, type Locale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

export function buildBlogRouteMetadata(locale: Locale, segments: readonly string[]) {
  const slugs = getBlogSlugs();
  const target = parseBlogRouteSegments(segments, slugs);
  if (!target) return {};
  const catalog = getCatalog(locale);

  if (target.kind === "page") {
    const { title, description } = resolveBlogHubMetadata(
      catalog.blog,
      target.page,
      countBlogPages(slugs.length),
    );
    return buildMetadata({
      locale,
      logicalPath: blogPageLogicalPath(target.page),
      title,
      description,
      catalog,
    });
  }

  const post = readBlogPost(locale, target.slug);
  if (!post) return {};
  return buildMetadata({
    locale,
    logicalPath: `/blog/${post.slug}/`,
    title: post.title,
    description: post.metaDescription,
    catalog,
    image: blogOpenGraphImage(post),
    article: {
      headline: post.title,
      datePublished: post.date,
      dateModified: post.updated ?? post.date,
      author: post.author,
      section: post.category,
    },
  });
}

export async function BlogRoutePageView({
  locale,
  segments,
}: {
  locale: Locale;
  segments: readonly string[];
}) {
  const target = parseBlogRouteSegments(segments, getBlogSlugs());
  if (!target) notFound();
  if (target.kind === "page") {
    return <BlogHubPageView locale={locale} page={target.page} />;
  }
  return <BlogPostPageView locale={locale} slug={target.slug} />;
}
