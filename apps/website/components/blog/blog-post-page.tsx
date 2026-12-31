/**
 * [INPUT]: Uses localized blog posts, related posts, MDX, FeatureSidebar, blog artwork, author profiles and site chrome.
 * [OUTPUT]: Exports BlogPostPageView with a compact masthead, responsive contents and Keep reading.
 * [POS]: Locale-neutral Blog article composition.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-post.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createDemoData } from "@/lib/agents";
import { MdxContent } from "@/lib/blog/mdx";
import { blogOpenGraphImage, readBlogPost, readBlogPosts } from "@/lib/blog/posts";
import { resolveRelatedPosts } from "@/lib/blog/related";
import { getCatalog, type Locale, type SiteCatalog } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import {
  DEVELOPER_AVATAR_PATH,
  DEVELOPER_GITHUB_URL,
  DEVELOPER_X_URL,
} from "@/lib/seo/structured-data";
import { DownloadSection } from "../download-section";
import { featuresFor } from "../features/catalog";
import { FeatureSidebar } from "../features/feature-sidebar";
import { D, Glyph, Stroke } from "../icons";
import { PageStructuredData } from "../pages/structured-data";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { BlogCard, BlogCover, BlogMeta, BlogPostTitle } from "./blog-card";

function BlogAuthor({ author, copy }: { author: string; copy: SiteCatalog["blog"]["authorCard"] }) {
  if (author !== "Jimmy") return <span>{author}</span>;
  return (
    <aside className="blog-author-card" aria-label={copy.eyebrow}>
      <button type="button" className="blog-byline" popoverTarget="blog-author-profile">
        <img src={DEVELOPER_AVATAR_PATH} alt="" width={29} height={29} />
        {author}
      </button>
      <address id="blog-author-profile" popover="auto" data-markdown-ignore="true">
        <strong>{author}</strong>
        <p>{copy.role}</p>
        <p>{copy.bio}</p>
        <p className="blog-author-links">
          <a href={DEVELOPER_GITHUB_URL} target="_blank" rel="noopener noreferrer">
            <Glyph d={D.github} size={14} />
            {copy.githubLabel}
          </a>
          <a
            href={DEVELOPER_X_URL}
            aria-label={`X (${copy.xLabel})`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Glyph d={D.xSocial} size={12} />
            {copy.xLabel}
          </a>
        </p>
      </address>
    </aside>
  );
}

export async function BlogPostPageView({ locale, slug }: { locale: Locale; slug: string }) {
  const post = readBlogPost(locale, slug);
  if (!post) notFound();

  const catalog = getCatalog(locale);
  const demo = createDemoData(catalog);
  const copy = catalog.blog;
  const logicalPath = `/blog/${post.slug}/`;
  const allPosts = readBlogPosts(locale);
  const relatedPosts = resolveRelatedPosts(post.slug, allPosts);

  return (
    <div className="content blog-page">
      <PageStructuredData
        locale={locale}
        logicalPath={logicalPath}
        catalog={catalog}
        title={post.metaTitle}
        description={post.metaDescription}
        image={blogOpenGraphImage(post)}
        article={{
          headline: post.title,
          datePublished: post.date,
          dateModified: post.updated ?? post.date,
          author: post.author,
          section: post.category,
        }}
      />
      <SiteHeader
        locale={locale}
        catalog={catalog}
        features={featuresFor(catalog)}
        currentPath={logicalPath}
      />
      <main className="blog-post-page">
        <article className="blog-article">
          <header className="blog-post-header">
            <div>
              <Link className="blog-return" href={localizedPath(locale, "/blog/")}>
                <Stroke d={D.arrowLeft} size={18} width={1.8} />
                {copy.related.allPosts}
              </Link>
              <h1>
                <BlogPostTitle post={post} locale={locale} />
              </h1>
              <BlogMeta post={post} locale={locale} variant="article">
                <BlogAuthor author={post.author} copy={copy.authorCard} />
              </BlogMeta>
            </div>
            {post.cover && (
              <div className="blog-print">
                <BlogCover post={post} eager />
              </div>
            )}
          </header>
          <div className="blog-reading">
            <FeatureSidebar label={copy.outlineLabel} sections={post.headings} />
            <MdxContent source={post.body} locale={locale} catalog={catalog} demo={demo} />
          </div>
        </article>

        {relatedPosts.length > 0 && (
          <section className="blog-related" aria-labelledby="blog-related-heading">
            <div className="blog-related-header">
              <h2 id="blog-related-heading">
                <span className="blog-book" aria-hidden="true">
                  <i />
                </span>
                {copy.related.heading}
              </h2>
              <Link className="blog-return" href={localizedPath(locale, "/blog/")}>
                {copy.related.allPosts}
                <Stroke d={D.arrowRight} size={18} width={1.8} />
              </Link>
            </div>
            <div className="blog-related-grid">
              {relatedPosts.map((item) => (
                <BlogCard key={item.slug} post={item} locale={locale} variant="related" />
              ))}
            </div>
          </section>
        )}
        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
