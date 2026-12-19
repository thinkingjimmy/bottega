/**
 * [INPUT]: Uses localized BlogHubItem summaries, catalog.blog copy, pagination helpers, icons, Next.js navigation hooks, and next/link.
 * [OUTPUT]: Exports BlogHubItem and BlogHubContent rendering the Editorial Magazine blog index (Page 1 lead + 3-col grid, Page 2+ 3-col grid, and URL-synced architectural pagination).
 * [POS]: Interactive presentation body of the /blog/ hub inside BlogHubPageView.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  buildBlogPageTokens,
  countBlogPages,
  formatBlogPageIndicator,
  parseBlogPageParam,
  sliceBlogPage,
} from "@/lib/blog/pagination";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";

export type BlogHubItem = {
  slug: string;
  href: string;
  title: string;
  description: string;
  date: string;
  category: string;
  readingTime: string;
  cover: string | null;
  outline?: string;
};

type BlogCopy = SiteCatalog["blog"];

function BlogPageParamSync({
  totalPages,
  onPageChange,
}: {
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  const searchParams = useSearchParams();
  const rawPage = searchParams.get("page");

  useEffect(() => {
    const query = rawPage === null ? "" : `?page=${encodeURIComponent(rawPage)}`;
    onPageChange(parseBlogPageParam(query, totalPages));
  }, [rawPage, totalPages, onPageChange]);

  return null;
}

function BlogMeta({
  category,
  date,
  readingTime,
}: {
  category: string;
  date: string;
  readingTime: string;
}) {
  return (
    <div className="blog-card-meta">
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

export function BlogHubContent({ items, copy }: { items: readonly BlogHubItem[]; copy: BlogCopy }) {
  const router = useRouter();
  const totalPages = countBlogPages(items.length);
  const [page, setPage] = useState(1);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const goToPage = useCallback(
    (nextPage: number) => {
      if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
      setPage(nextPage);

      const url = new URL(window.location.href);
      if (nextPage === 1) {
        url.searchParams.delete("page");
      } else {
        url.searchParams.set("page", String(nextPage));
      }
      router.push(`${url.pathname}${url.search}${url.hash}`, { scroll: false });

      headingRef.current?.focus({ preventScroll: true });
      const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
    },
    [page, router, totalPages],
  );

  const slice = sliceBlogPage(items, page);
  const pageTokens = totalPages > 1 ? buildBlogPageTokens(slice.page, totalPages) : [];

  return (
    <>
      {totalPages > 1 ? (
        <Suspense fallback={null}>
          <BlogPageParamSync totalPages={totalPages} onPageChange={setPage} />
        </Suspense>
      ) : null}

      <header className="wrap blog-hub-intro">
        <div className="blog-hub-intro-row">
          <div className="blog-hub-intro-copy">
            <h1 ref={headingRef} tabIndex={-1}>
              {copy.title}
            </h1>
            <p className="blog-hub-lede">{copy.introduction}</p>
          </div>
          {totalPages > 1 && slice.page > 1 ? (
            <p className="mono blog-hub-page-status">
              {formatBlogPageIndicator(copy.pagination.pageIndicator, slice.page, totalPages)}
            </p>
          ) : null}
        </div>
      </header>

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
          className={slice.lead ? "blog-grid" : "blog-grid blog-grid--top-bordered"}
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
          <button
            type="button"
            className="blog-page-nav"
            disabled={slice.page <= 1}
            onClick={() => goToPage(slice.page - 1)}
          >
            <Stroke d={D.arrowLeft} size={14} width={1.8} />
            <span>{copy.pagination.previous}</span>
          </button>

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
              ) : (
                <button
                  type="button"
                  className="mono blog-page-num"
                  aria-current={token === slice.page ? "page" : undefined}
                  aria-label={copy.pagination.pageLabel.replaceAll("{page}", String(token))}
                  onClick={() => goToPage(token)}
                  key={token}
                >
                  {token}
                </button>
              ),
            )}
          </div>

          <button
            type="button"
            className="blog-page-nav"
            disabled={slice.page >= totalPages}
            onClick={() => goToPage(slice.page + 1)}
          >
            <span>{copy.pagination.next}</span>
            <Stroke d={D.arrowRight} size={14} width={1.8} />
          </button>
        </nav>
      ) : null}
    </>
  );
}
