/**
 * [INPUT]: Uses localized post metadata, locale-aware links, blog copy and cover assets.
 * [OUTPUT]: Exports BlogCard, BlogCover, BlogMeta and BlogPostTitle for the directory, article and related posts.
 * [POS]: Shared server-rendered blog artwork and metadata.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { blogTopicLogicalPath } from "@/lib/blog/pagination";
import { BLOG_COVER_DIMENSIONS, type BlogPostMeta } from "@/lib/blog/posts";
import { getCatalog, type Locale } from "@/lib/i18n";
import { localizedPath } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";

type PostProps = { post: BlogPostMeta; locale: Locale };

export function BlogPostTitle({ post, locale }: PostProps) {
  if (locale !== "zh-CN") return post.title;
  // Prefer line breaks before whole words so narrow cards keep phrases together.
  const words = new Intl.Segmenter(locale, { granularity: "word" }).segment(post.title);
  return Array.from(words, ({ segment, index }) => (
    <Fragment key={index}>
      {index > 0 && /^\p{Script=Han}{2}/u.test(segment) && <wbr />}
      {segment}
    </Fragment>
  ));
}

export function BlogCover({ post, eager }: { post: BlogPostMeta; eager?: boolean }) {
  if (!post.cover) return null;
  return (
    <span className="blog-cover">
      <img
        src={post.cover}
        srcSet={post.coverSprite}
        data-paired={post.coverSprite ? "" : undefined}
        alt=""
        {...BLOG_COVER_DIMENSIONS}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
      />
    </span>
  );
}

function BlogDate({ date, locale }: { date: string; locale: Locale }) {
  const monthDay = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
  const year = date.slice(0, 4);
  const yearFirst = locale === "zh-CN" || locale === "ja";
  return (
    <time dateTime={date}>
      {yearFirst && <span className="blog-year">{year}年</span>}
      {monthDay}
      {!yearFirst && (
        <span className="blog-year">
          {locale === "en" ? ", " : " "}
          {year}
        </span>
      )}
    </time>
  );
}

export function BlogMeta({
  post,
  locale,
  variant,
  children,
}: PostProps & { variant: "directory" | "related" | "article"; children?: ReactNode }) {
  const { category, date, updated, readingTime } = post;
  const copy = getCatalog(locale).blog;
  const article = variant === "article";
  const shortTime = readingTime.replace(/(阅读|で読了)$/, "");
  return (
    <div className={article ? "blog-meta blog-post-meta" : "blog-meta"}>
      {children}
      {variant === "directory" && post.pinned && (
        <span className="blog-pin">
          <Stroke d={D.pin} size={13} />
          {copy.pinnedLabel}
        </span>
      )}{" "}
      {category &&
        (article ? (
          <Link
            className="blog-category"
            href={localizedPath(locale, blogTopicLogicalPath(post.topic))}
          >
            {category}
          </Link>
        ) : (
          <span className="blog-category">{category}</span>
        ))}{" "}
      {variant !== "related" && date && <BlogDate date={date} locale={locale} />}{" "}
      {readingTime && (
        <span className="blog-duration">
          {shortTime}
          {shortTime !== readingTime && (
            <span className="blog-duration-end">{readingTime.slice(shortTime.length)}</span>
          )}
        </span>
      )}{" "}
      {article && updated && updated !== date && (
        <time dateTime={updated}>{copy.updatedLabel.replaceAll("{date}", updated)}</time>
      )}
    </div>
  );
}

export function BlogCard({
  post,
  locale,
  variant,
  eager,
}: PostProps & { variant: "directory" | "related"; eager?: boolean }) {
  const directory = variant === "directory";
  const Title = directory ? "h2" : "h3";
  return (
    <Link
      className={directory ? "blog-entry" : "blog-related-card"}
      href={localizedPath(locale, `/blog/${post.slug}/`)}
    >
      <BlogCover post={post} eager={eager} />
      <div className="blog-card-copy">
        <BlogMeta post={post} locale={locale} variant={variant} />
        <Title>
          <BlogPostTitle post={post} locale={locale} />
        </Title>
        {directory && post.summary && <p>{post.summary}</p>}
      </div>
      {directory && (
        <span className="blog-arrow" aria-hidden="true">
          <Stroke d={D.arrowRight} size={19} width={1.8} />
        </span>
      )}
    </Link>
  );
}
