/**
 * [INPUT]: Uses Locale, slug, SiteCatalog, createDemoData, readBlogPost, MdxContent, FeatureSidebar, DownloadSection, icons, and site chrome.
 * [OUTPUT]: Exports BlogPostPageView rendering one MDX blog post with interactive demos, right-rail TOC, and closing DownloadSection.
 * [POS]: Locale-neutral Blog article composition.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-post.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createDemoData } from "@/lib/agents";
import { MdxContent } from "@/lib/blog/mdx";
import { blogOpenGraphImage, readBlogPost } from "@/lib/blog/posts";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { FeatureSidebar } from "../features/feature-sidebar";
import { D, Stroke } from "../icons";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";

export async function BlogPostPageView({ locale, slug }: { locale: Locale; slug: string }) {
  const post = readBlogPost(locale, slug);
  if (!post) notFound();

  const catalog = getCatalog(locale);
  const demo = createDemoData(catalog);
  const copy = catalog.blog;
  const logicalPath = `/blog/${post.slug}/`;

  return (
    <div className="content">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={catalog}
        title={post.title}
        description={post.description}
        image={blogOpenGraphImage(post)}
        article={{
          headline: post.title,
          datePublished: post.date,
          author: post.author,
          section: post.category,
        }}
      />
      <SiteHeader locale={locale} catalog={catalog} features={featuresFor(catalog)} />
      <div className="feature-layout blog-layout">
        <article className="feature-article blog-article">
          <div className="blog-article-inner">
            <p className="mono eyebrow">
              <Link href={localizedPath(locale, "/blog/")}>{copy.eyebrow}</Link>
              {post.category ? ` / ${post.category}` : null}
            </p>
            <h1>{post.title}</h1>
            <p className="feature-deck">{post.description}</p>
            <div className="mono blog-post-meta">
              <span>{post.author}</span>
              {post.date ? (
                <>
                  <span aria-hidden="true">·</span>
                  <time dateTime={post.date}>{post.date}</time>
                </>
              ) : null}
              {post.readingTime ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{post.readingTime}</span>
                </>
              ) : null}
            </div>

            <div className="blog-post-divider" />

            <MdxContent source={post.body} locale={locale} catalog={catalog} demo={demo} />

            <div className="blog-post-back">
              <Link href={localizedPath(locale, "/blog/")}>
                <Stroke d={D.arrowLeft} size={14} width={1.8} />
                <span>{copy.backToBlog}</span>
              </Link>
            </div>
          </div>
        </article>
        <FeatureSidebar label={catalog.features.onThisPage} sections={post.headings} />
      </div>
      <DownloadSection catalog={catalog} />
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
