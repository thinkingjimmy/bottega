/**
 * [INPUT]: Uses Locale, dynamic blog route segments, getBlogSlugs, readBlogPost, readBlogPosts, topic/pagination resolvers, buildMetadata, BlogHubPageView, and BlogPostPageView.
 * [OUTPUT]: Exports getBlogStaticParams, buildBlogRouteMetadata, and BlogRoutePageView for both English and localized /blog/[...slug]/ routes including topic hubs and pagination.
 * [POS]: Locale-neutral dynamic Blog route dispatcher shared by app/(english)/blog/[...slug]/page.tsx and app/[locale]/blog/[...slug]/page.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { BlogHubPageView } from "@/components/blog/blog-hub-page";
import { BlogPostPageView } from "@/components/blog/blog-post-page";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  buildBlogDynamicParams,
  countBlogPages,
  parseBlogRouteSegments,
  resolveBlogHubMetadata,
  resolveBlogTopicMetadata,
} from "@/lib/blog/pagination";
import { blogOpenGraphImage, getBlogSlugs, readBlogPost, readBlogPosts } from "@/lib/blog/posts";
import { countPostsByTopic } from "@/lib/blog/topics";
import { getCatalog, type Locale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

function getBlogTopicCounts() {
  return countPostsByTopic(readBlogPosts("en"));
}

export function getBlogStaticParams() {
  return buildBlogDynamicParams(getBlogSlugs(), getBlogTopicCounts());
}

export function buildBlogRouteMetadata(locale: Locale, segments: readonly string[]) {
  const slugs = getBlogSlugs();
  const topicCounts = getBlogTopicCounts();
  const target = parseBlogRouteSegments(segments, slugs, topicCounts);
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

  if (target.kind === "topic") {
    const topicTotal = topicCounts[target.topic] ?? 0;
    const { title, description } = resolveBlogTopicMetadata(
      catalog.blog.topics[target.topic],
      target.page,
      countBlogPages(topicTotal),
    );
    return buildMetadata({
      locale,
      logicalPath: blogTopicLogicalPath(target.topic, target.page),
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
    title: post.metaTitle,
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
  const target = parseBlogRouteSegments(segments, getBlogSlugs(), getBlogTopicCounts());
  if (!target) notFound();
  if (target.kind === "page") {
    return <BlogHubPageView locale={locale} page={target.page} />;
  }
  if (target.kind === "topic") {
    return <BlogHubPageView locale={locale} topic={target.topic} page={target.page} />;
  }
  return <BlogPostPageView locale={locale} slug={target.slug} />;
}
