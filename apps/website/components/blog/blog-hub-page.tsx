/**
 * [INPUT]: Uses Locale, SiteCatalog, readBlogPosts, PageStructuredData, DownloadSection, icons, and shared site chrome.
 * [OUTPUT]: Exports BlogHubPageView rendering the localized /blog/ index and post list.
 * [POS]: Locale-neutral Blog hub composition.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { readBlogPosts } from "@/lib/blog/posts";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { D, Stroke } from "../icons";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";

const LOGICAL_PATH = "/blog/";

export function BlogHubPageView({ locale }: { locale: Locale }) {
  const catalog = getCatalog(locale);
  const copy = catalog.blog;
  const posts = readBlogPosts(locale);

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
        <div className="wrap blog-hub-intro">
          <p className="mono eyebrow eyebrow--num">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p className="blog-hub-lede">{copy.introduction}</p>
        </div>

        <section className="blog-list" aria-label={copy.eyebrow}>
          {posts.map((post) => (
            <Link
              className="blog-row"
              href={localizedPath(locale, `/blog/${post.slug}/`)}
              key={post.slug}
            >
              <div className="mono blog-row-meta">
                <time dateTime={post.date}>{post.date}</time>
                {post.category ? <span className="blog-row-cat">{post.category}</span> : null}
              </div>
              <div className="blog-row-body">
                <h2>{post.title}</h2>
                <p>{post.description}</p>
                <div className="blog-row-foot">
                  <span className="blog-row-read">
                    <span>{copy.readPost}</span>
                    <Stroke d={D.arrowRight} size={14} width={1.8} />
                  </span>
                  {post.readingTime ? (
                    <span className="mono blog-row-time">{post.readingTime}</span>
                  ) : null}
                </div>
              </div>
            </Link>
          ))}
        </section>

        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={LOGICAL_PATH} catalog={catalog} />
    </div>
  );
}
