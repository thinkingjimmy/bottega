/**
 * [INPUT]: Uses Locale, optional BlogTopic and page number, SiteCatalog, readBlogPosts, topic and pagination helpers, BlogHubContent, PageStructuredData, DownloadSection, and shared site chrome.
 * [OUTPUT]: Exports BlogHubPageView rendering the localized /blog/, /blog/page/[page]/, and /blog/topic/[topic]/ editorial magazine hubs with category filtering, pinning, 7:5 lead, and adaptive grid.
 * [POS]: Locale-neutral Blog hub composition for all posts and topic-filtered views.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/blog/blog.css";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  countBlogPages,
  resolveBlogHubMetadata,
  resolveBlogTopicMetadata,
} from "@/lib/blog/pagination";
import { readBlogPosts } from "@/lib/blog/posts";
import {
  countPostsByTopic,
  filterPostsByTopic,
  getActiveBlogTopics,
  type BlogTopic,
} from "@/lib/blog/topics";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { BlogHubContent, type BlogHubItem, type BlogTopicTab } from "./blog-hub-content";

export function BlogHubPageView({
  locale,
  page = 1,
  topic,
}: {
  locale: Locale;
  page?: number;
  topic?: BlogTopic;
}) {
  const catalog = getCatalog(locale);
  const copy = catalog.blog;
  const allPosts = readBlogPosts(locale);
  const posts = topic ? filterPostsByTopic(allPosts, topic) : allPosts;
  const topicCounts = countPostsByTopic(allPosts);
  const activeTopics = getActiveBlogTopics(allPosts);
  const logicalPath = topic ? blogTopicLogicalPath(topic, page) : blogPageLogicalPath(page);
  const totalPages = countBlogPages(posts.length);
  const { title, description } = topic
    ? resolveBlogTopicMetadata(copy.topics[topic], page, totalPages)
    : resolveBlogHubMetadata(copy, page, totalPages);

  const topicTabs: BlogTopicTab[] = [
    {
      id: "all",
      label: copy.allTopics,
      href: localizedPath(locale, "/blog/"),
      count: allPosts.length,
      active: !topic,
    },
    ...activeTopics.map((topicId) => ({
      id: topicId,
      label: copy.topics[topicId].label,
      href: localizedPath(locale, blogTopicLogicalPath(topicId)),
      count: topicCounts[topicId],
      active: topic === topicId,
      accent: topicId === "craft",
    })),
  ];

  const items: BlogHubItem[] = posts.map((post, index) => ({
    slug: post.slug,
    href: localizedPath(locale, `/blog/${post.slug}/`),
    title: post.title,
    description: post.description,
    date: post.date,
    category: post.category,
    pinned: post.pinned,
    ...(post.seriesOrder !== undefined ? { seriesOrder: post.seriesOrder } : {}),
    readingTime: post.readingTime,
    cover: post.cover,
    ...(index === 0
      ? {
          outline: post.headings
            .slice(0, 4)
            .map((heading) => heading.label)
            .join(" · "),
        }
      : {}),
  }));

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={catalog}
        title={title}
        description={description}
      />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={logicalPath}
      />
      <main className="blog-hub">
        <BlogHubContent
          locale={locale}
          items={items}
          copy={copy}
          page={page}
          topic={topic}
          topicTabs={topicTabs}
        />
        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
