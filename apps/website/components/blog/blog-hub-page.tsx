/**
 * [INPUT]: Uses Locale, SiteCatalog, readBlogPosts, BlogHubContent, PageStructuredData, DownloadSection, and shared site chrome.
 * [OUTPUT]: Exports BlogHubPageView rendering the localized /blog/ editorial magazine hub and post grid.
 * [POS]: Locale-neutral Blog hub composition.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/blog/blog.css";
import { readBlogPosts } from "@/lib/blog/posts";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { BlogHubContent, type BlogHubItem } from "./blog-hub-content";

const LOGICAL_PATH = "/blog/";

export function BlogHubPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.blog;
  const items: BlogHubItem[] = readBlogPosts(locale).map((post, index) => ({
    slug: post.slug,
    href: localizedPath(locale, `/blog/${post.slug}/`),
    title: post.title,
    description: post.description,
    date: post.date,
    category: post.category,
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
        logicalPath={LOGICAL_PATH}
        catalog={catalog}
        title={copy.metaTitle}
        description={copy.metaDescription}
      />
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <main className="blog-hub">
        <BlogHubContent items={items} copy={copy} />
        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
