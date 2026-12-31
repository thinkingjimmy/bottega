/**
 * [INPUT]: Uses node:fs, node:path, localized MDX files under content/blog/<slug>/<locale>.mdx, blog topic helpers, and optional cover assets under public/blog/.
 * [OUTPUT]: Exports BlogPostMeta, BlogPost, BlogHeading, BLOG_COVER_DIMENSIONS, blogOpenGraphImage, getBlogSlugs, parseBlogMarkdown, readBlogPost, and readBlogPosts.
 * [POS]: Build-time loader for localized articles, directory summaries, adaptive artwork and social covers.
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
  metaTitle: string;
  description: string;
  summary: string;
  metaDescription: string;
  date: string;
  updated?: string;
  category: string;
  topic: BlogTopic;
  pinned: boolean;
  author: string;
  readingTime: string;
  cover: string | null;
  coverSprite?: string;
  headings: BlogHeading[];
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

function resolveCover(
  slug: string,
  explicitCover?: string,
): Pick<BlogPostMeta, "cover" | "coverSprite"> {
  if (explicitCover) return { cover: explicitCover };
  const publicBlogDir = join(websiteRoot(), "public", "blog");
  for (const ext of COVER_EXTENSIONS) {
    if (existsSync(join(publicBlogDir, `${slug}${ext}`))) {
      // Social previews need a raster image even when the site has adaptive vector art.
      const cover = `/blog/${slug}${ext}`;
      return existsSync(join(publicBlogDir, `${slug}.themes.svg`))
        ? { cover, coverSprite: `/blog/${slug}.themes.svg` }
        : { cover };
    }
  }
  return { cover: null };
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
    // A trailing MDX comment can shorten a long heading in the contents only.
    const shortLabel = heading[1].match(/\{\/\*\s*toc:\s*(.+?)\s*\*\/\}\s*$/);
    const label = (shortLabel?.[1] ?? heading[1])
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

export function parseBlogMarkdown(slug: string, raw: string): BlogPost {
  const { fields, body } = parseFrontmatter(raw);
  const title = fields.title ?? slug;
  const description = fields.description ?? "";
  const category = fields.category ?? "";
  return {
    slug,
    title,
    metaTitle: fields.metaTitle || title,
    description,
    summary: fields.summary || description,
    metaDescription: fields.metaDescription || description,
    date: fields.date ?? "",
    ...(fields.updated ? { updated: fields.updated } : {}),
    category,
    topic: inferBlogTopic(fields.topic, category),
    pinned: parseBooleanFlag(fields.pinned),
    author: fields.author ?? "Bottega",
    readingTime: fields.readingTime ?? "",
    ...resolveCover(slug, fields.cover),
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
    .map(({ body: _body, ...meta }) => meta);

  return sortBlogPosts(posts);
}
