/**
 * [INPUT]: Uses Locale, optional BlogTopic and page number, SiteCatalog, readBlogPosts, topic and pagination helpers, BlogHubContent, PageStructuredData, DownloadSection, and shared site chrome.
 * [OUTPUT]: Exports BlogHubPageView rendering the localized /blog/, /blog/page/[page]/, and /blog/topic/[topic]/ directories with topic counts and pagination.
 * [POS]: Locale-neutral Blog hub composition for all posts and topic-filtered views.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/blog/blog-directory.css";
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
import { BlogHubContent, type BlogTopicTab } from "./blog-hub-content";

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
    })),
  ];

  return (
    <div className="content blog-page">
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
          posts={posts}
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
