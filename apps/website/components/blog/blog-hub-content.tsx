/**
 * [INPUT]: Uses localized BlogHubItem summaries, topic tabs, optional active BlogTopic, Locale, current page number, catalog.blog copy, pagination helpers, icons, and next/link.
 * [OUTPUT]: Exports BlogHubItem, BlogTopicTab, and BlogHubContent rendering the Editorial Magazine blog index with crawlable topic filter strip, pinned/ordered 7:5 lead, adaptive hairline grid, and static link pagination.
 * [POS]: Server-rendered presentation body of the /blog/, /blog/page/[page]/, and /blog/topic/[topic]/ hubs inside BlogHubPageView.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  buildBlogPageTokens,
  countBlogPages,
  formatBlogPageIndicator,
  sliceBlogPage,
} from "@/lib/blog/pagination";
import type { BlogTopic } from "@/lib/blog/topics";
import type { Locale, SiteCatalog } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";

export type BlogTopicTab = {
  id: "all" | BlogTopic;
  label: string;
  href: string;
  count: number;
  active: boolean;
  accent?: boolean;
};

export type BlogHubItem = {
  slug: string;
  href: string;
  title: string;
  description: string;
  date: string;
  category: string;
  pinned?: boolean;
  seriesOrder?: number;
  readingTime: string;
  cover: string | null;
  outline?: string;
};

type BlogCopy = SiteCatalog["blog"];

function formatSeriesOrder(order: number): string {
  return String(order).padStart(2, "0");
}

function BlogMeta({
  category,
  date,
  readingTime,
  pinnedLabel,
  seriesOrder,
}: {
  category: string;
  date: string;
  readingTime: string;
  pinnedLabel?: string;
  seriesOrder?: number;
}) {
  return (
    <div className="blog-card-meta">
      {pinnedLabel ? (
        <span className="blog-pin-badge">
          <Stroke d={D.pin} size={11} width={2} />
          <span>{pinnedLabel}</span>
        </span>
      ) : null}
      {seriesOrder !== undefined ? (
        <span className="mono blog-order-badge">{formatSeriesOrder(seriesOrder)}</span>
      ) : null}
      {category ? <span className="blog-card-cat">{category}</span> : null}
      {category && date ? (
        <span className="blog-meta-sep" aria-hidden="true">
          ·
        </span>
      ) : null}
      {date ? (
        <time className="mono blog-card-date" dateTime={date}>
          {date}
        </time>
      ) : null}
      {(category || date) && readingTime ? (
        <span className="blog-meta-sep" aria-hidden="true">
          ·
        </span>
      ) : null}
      {readingTime ? <span className="blog-card-time">{readingTime}</span> : null}
    </div>
  );
}

export function BlogHubContent({
  locale,
  items,
  copy,
  page = 1,
  topic,
  topicTabs = [],
}: {
  locale: Locale;
  items: readonly BlogHubItem[];
  copy: BlogCopy;
  page?: number;
  topic?: BlogTopic;
  topicTabs?: readonly BlogTopicTab[];
}) {
  const totalPages = countBlogPages(items.length);
  const slice = sliceBlogPage(items, page);
  const pageTokens = totalPages > 1 ? buildBlogPageTokens(slice.page, totalPages) : [];
  const pageHref = (targetPage: number) =>
    localizedPath(
      locale,
      topic ? blogTopicLogicalPath(topic, targetPage) : blogPageLogicalPath(targetPage),
    );
  const heading = topic ? copy.topics[topic].label : copy.title;
  const lede = topic ? copy.topics[topic].metaDescription : copy.introduction;
  const showSeriesOrder = topic === "craft";
  const gridColClass =
    slice.grid.length === 1
      ? " blog-grid--cols-1"
      : slice.grid.length === 2
        ? " blog-grid--cols-2"
        : "";

  return (
    <>
      <header className="wrap blog-hub-intro">
        <div className="blog-hub-intro-row">
          <div className="blog-hub-intro-copy">
            {topic ? (
              <p className="mono eyebrow blog-hub-eyebrow">
                <Link href={localizedPath(locale, "/blog/")}>{copy.eyebrow}</Link> /{" "}
                {copy.topics[topic].label}
              </p>
            ) : null}
            <h1>{heading}</h1>
            <p className="blog-hub-lede">{lede}</p>
          </div>
          {totalPages > 1 && slice.page > 1 ? (
            <p className="mono blog-hub-page-status">
              {formatBlogPageIndicator(copy.pagination.pageIndicator, slice.page, totalPages)}
            </p>
          ) : null}
        </div>

        {topicTabs.length > 1 ? (
          <nav className="blog-topic-nav" aria-label={copy.topicNavLabel}>
            {topicTabs.map((tab) => (
              <Link
                key={tab.id}
                className="blog-topic-tab"
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
              >
                {tab.accent ? <span className="blog-topic-dot" aria-hidden="true" /> : null}
                <span>{tab.label}</span>
                <span className="mono blog-topic-count">{tab.count}</span>
              </Link>
            ))}
          </nav>
        ) : null}
      </header>

      {topic === "craft" && slice.page === 1 ? (
        <div className="blog-series-banner">
          <div className="wrap blog-series-banner-inner">
            <p>{copy.topics.craft.seriesBanner}</p>
            <Link
              className="blog-series-banner-link"
              href={localizedPath(locale, "/design-notes/")}
            >
              <span>{copy.topics.craft.designNotesCta}</span>
              <Stroke d={D.arrowRight} size={14} width={1.8} />
            </Link>
          </div>
        </div>
      ) : null}

      {slice.lead ? (
        <section className="blog-lead" aria-label={copy.leadSectionLabel}>
          <Link
            className={
              slice.lead.cover ? "blog-lead-link" : "blog-lead-link blog-lead-link--no-media"
            }
            href={slice.lead.href}
          >
            {slice.lead.cover ? (
              <div className="blog-lead-media" aria-hidden="true">
                <div className="blog-cover-frame">
                  <img src={slice.lead.cover} alt="" width={1280} height={720} decoding="async" />
                </div>
              </div>
            ) : null}

            <div className="blog-lead-body">
              <div className="blog-lead-main">
                <BlogMeta
                  category={slice.lead.category}
                  date={slice.lead.date}
                  readingTime={slice.lead.readingTime}
                  pinnedLabel={slice.lead.pinned ? copy.pinnedLabel : undefined}
                  seriesOrder={showSeriesOrder ? slice.lead.seriesOrder : undefined}
                />
                <h2>{slice.lead.title}</h2>
                <p className="blog-lead-desc">{slice.lead.description}</p>
                {slice.lead.outline ? (
                  <div className="blog-lead-outline">
                    <span className="blog-lead-outline-label">{copy.outlineLabel}</span>
                    <p className="blog-lead-outline-text">{slice.lead.outline}</p>
                  </div>
                ) : null}
              </div>

              <div className="blog-card-foot blog-card-foot--lead">
                <span className="blog-row-read">
                  <span>{copy.readPost}</span>
                  <Stroke d={D.arrowRight} size={15} width={1.8} />
                </span>
              </div>
            </div>
          </Link>
        </section>
      ) : null}

      {slice.grid.length > 0 ? (
        <section
          className={`${slice.lead ? "blog-grid" : "blog-grid blog-grid--top-bordered"}${gridColClass}`}
          aria-label={copy.morePostsLabel}
        >
          {slice.grid.map((post) => (
            <Link className="blog-card" href={post.href} key={post.slug}>
              <div className="blog-card-top">
                {post.cover ? (
                  <div className="blog-cover-frame" aria-hidden="true">
                    <img
                      src={post.cover}
                      alt=""
                      width={1280}
                      height={720}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                ) : null}
                <BlogMeta
                  category={post.category}
                  date={post.date}
                  readingTime={post.readingTime}
                  seriesOrder={showSeriesOrder ? post.seriesOrder : undefined}
                />
                <h2>{post.title}</h2>
                <p className="blog-card-desc">{post.description}</p>
              </div>

              <div className="blog-card-foot">
                <span className="blog-row-read">
                  <span>{copy.readPost}</span>
                  <Stroke d={D.arrowRight} size={14} width={1.8} />
                </span>
              </div>
            </Link>
          ))}
        </section>
      ) : null}

      {totalPages > 1 ? (
        <nav className="blog-pagination" aria-label={copy.pagination.label}>
          {slice.page <= 1 ? (
            <span className="blog-page-nav blog-page-nav--disabled" aria-disabled="true">
              <Stroke d={D.arrowLeft} size={14} width={1.8} />
              <span>{copy.pagination.previous}</span>
            </span>
          ) : (
            <Link className="blog-page-nav" href={pageHref(slice.page - 1)} rel="prev">
              <Stroke d={D.arrowLeft} size={14} width={1.8} />
              <span>{copy.pagination.previous}</span>
            </Link>
          )}

          <div className="blog-page-rail">
            {pageTokens.map((token, index) =>
              token === "ellipsis" ? (
                <span
                  className="mono blog-page-ellipsis"
                  aria-hidden="true"
                  key={`ellipsis-${index}`}
                >
                  …
                </span>
              ) : token === slice.page ? (
                <span
                  className="mono blog-page-num"
                  aria-current="page"
                  aria-label={copy.pagination.pageLabel.replaceAll("{page}", String(token))}
                  key={token}
                >
                  {token}
                </span>
              ) : (
                <Link
                  className="mono blog-page-num"
                  href={pageHref(token)}
                  aria-label={copy.pagination.pageLabel.replaceAll("{page}", String(token))}
                  key={token}
                >
                  {token}
                </Link>
              ),
            )}
          </div>

          {slice.page >= totalPages ? (
            <span className="blog-page-nav blog-page-nav--disabled" aria-disabled="true">
              <span>{copy.pagination.next}</span>
              <Stroke d={D.arrowRight} size={14} width={1.8} />
            </span>
          ) : (
            <Link className="blog-page-nav" href={pageHref(slice.page + 1)} rel="next">
              <span>{copy.pagination.next}</span>
              <Stroke d={D.arrowRight} size={14} width={1.8} />
            </Link>
          )}
        </nav>
      ) : null}
    </>
  );
}
