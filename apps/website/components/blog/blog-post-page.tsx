/**
 * [INPUT]: Uses Locale, slug, SiteCatalog, createDemoData, readBlogPost, readBlogPosts, resolveRelatedPosts, MdxContent, FeatureSidebar, DownloadSection, icons, and site chrome.
 * [OUTPUT]: Exports BlogPostPageView rendering one MDX blog post in the Atelier Tactile layout: prominent top-left back keycap, deduplicated centered masthead, framed architectural cover plate, 700px prose with sticky right-rail TOC + single Author card, full-bleed Keep reading vellum band, and closing DownloadSection.
 * [POS]: Locale-neutral Blog article composition.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-post.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createDemoData } from "@/lib/agents";
import { MdxContent } from "@/lib/blog/mdx";
import { blogTopicLogicalPath } from "@/lib/blog/pagination";
import { blogOpenGraphImage, readBlogPost, readBlogPosts } from "@/lib/blog/posts";
import { resolveRelatedPosts } from "@/lib/blog/related";
import { getCatalog, type Locale } from "@/lib/i18n";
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
    <div className="content">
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
        <div className="blog-atelier-sky" aria-hidden="true" />
        <div className="blog-atelier-dots" aria-hidden="true" />

        <header className="blog-post-masthead">
          <div className="blog-post-topbar">
            <Link className="blog-back-btn" href={localizedPath(locale, "/blog/")}>
              <Stroke d={D.arrowLeft} size={15} width={1.9} />
              <span>{copy.related.allPosts}</span>
            </Link>
          </div>

          <div className="blog-post-masthead-copy">
            <div className="blog-post-meta">
              {post.category ? (
                <Link
                  className="blog-post-cat"
                  href={localizedPath(locale, blogTopicLogicalPath(post.topic))}
                >
                  {post.category}
                </Link>
              ) : null}
              {post.category && post.date ? (
                <span className="blog-meta-sep" aria-hidden="true">
                  ·
                </span>
              ) : null}
              {post.date ? (
                <time className="mono blog-post-date" dateTime={post.date}>
                  {post.date}
                </time>
              ) : null}
              {post.updated && post.updated !== post.date ? (
                <>
                  <span className="blog-meta-sep" aria-hidden="true">
                    ·
                  </span>
                  <time className="mono blog-post-date" dateTime={post.updated}>
                    {copy.updatedLabel.replaceAll("{date}", post.updated)}
                  </time>
                </>
              ) : null}
              {post.readingTime ? (
                <>
                  <span className="blog-meta-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>{post.readingTime}</span>
                </>
              ) : null}
            </div>

            <h1>{post.title}</h1>
            <p className="blog-post-deck">{post.description}</p>
          </div>

          {post.cover ? (
            <div className="blog-post-cover" aria-hidden="true">
              <img src={post.cover} alt="" width={1280} height={720} decoding="async" />
            </div>
          ) : null}
        </header>

        <div className="feature-layout blog-layout">
          <article className="feature-article blog-article">
            <div className="blog-article-inner">
              <MdxContent source={post.body} locale={locale} catalog={catalog} demo={demo} />
            </div>
          </article>

          <div className="blog-rail">
            <div className="blog-rail-sticky">
              <FeatureSidebar label={catalog.features.onThisPage} sections={post.headings} />
              {post.author === "Jimmy" ? (
                <aside className="blog-author-card" aria-label={copy.authorCard.eyebrow}>
                  <p className="mono blog-author-eyebrow">{copy.authorCard.eyebrow}</p>
                  <div className="blog-author-profile">
                    <img
                      className="blog-author-avatar"
                      src={DEVELOPER_AVATAR_PATH}
                      alt={post.author}
                      width={40}
                      height={40}
                      loading="lazy"
                      decoding="async"
                    />
                    <div className="blog-author-identity">
                      <span className="blog-author-name">{post.author}</span>
                      <span className="blog-author-role">{copy.authorCard.role}</span>
                    </div>
                  </div>
                  <p className="blog-author-bio">{copy.authorCard.bio}</p>
                  <div className="mono blog-author-links">
                    <a href={DEVELOPER_GITHUB_URL} target="_blank" rel="noopener noreferrer">
                      <Glyph d={D.github} size={13} />
                      <span>{copy.authorCard.githubLabel}</span>
                    </a>
                    <a
                      href={DEVELOPER_X_URL}
                      aria-label={`X (${copy.authorCard.xLabel})`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Glyph d={D.xSocial} size={11} />
                      <span>{copy.authorCard.xLabel}</span>
                    </a>
                  </div>
                </aside>
              ) : null}
            </div>
          </div>
        </div>

        {relatedPosts.length > 0 ? (
          <section className="blog-related" aria-labelledby="blog-related-heading">
            <div className="blog-related-inner">
              <div className="blog-related-header">
                <h2 className="blog-related-heading" id="blog-related-heading">
                  {copy.related.heading}
                </h2>
                <Link className="blog-related-all" href={localizedPath(locale, "/blog/")}>
                  <span>{copy.related.allPosts}</span>
                  <Stroke d={D.arrowRight} size={14} width={1.8} />
                </Link>
              </div>
              <div className="blog-related-grid">
                {relatedPosts.map((item) => (
                  <Link
                    className="blog-related-card"
                    href={localizedPath(locale, `/blog/${item.slug}/`)}
                    key={item.slug}
                  >
                    {item.cover ? (
                      <div className="blog-related-media" aria-hidden="true">
                        <img
                          src={item.cover}
                          alt=""
                          width={1280}
                          height={720}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                    ) : null}
                    <div className="blog-related-copy">
                      <div className="blog-related-meta">
                        {item.category ? (
                          <span className="blog-card-cat">{item.category}</span>
                        ) : null}
                        {item.category && item.date ? (
                          <span className="blog-meta-sep" aria-hidden="true">
                            ·
                          </span>
                        ) : null}
                        {item.date ? (
                          <time className="mono" dateTime={item.date}>
                            {item.date}
                          </time>
                        ) : null}
                      </div>
                      <h3 className="blog-related-title">{item.title}</h3>
                      <p className="blog-related-desc">{item.metaDescription}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        <DownloadSection catalog={catalog} />
      </main>
      <SiteFooter locale={locale} logicalPath={logicalPath} catalog={catalog} />
    </div>
  );
}
