/**
 * [INPUT]: Uses node:test/assert, blog pagination logic, and the real localized blog posts and cover assets.
 * [OUTPUT]: Verifies pagination slicing across Page 1 (lead + grid) and Page 2+ (grid only), page-rail ellipsis tokens, query parsing, cover/heading loading, and absence of draft placeholders.
 * [POS]: Unit test suite for the Blog data and pagination layer.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const {
  BLOG_FIRST_PAGE_SIZE,
  BLOG_PAGE_SIZE,
  buildBlogPageTokens,
  countBlogPages,
  formatBlogPageIndicator,
  parseBlogPageParam,
  sliceBlogPage,
} = await import("./pagination.ts");
const { getBlogSlugs, readBlogPost, readBlogPosts } = await import("./posts.ts");

const WEBSITE_ROOT = fileURLToPath(new URL("../..", import.meta.url));

test("pagination keeps Page 1 as lead + grid and Page 2+ as pure grid without gaps or duplicates", () => {
  assert.equal(countBlogPages(0), 1);
  assert.equal(countBlogPages(4), 1);
  assert.equal(countBlogPages(BLOG_FIRST_PAGE_SIZE), 1);
  assert.equal(countBlogPages(BLOG_FIRST_PAGE_SIZE + 1), 2);
  assert.equal(countBlogPages(BLOG_FIRST_PAGE_SIZE + BLOG_PAGE_SIZE + 1), 3);

  const posts = Array.from({ length: 17 }, (_, i) => `post-${i + 1}`);
  const p1 = sliceBlogPage(posts, 1);
  assert.equal(p1.page, 1);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.lead, "post-1");
  assert.equal(p1.grid.length, BLOG_FIRST_PAGE_SIZE - 1);

  const p2 = sliceBlogPage(posts, 2);
  assert.equal(p2.page, 2);
  assert.equal(p2.lead, null);
  assert.equal(p2.grid.length, BLOG_PAGE_SIZE);

  const p3 = sliceBlogPage(posts, 3);
  assert.equal(p3.page, 3);
  assert.equal(p3.lead, null);
  assert.deepEqual(p3.grid, ["post-17"]);

  const reconstructed = [p1.lead, ...p1.grid, ...p2.grid, ...p3.grid];
  assert.deepEqual(reconstructed, posts);

  // Out-of-bounds pages clamp cleanly.
  assert.equal(sliceBlogPage(posts, 0).page, 1);
  assert.equal(sliceBlogPage(posts, 99).page, 3);
  assert.equal(sliceBlogPage(posts, Number.NaN).page, 1);
});

test("page rail builds compact windows with ellipses for large page counts", () => {
  assert.deepEqual(buildBlogPageTokens(1, 3), [1, 2, 3]);
  assert.deepEqual(buildBlogPageTokens(1, 8), [1, 2, 3, 4, "ellipsis", 8]);
  assert.deepEqual(buildBlogPageTokens(4, 8), [1, "ellipsis", 3, 4, 5, "ellipsis", 8]);
  assert.deepEqual(buildBlogPageTokens(8, 8), [1, "ellipsis", 5, 6, 7, 8]);
});

test("query param parsing and page indicator formatting handle invalid and valid values", () => {
  assert.equal(parseBlogPageParam("", 3), 1);
  assert.equal(parseBlogPageParam("?page=abc", 3), 1);
  assert.equal(parseBlogPageParam("?page=-2", 3), 1);
  assert.equal(parseBlogPageParam("?page=2", 3), 2);
  assert.equal(parseBlogPageParam("?page=99", 3), 3);
  assert.equal(formatBlogPageIndicator("第 {page} 页 / 共 {total} 页", 2, 5), "第 2 页 / 共 5 页");
});

const SUPPLIED_COVER_SLUGS = [
  "how-i-build-with-bottega",
  "why-all-in-one",
  "why-i-built-bottega",
  "why-multiple-ai-subscriptions",
  "why-we-charge",
];

const DRAFT_PLACEHOLDER_PATTERNS = [
  /Draft outline/i,
  /structured starter draft/i,
  /Draft note:/i,
  /文章框架（待补充）/,
  /待补充：/,
  /下書きフレームワーク/,
  /Plan de départ/,
  /Borrador inicial/,
];

test("supplied blog covers exist on disk and featured article extracts headings across locales", () => {
  for (const locale of ["en", "zh-CN", "ja", "fr", "es"]) {
    const posts = readBlogPosts(locale);
    const bySlug = new Map(posts.map((post) => [post.slug, post]));

    for (const slug of SUPPLIED_COVER_SLUGS) {
      const post = bySlug.get(slug);
      assert.ok(post, `${locale}/${slug}: expected published post`);
      assert.ok(post.cover, `${locale}/${slug}: expected resolved cover`);
      assert.ok(
        existsSync(join(WEBSITE_ROOT, "public", post.cover.replace(/^\//, ""))),
        `${locale}/${slug}: cover file does not exist at ${post.cover}`,
      );
    }

    const featured = posts[0];
    assert.ok(
      featured && featured.headings.length > 0,
      `${locale}: featured article extracts headings`,
    );
  }
});

test("published blog posts contain no draft placeholders across locales", () => {
  const slugs = getBlogSlugs();
  assert.ok(slugs.length > 0, "expected at least one published blog post");
  for (const locale of ["en", "zh-CN", "ja", "fr", "es"]) {
    for (const slug of slugs) {
      const post = readBlogPost(locale, slug);
      assert.ok(post, `${locale}/${slug}: expected post`);
      for (const pattern of DRAFT_PLACEHOLDER_PATTERNS) {
        assert.doesNotMatch(
          post.body,
          pattern,
          `${locale}/${slug}: published post must not contain draft placeholder ${pattern}`,
        );
      }
    }
  }
});
