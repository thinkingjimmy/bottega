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
  blogPageLogicalPath,
  blogTopicLogicalPath,
  buildBlogDynamicParams,
  buildBlogPageTokens,
  countBlogPages,
  formatBlogPageIndicator,
  getBlogExtraPageNumbers,
  parseBlogPageSegment,
  parseBlogRouteSegments,
  resolveBlogHubMetadata,
  resolveBlogTopicMetadata,
  sliceBlogPage,
} = await import("./pagination.ts");
const { getBlogSlugs, parseBlogMarkdown, readBlogPost, readBlogPosts, resolveSeriesNeighbors } =
  await import("./posts.ts");
const { BLOG_TOPICS, filterPostsByTopic, sortBlogPosts } = await import("./topics.ts");
const { resolveRelatedPosts } = await import("./related.ts");
const { en: enCatalog } = await import("../i18n/catalogs/en.ts");
const { zhCN: zhCatalog } = await import("../i18n/catalogs/zh-cn.ts");
const { ja: jaCatalog } = await import("../i18n/catalogs/ja.ts");
const { fr: frCatalog } = await import("../i18n/catalogs/fr.ts");
const { es: esCatalog } = await import("../i18n/catalogs/es.ts");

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

test("static pagination routes, segment parsing, and page indicator handle valid and invalid values", () => {
  assert.deepEqual(getBlogExtraPageNumbers(BLOG_FIRST_PAGE_SIZE), []);
  assert.deepEqual(getBlogExtraPageNumbers(BLOG_FIRST_PAGE_SIZE + 1), [2]);
  assert.deepEqual(getBlogExtraPageNumbers(BLOG_FIRST_PAGE_SIZE + BLOG_PAGE_SIZE + 1), [2, 3]);

  assert.equal(blogPageLogicalPath(1), "/blog/");
  assert.equal(blogPageLogicalPath(0), "/blog/");
  assert.equal(blogPageLogicalPath(2), "/blog/page/2/");
  assert.equal(blogTopicLogicalPath("craft"), "/blog/topic/craft/");
  assert.equal(blogTopicLogicalPath("craft", 2), "/blog/topic/craft/page/2/");

  assert.equal(parseBlogPageSegment("", 3), null);
  assert.equal(parseBlogPageSegment("1", 3), null);
  assert.equal(parseBlogPageSegment("02", 3), null);
  assert.equal(parseBlogPageSegment("abc", 3), null);
  assert.equal(parseBlogPageSegment("-2", 3), null);
  assert.equal(parseBlogPageSegment("2", 3), 2);
  assert.equal(parseBlogPageSegment("3", 3), 3);
  assert.equal(parseBlogPageSegment("4", 3), null);
  assert.equal(formatBlogPageIndicator("第 {page} 页 / 共 {total} 页", 2, 5), "第 2 页 / 共 5 页");

  const eightSlugs = Array.from({ length: 8 }, (_, index) => `post-${index + 1}`);
  assert.deepEqual(buildBlogDynamicParams(eightSlugs), [
    ...eightSlugs.map((slug) => ({ slug: [slug] })),
    { slug: ["page", "2"] },
  ]);
  assert.deepEqual(parseBlogRouteSegments(["post-1"], eightSlugs), {
    kind: "post",
    slug: "post-1",
  });
  assert.deepEqual(parseBlogRouteSegments(["page", "2"], eightSlugs), { kind: "page", page: 2 });
  assert.equal(parseBlogRouteSegments(["page", "1"], eightSlugs), null);
  assert.equal(parseBlogRouteSegments(["page", "3"], eightSlugs), null);
  assert.equal(parseBlogRouteSegments(["unknown"], eightSlugs), null);
  assert.equal(parseBlogRouteSegments(["topic", "craft"], eightSlugs), null);

  const topicCounts = { craft: 8, workflow: 2, philosophy: 0 };
  assert.deepEqual(buildBlogDynamicParams(["post-1"], topicCounts), [
    { slug: ["post-1"] },
    { slug: ["topic", "craft"] },
    { slug: ["topic", "craft", "page", "2"] },
    { slug: ["topic", "workflow"] },
  ]);
  assert.deepEqual(parseBlogRouteSegments(["topic", "craft"], ["post-1"], topicCounts), {
    kind: "topic",
    topic: "craft",
    page: 1,
  });
  assert.deepEqual(
    parseBlogRouteSegments(["topic", "craft", "page", "2"], ["post-1"], topicCounts),
    { kind: "topic", topic: "craft", page: 2 },
  );
  assert.equal(
    parseBlogRouteSegments(["topic", "craft", "page", "1"], ["post-1"], topicCounts),
    null,
  );
  assert.equal(parseBlogRouteSegments(["topic", "philosophy"], ["post-1"], topicCounts), null);
  assert.equal(parseBlogRouteSegments(["topic", "unknown"], ["post-1"], topicCounts), null);

  for (const [locale, catalog] of [
    ["en", enCatalog],
    ["zh-CN", zhCatalog],
    ["ja", jaCatalog],
    ["fr", frCatalog],
    ["es", esCatalog],
  ]) {
    const page1 = resolveBlogHubMetadata(catalog.blog, 1, 3);
    const page2 = resolveBlogHubMetadata(catalog.blog, 2, 3);
    const page3 = resolveBlogHubMetadata(catalog.blog, 3, 3);
    assert.equal(
      new Set([page1.title, page2.title, page3.title]).size,
      3,
      `${locale}: paginated hub titles must be unique across pages`,
    );
    assert.equal(
      new Set([page1.description, page2.description, page3.description]).size,
      3,
      `${locale}: paginated hub descriptions must be unique across pages`,
    );
    for (const meta of [page1, page2, page3]) {
      assert.doesNotMatch(meta.title, /\{(?:page|total)\}/, `${locale}: unresolved title token`);
      assert.doesNotMatch(
        meta.description,
        /\{(?:page|total)\}/,
        `${locale}: unresolved description token`,
      );
    }
    if (locale === "en") {
      assert.ok(page2.title.length <= 65, `en page 2 title <= 65: ${page2.title}`);
      assert.ok(
        page2.description.length <= 165,
        `en page 2 description <= 165: ${page2.description}`,
      );
    }
    for (const topic of BLOG_TOPICS) {
      const topicP1 = resolveBlogTopicMetadata(catalog.blog.topics[topic], 1, 2);
      const topicP2 = resolveBlogTopicMetadata(catalog.blog.topics[topic], 2, 2);
      assert.notEqual(
        topicP1.title,
        topicP2.title,
        `${locale}/${topic}: page 1 and 2 titles must differ`,
      );
      assert.notEqual(
        topicP1.description,
        topicP2.description,
        `${locale}/${topic}: page 1 and 2 descriptions must differ`,
      );
      if (locale === "en") {
        assert.ok(topicP1.title.length <= 65, `en ${topic} p1 title <= 65: ${topicP1.title}`);
        assert.ok(
          topicP1.description.length <= 165,
          `en ${topic} p1 desc <= 165: ${topicP1.description}`,
        );
        assert.ok(topicP2.title.length <= 65, `en ${topic} p2 title <= 65: ${topicP2.title}`);
        assert.ok(
          topicP2.description.length <= 165,
          `en ${topic} p2 desc <= 165: ${topicP2.description}`,
        );
      }
    }
  }
});

