/**
 * [INPUT]: Uses localized blog metadata, topic navigation, the requested page and blog copy.
 * [OUTPUT]: Exports BlogTopicTab and BlogHubContent for a filterable, paginated directory.
 * [POS]: Server-rendered body of the all-articles and topic indexes.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  buildBlogPageTokens,
  formatBlogPageIndicator,
  sliceBlogPage,
} from "@/lib/blog/pagination";
import type { BlogPostMeta } from "@/lib/blog/posts";
import type { BlogTopic } from "@/lib/blog/topics";
import type { Locale, SiteCatalog } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { BlogCard } from "./blog-card";

export type BlogTopicTab = {
  id: "all" | BlogTopic;
  label: string;
  href: string;
  count: number;
  active: boolean;
};

function BlogTitle({ title, locale }: { title: string; locale: Locale }) {
  const words = title.split(" ");
  const last = words.pop();
  const connector = locale === "zh-CN" ? words.pop() : undefined;
  return (
    <h1>
      {words.join(" ")}
      <img className="blog-mark" src="/app-icon.png" alt="" width={52} height={52} />{" "}
      {connector && `${connector} `}
      <span className="blog-underlined">
        {last}
        <svg aria-hidden="true" viewBox="0 0 200 14" preserveAspectRatio="none">
          <path
            fill="currentColor"
            d="M2 10C43 2 118 1 196 7Q199 7 198 10Q196 12 190 11C128 6 61 5 4 13Q1 13 2 10Z"
          />
        </svg>
      </span>
    </h1>
  );
}

export function BlogHubContent({
  locale,
  posts,
  copy,
  page,
  topic,
  topicTabs,
}: {
  locale: Locale;
  posts: readonly BlogPostMeta[];
  copy: SiteCatalog["blog"];
  page: number;
  topic?: BlogTopic;
  topicTabs: readonly BlogTopicTab[];
}) {
  const slice = sliceBlogPage(posts, page);
  const { totalPages } = slice;
  const pageTokens = buildBlogPageTokens(slice.page, totalPages);
  const pageHref = (targetPage: number) =>
    localizedPath(
      locale,
      topic ? blogTopicLogicalPath(topic, targetPage) : blogPageLogicalPath(targetPage),
    );

  return (
    <>
      <header className="blog-masthead">
        <BlogTitle title={copy.title} locale={locale} />
        <p>{copy.introduction}</p>
        {topicTabs.length > 1 && (
          <nav className="blog-topic-nav" aria-label={copy.topicNavLabel}>
            {topicTabs.map((tab) => (
              <Link
                key={tab.id}
                className="blog-topic-tab"
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
              >
                {tab.label}
                <span className="mono blog-topic-count">{tab.count}</span>
              </Link>
            ))}
          </nav>
        )}
        {slice.page > 1 && (
          <p className="blog-page-status">
            {formatBlogPageIndicator(copy.pagination.pageIndicator, slice.page, totalPages)}
          </p>
        )}
      </header>
      <div className="blog-directory">
        {slice.items.map((post, index) => (
          <BlogCard
            key={post.slug}
            post={post}
            locale={locale}
            variant="directory"
            eager={index === 0}
          />
        ))}
      </div>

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
