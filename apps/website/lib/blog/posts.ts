/**
 * [INPUT]: Uses node:fs, node:path, localized MDX files under content/blog/<slug>/<locale>.mdx, blog topic helpers, and optional cover assets under public/blog/.
 * [OUTPUT]: Exports BlogPostMeta, BlogPost, BlogHeading, BlogSeriesNeighbors, BLOG_COVER_DIMENSIONS, blogOpenGraphImage, getBlogSlugs, parseBlogMarkdown, readBlogPost, readBlogPosts, and resolveSeriesNeighbors.
 * [POS]: Build-time MDX blog content loader and heading/cover/frontmatter/topic/pinning extractor.
 * [PROTOCOL]: Update this header when making changes.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locale } from "../i18n/locale";
import { websiteRoot } from "../website-root.ts";
import { inferBlogTopic, sortBlogPosts, type BlogTopic } from "./topics.ts";

export type BlogHeading = {
  id: string;
  label: string;
};

export type BlogPostMeta = {
  slug: string;
  title: string;
  description: string;
  metaDescription: string;
  date: string;
  updated?: string;
  category: string;
  topic: BlogTopic;
  pinned: boolean;
  seriesOrder?: number;
  author: string;
  readingTime: string;
  cover: string | null;
  headings: BlogHeading[];
};

export type BlogSeriesNeighbors<T> = {
  previous: T | null;
  next: T | null;
  index: number;
  total: number;
};

export type BlogPost = BlogPostMeta & {
  body: string;
};

const COVER_EXTENSIONS = [".webp", ".jpg", ".jpeg", ".png"] as const;

export const BLOG_COVER_DIMENSIONS = { width: 1280, height: 720 } as const;

export function blogOpenGraphImage(post: Pick<BlogPostMeta, "cover" | "title">) {
  return post.cover
    ? {
        url: post.cover,
        width: BLOG_COVER_DIMENSIONS.width,
        height: BLOG_COVER_DIMENSIONS.height,
        alt: post.title,
      }
    : undefined;
}

function blogRoot() {
  return join(websiteRoot(), "content", "blog");
}

function resolveCover(slug: string, explicitCover?: string): string | null {
  if (explicitCover) return explicitCover;
  const publicBlogDir = join(websiteRoot(), "public", "blog");
  for (const ext of COVER_EXTENSIONS) {
    if (existsSync(join(publicBlogDir, `${slug}${ext}`))) {
      return `/blog/${slug}${ext}`;
    }
  }
  return null;
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseFrontmatter(raw: string): { fields: Record<string, string>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { fields: {}, body: raw.trim() };

  const fields: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    const value = stripQuotes(line.slice(colon + 1));
    if (key) fields[key] = value;
  }
  return { fields, body: match[2].trim() };
}

function extractHeadings(body: string): BlogHeading[] {
  const headings: BlogHeading[] = [];
  let fence: string | null = null;

  for (const line of body.split(/\r?\n/)) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !line.slice(marker[0].length).trim()
      ) {
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = marker[1];
      continue;
    }
    const heading = line.match(/^##\s+(.+)$/);
    if (!heading) continue;
    const label = heading[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[`*_~]/g, "")
      .trim();
    if (!label) continue;
    headings.push({ id: `section-${headings.length + 1}`, label });
  }
  return headings;
}

export function getBlogSlugs(): string[] {
  const root = blogRoot();
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "en.mdx")))
    .map((entry) => entry.name)
    .sort();
}

function parseBooleanFlag(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

function parsePositiveInteger(value: string | undefined): number | undefined {
  const trimmed = value?.trim();
  if (!trimmed || !/^[1-9]\d*$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

export function parseBlogMarkdown(slug: string, raw: string): BlogPost {
  const { fields, body } = parseFrontmatter(raw);
  const description = fields.description ?? "";
  const category = fields.category ?? "";
  const seriesOrder = parsePositiveInteger(fields.seriesOrder);
  return {
    slug,
    title: fields.title ?? slug,
    description,
    metaDescription: fields.metaDescription || description,
    date: fields.date ?? "",
    ...(fields.updated ? { updated: fields.updated } : {}),
    category,
    topic: inferBlogTopic(fields.topic, category),
    pinned: parseBooleanFlag(fields.pinned),
    ...(seriesOrder !== undefined ? { seriesOrder } : {}),
    author: fields.author ?? "Bottega",
    readingTime: fields.readingTime ?? "",
    cover: resolveCover(slug, fields.cover),
    body,
    headings: extractHeadings(body),
  };
}

export function readBlogPost(locale: Locale, slug: string): BlogPost | null {
  const dir = join(blogRoot(), slug);
  const localizedFile = join(dir, `${locale}.mdx`);
  const fallbackFile = join(dir, "en.mdx");
  const file = existsSync(localizedFile)
    ? localizedFile
    : existsSync(fallbackFile)
      ? fallbackFile
      : null;
  if (!file) return null;

  return parseBlogMarkdown(slug, readFileSync(file, "utf8"));
}

export function readBlogPosts(locale: Locale): BlogPostMeta[] {
  const posts = getBlogSlugs()
    .map((slug) => readBlogPost(locale, slug))
    .filter((post): post is BlogPost => post !== null)
    .map(
      ({
        slug,
        title,
        description,
        metaDescription,
        date,
        updated,
        category,
        topic,
        pinned,
        seriesOrder,
        author,
        readingTime,
        cover,
        headings,
      }) => ({
        slug,
        title,
        description,
        metaDescription,
        date,
        ...(updated ? { updated } : {}),
        category,
        topic,
        pinned,
        ...(seriesOrder !== undefined ? { seriesOrder } : {}),
        author,
        readingTime,
        cover,
        headings,
      }),
    );

  return sortBlogPosts(posts);
}

export function resolveSeriesNeighbors<
  T extends Pick<BlogPostMeta, "slug" | "topic" | "date" | "pinned" | "seriesOrder">,
>(currentSlug: string, posts: readonly T[]): BlogSeriesNeighbors<T> | null {
  const ordered = sortBlogPosts(
    posts.filter((post) => post.topic === "craft"),
    "craft",
    { ignorePinned: true },
  );
  const index = ordered.findIndex((post) => post.slug === currentSlug);
  if (index < 0 || ordered.length <= 1) return null;
  return {
    previous: index > 0 ? ordered[index - 1] : null,
    next: index < ordered.length - 1 ? ordered[index + 1] : null,
    index,
    total: ordered.length,
  };
}