const SUPPLIED_COVER_SLUGS = [
  "how-i-build-with-bottega",
  "why-all-in-one",
  "why-i-built-bottega",
  "why-multiple-ai-subscriptions",
  "why-switching-agents-matters",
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

test("blog frontmatter parses metaDescription and updated dates and resolves related links", () => {
  const withOverrides = parseBlogMarkdown(
    "fixture-override",
    `---
title: Fixture With Overrides
description: Full in-page deck copy for readers.
metaDescription: Concise SERP summary.
date: 2026-01-10
updated: 2026-02-14
category: Notes
author: Jimmy
readingTime: 3 min read
---

## Section one
Body copy.`,
  );
  assert.equal(withOverrides.description, "Full in-page deck copy for readers.");
  assert.equal(withOverrides.metaDescription, "Concise SERP summary.");
  assert.equal(withOverrides.date, "2026-01-10");
  assert.equal(withOverrides.updated, "2026-02-14");

  const withFallback = parseBlogMarkdown(
    "fixture-fallback",
    `---
title: Fixture Fallback
description: Shared summary when metaDescription is omitted.
date: 2026-01-10
category: Notes
author: Jimmy
---

Body copy.`,
  );
  assert.equal(withFallback.metaDescription, withFallback.description);
  assert.equal(withFallback.updated, undefined);

  const posts = readBlogPosts("en");
  for (const post of posts) {
    const related = resolveRelatedPosts(post.slug, posts);
    assert.equal(related.length, 3, `${post.slug}: expected 3 related posts`);
    assert.ok(
      related.every((item) => item.slug !== post.slug),
      `${post.slug}: related posts must not self-link`,
    );
  }
});

test("blog pinning promotes leads while keeping craft series navigation strictly ordered", () => {
  const craftFirst = parseBlogMarkdown(
    "craft-first",
    `---
title: Craft First
description: First in craft series.
date: 2026-12-10
category: Design & Guides
topic: craft
seriesOrder: 1
author: Jimmy
---

## Why
Body.`,
  );
  const craftSecond = parseBlogMarkdown(
    "craft-second",
    `---
title: Craft Second
description: Second in craft series.
date: 2026-12-18
category: Design & Guides
topic: craft
seriesOrder: 2
author: Jimmy
---

## Step one
Body.`,
  );
  const craftThirdPinned = parseBlogMarkdown(
    "craft-third",
    `---
title: Craft Third
description: Third in craft series, pinned for the lead slot.
date: 2026-12-22
category: Design & Guides
topic: craft
seriesOrder: 3
pinned: true
author: Jimmy
---

## Details
Body.`,
  );
  const workflowNewest = parseBlogMarkdown(
    "workflow-newest",
    `---
title: Workflow Newest
description: Newest workflow post.
date: 2026-12-23
category: Workflow
author: Jimmy
---

Body.`,
  );

  assert.equal(craftFirst.topic, "craft");
  assert.equal(craftFirst.pinned, false);
  assert.equal(craftFirst.seriesOrder, 1);
  assert.equal(craftThirdPinned.pinned, true);
  assert.equal(craftThirdPinned.seriesOrder, 3);
  assert.equal(workflowNewest.topic, "workflow");

  const fixture = [craftSecond, workflowNewest, craftFirst, craftThirdPinned];

  // Pinned post rises to index 0 (the 7:5 lead) ahead of newer posts on both main and topic hubs.
  assert.deepEqual(
    sortBlogPosts(fixture).map((post) => post.slug),
    ["craft-third", "workflow-newest", "craft-second", "craft-first"],
  );
  assert.deepEqual(
    filterPostsByTopic(fixture, "craft").map((post) => post.slug),
    ["craft-third", "craft-first", "craft-second"],
  );

  // Without pinning, newest date wins on the main hub while craft follows seriesOrder.
  const unpinnedFixture = fixture.map((post) => ({ ...post, pinned: false }));
  assert.deepEqual(
    sortBlogPosts(unpinnedFixture).map((post) => post.slug),
    ["workflow-newest", "craft-third", "craft-second", "craft-first"],
  );
  assert.deepEqual(
    filterPostsByTopic(unpinnedFixture, "craft").map((post) => post.slug),
    ["craft-first", "craft-second", "craft-third"],
  );

  // Pinning part 3 must NOT reorder prev/next series navigation.
  const thirdNeighbors = resolveSeriesNeighbors("craft-third", fixture);
  assert.ok(thirdNeighbors);
  assert.equal(thirdNeighbors.previous?.slug, "craft-second");
  assert.equal(thirdNeighbors.next, null);
  assert.equal(thirdNeighbors.index, 2);
  assert.equal(thirdNeighbors.total, 3);

  const firstNeighbors = resolveSeriesNeighbors("craft-first", fixture);
  assert.ok(firstNeighbors);
  assert.equal(firstNeighbors.previous, null);
  assert.equal(firstNeighbors.next?.slug, "craft-second");
  assert.equal(firstNeighbors.index, 0);
  assert.equal(firstNeighbors.total, 3);
});
