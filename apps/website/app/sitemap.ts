/**
 * [INPUT]: Uses the public site origin, five locales, localized paths, Design Details, features, comparisons, blog posts/pagination, changelog entries, and legal/compare dates
 * [OUTPUT]: Exports a static sitemap containing all self-canonical localized pages with deterministic YYYY-MM-DD lastModified dates
 * [POS]: Search discovery map for the complete localized static site
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MetadataRoute } from "next";
import { FEATURE_SLUGS, type FeatureSlug } from "@/components/features/catalog";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  getBlogExtraPageNumbers,
} from "@/lib/blog/pagination";
import { getBlogSlugs, readBlogPosts } from "@/lib/blog/posts";
import { countPostsByTopic, getActiveBlogTopics, type BlogTopic } from "@/lib/blog/topics";
import { readEntries } from "@/lib/changelog";
import { COMPARE_SLUGS, getCompareCatalog } from "@/lib/compare";
import { getCatalog } from "@/lib/i18n";
import { LOCALES, localizedPath, type Locale } from "@/lib/i18n/locale";
import { SITE_URL } from "@/lib/seo/site";

export const dynamic = "force-static";

const ISO_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;

const STATIC_LAST_MODIFIED = {
  "/": "2026-12-22",
  "/pricing/": "2026-12-22",
  "/design-notes/": "2026-12-23",
  "/thanks/": "2026-12-03",
} as const;

const FEATURE_LAST_MODIFIED: Record<FeatureSlug, string> = {
  "why-all-in-one": "2026-12-20",
  "remote-control": "2026-12-22",
  "review-ui": "2026-12-20",
  apps: "2026-12-20",
  customizable: "2026-12-20",
  base: "2026-12-22",
};

function extractIsoDate(text: string, label: string): string {
  const match = text.match(ISO_DATE_RE);
  if (!match?.[1]) {
    throw new Error(`Expected YYYY-MM-DD date in ${label}, got: ${text}`);
  }
  return match[1];
}

export default function sitemap(): MetadataRoute.Sitemap {
  const blogSlugs = getBlogSlugs();
  const canonicalPosts = readBlogPosts("en");
  const activeTopics = getActiveBlogTopics(canonicalPosts);
  const topicCounts = countPostsByTopic(canonicalPosts);
  const localeDates = new Map(
    LOCALES.map((locale) => {
      const catalog = getCatalog(locale);
      const compare = getCompareCatalog(locale);
      const posts = readBlogPosts(locale);
      const postDates = new Map(posts.map((post) => [post.slug, post.updated ?? post.date]));
      const latestBlogDate = [...postDates.values()].sort().at(-1);
      if (!latestBlogDate) {
        throw new Error(`Expected at least one blog post date for ${locale} sitemap`);
      }
      const topicDates = new Map<BlogTopic, string>(
        activeTopics.map((topic) => {
          const latestTopicDate = posts
            .filter((post) => post.topic === topic)
            .map((post) => post.updated ?? post.date)
            .sort()
            .at(-1);
          if (!latestTopicDate) {
            throw new Error(`Expected at least one blog post date for ${locale} topic ${topic}`);
          }
          return [topic, latestTopicDate] as const;
        }),
      );
      return [
        locale,
        {
          postDates,
          topicDates,
          latestBlogDate,
          changelog: extractIsoDate(readEntries(locale)[0]?.date ?? "", `changelog.${locale}.md`),
          privacy: extractIsoDate(catalog.privacy.updated, `${locale}.privacy.updated`),
          terms: extractIsoDate(catalog.terms.updated, `${locale}.terms.updated`),
          compare: extractIsoDate(compare.ui.updated, `${locale}.compare.ui.updated`),
        },
      ] as const;
    }),
  );

  const entries: Array<{ logicalPath: string; lastModified: (locale: Locale) => string }> = [
    { logicalPath: "/", lastModified: () => STATIC_LAST_MODIFIED["/"] },
    { logicalPath: "/pricing/", lastModified: () => STATIC_LAST_MODIFIED["/pricing/"] },
    { logicalPath: "/design-notes/", lastModified: () => STATIC_LAST_MODIFIED["/design-notes/"] },
    {
      logicalPath: "/blog/",
      lastModified: (locale) => localeDates.get(locale)!.latestBlogDate,
    },
    ...getBlogExtraPageNumbers(blogSlugs.length).map((page) => ({
      logicalPath: blogPageLogicalPath(page),
      lastModified: (locale: Locale) => localeDates.get(locale)!.latestBlogDate,
    })),
    ...activeTopics.flatMap((topic) => [
      {
        logicalPath: blogTopicLogicalPath(topic),
        lastModified: (locale: Locale) => localeDates.get(locale)!.topicDates.get(topic)!,
      },
      ...getBlogExtraPageNumbers(topicCounts[topic]).map((page) => ({
        logicalPath: blogTopicLogicalPath(topic, page),
        lastModified: (locale: Locale) => localeDates.get(locale)!.topicDates.get(topic)!,
      })),
    ]),
    ...blogSlugs.map((slug) => ({
      logicalPath: `/blog/${slug}/`,
      lastModified: (locale: Locale) => {
        const date = localeDates.get(locale)!.postDates.get(slug);
        if (!date) throw new Error(`Missing blog date for ${locale}/${slug}`);
        return date;
      },
    })),
    { logicalPath: "/changelog/", lastModified: (locale) => localeDates.get(locale)!.changelog },
    { logicalPath: "/privacy-policy/", lastModified: (locale) => localeDates.get(locale)!.privacy },
    { logicalPath: "/terms-of-service/", lastModified: (locale) => localeDates.get(locale)!.terms },
    { logicalPath: "/thanks/", lastModified: () => STATIC_LAST_MODIFIED["/thanks/"] },
    { logicalPath: "/compare/", lastModified: (locale) => localeDates.get(locale)!.compare },
    ...COMPARE_SLUGS.map((slug) => ({
      logicalPath: `/compare/${slug}/`,
      lastModified: (locale: Locale) => localeDates.get(locale)!.compare,
    })),
    ...FEATURE_SLUGS.map((slug) => ({
      logicalPath: `/features/${slug}/`,
      lastModified: () => FEATURE_LAST_MODIFIED[slug],
    })),
  ];

  return entries.flatMap(({ logicalPath, lastModified }) => {
    const languages = Object.fromEntries([
      ["x-default", `${SITE_URL}${logicalPath}`],
      ...LOCALES.map((locale) => [locale, `${SITE_URL}${localizedPath(locale, logicalPath)}`]),
    ]);
    return LOCALES.map((locale) => ({
      url: `${SITE_URL}${localizedPath(locale, logicalPath)}`,
      lastModified: lastModified(locale),
      alternates: { languages },
    }));
  });
}
