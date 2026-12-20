/**
 * [INPUT]: Uses Locale, optional page number, SiteCatalog, readBlogPosts, pagination helpers, BlogHubContent, PageStructuredData, DownloadSection, and shared site chrome.
 * [OUTPUT]: Exports BlogHubPageView rendering the localized /blog/ and /blog/page/[page]/ editorial magazine hub and post grid.
 * [POS]: Locale-neutral Blog hub composition.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/blog/blog.css";
import { blogPageLogicalPath, countBlogPages, resolveBlogHubMetadata } from "@/lib/blog/pagination";
import { readBlogPosts } from "@/lib/blog/posts";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { BlogHubContent, type BlogHubItem } from "./blog-hub-content";

export function BlogHubPageView({ locale, page = 1 }: { locale: Locale; page?: number }) {
  const catalog = getCatalog(locale);
  const copy = catalog.blog;
  const posts = readBlogPosts(locale);
  const logicalPath = blogPageLogicalPath(page);
  const { title, description } = resolveBlogHubMetadata(copy, page, countBlogPages(posts.length));
  const items: BlogHubItem[] = posts.map((post, index) => ({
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
        logicalPath={logicalPath}
        catalog={catalog}
        title={title}
        description={description}
      />
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <main className="blog-hub">
        <BlogHubContent locale={locale} items={items} copy={copy} page={page} />
        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
