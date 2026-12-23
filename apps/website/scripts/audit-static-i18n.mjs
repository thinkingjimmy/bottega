/**
 * [INPUT]: Uses the completed out/ static export, production origin, blog helpers, and localized routes including Design Notes
 * [OUTPUT]: Fails on missing pages, wrong lang/canonical/hreflang, weak metadata, invalid English prefixes, sitemap drift, or key leaks
 * [POS]: Post-build static i18n audit across all unprefixed English and prefixed localized pages
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  getBlogExtraPageNumbers,
} from "../lib/blog/pagination.ts";
import { getBlogSlugs, readBlogPosts } from "../lib/blog/posts.ts";
import { countPostsByTopic, getActiveBlogTopics } from "../lib/blog/topics.ts";
import { SITE_URL } from "../lib/seo/site.ts";

const root = join(fileURLToPath(new URL("..", import.meta.url)));
const locales = ["en", "zh-CN", "ja", "fr", "es"];
const blogSlugs = getBlogSlugs();
const canonicalPosts = readBlogPosts("en");
const activeBlogTopics = getActiveBlogTopics(canonicalPosts);
const blogTopicCounts = countPostsByTopic(canonicalPosts);
const logicalPaths = [
  "/",
  "/pricing/",
  "/design-notes/",
  "/blog/",
  ...getBlogExtraPageNumbers(blogSlugs.length).map(blogPageLogicalPath),
  ...activeBlogTopics.flatMap((topic) => [
    blogTopicLogicalPath(topic),
    ...getBlogExtraPageNumbers(blogTopicCounts[topic]).map((page) =>
      blogTopicLogicalPath(topic, page),
    ),
  ]),
  ...blogSlugs.map((slug) => `/blog/${slug}/`),
  "/changelog/",
  "/privacy-policy/",
  "/terms-of-service/",
  "/thanks/",
  "/compare/",
  "/compare/t3-code/",
  "/compare/codex-app/",
  "/compare/claude-desktop/",
  "/compare/cursor/",
  "/features/why-all-in-one/",
  "/features/remote-control/",
  "/features/review-ui/",
  "/features/apps/",
  "/features/customizable/",
  "/features/base/",
];
const origin = SITE_URL;

function localizedPath(locale, logicalPath) {
  return locale === "en" ? logicalPath : `/${locale}${logicalPath}`;
}

function htmlFile(locale, logicalPath) {
  const path = localizedPath(locale, logicalPath).replace(/^\//, "");
  return join(root, "out", path, "index.html");
}

function audit(file, locale, logicalPath) {
  const html = readFileSync(file, "utf8");
  const canonical = `${origin}${localizedPath(locale, logicalPath)}`;
  assert.match(html, new RegExp(`<html[^>]+lang=["']${locale}["']`), `${file}: html lang`);
  assert.match(html, /<title>[^<]+<\/title>/, `${file}: title`);
  assert.match(html, /<meta name="description" content="[^"]+"/, `${file}: description`);
  assert.ok(
    html.includes(`rel="canonical" href="${canonical}"`),
    `${file}: canonical ${canonical}`,
  );
  const alternateTags = html.match(/<link[^>]+rel=["']alternate["'][^>]*>/g) ?? [];
  for (const alternate of ["x-default", ...locales]) {
    const targetLocale = alternate === "x-default" ? "en" : alternate;
    const href = `${origin}${localizedPath(targetLocale, logicalPath)}`;
    const tag = alternateTags.find(
      (candidate) =>
        candidate.includes(`hreflang="${alternate}"`) ||
        candidate.includes(`hrefLang="${alternate}"`),
    );
    assert.ok(tag?.includes(`href="${href}"`), `${file}: hreflang ${alternate} -> ${href}`);
  }
  assert.doesNotMatch(
    html,
    /(?:catalog|translation)\.[a-z][\w.]+/i,
    `${file}: translation key leak`,
  );
  assert.doesNotMatch(html, /href="\/en(?:\/|\")/, `${file}: English must stay unprefixed`);
  const body = html.slice(html.indexOf("<body"));
  const hrefs = [...body.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1]);
  const internal = hrefs.filter(
    (href) =>
      href === "/" ||
      href.startsWith("/pricing/") ||
      href.startsWith("/design-notes/") ||
      href.startsWith("/blog/") ||
      href.startsWith("/changelog/") ||
      href.startsWith("/privacy-policy/") ||
      href.startsWith("/terms-of-service/") ||
      href.startsWith("/thanks/") ||
      href.startsWith("/compare/") ||
      href.startsWith("/features/"),
  );
  assert.ok(internal.length > 0, `${file}: missing the unprefixed English link`);
  if (locale !== "en") {
    assert.deepEqual(
      [...new Set(internal)],
      [logicalPath],
      `${file}: only the English language option may be unprefixed`,
    );
  }
}

for (const logicalPath of logicalPaths) {
  for (const locale of locales) audit(htmlFile(locale, logicalPath), locale, logicalPath);
}

const sitemap = readFileSync(join(root, "out", "sitemap.xml"), "utf8");
const sitemapLocations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const expectedLocations = logicalPaths.flatMap((logicalPath) =>
  locales.map((locale) => `${origin}${localizedPath(locale, logicalPath)}`),
);
assert.equal(sitemapLocations.length, expectedLocations.length, "sitemap: canonical URL count");
assert.deepEqual(
  new Set(sitemapLocations),
  new Set(expectedLocations),
  "sitemap: canonical URL set",
);
assert.ok(
  sitemapLocations.every((url) => !new URL(url).pathname.startsWith("/en/")),
  "sitemap: English must stay unprefixed",
);

console.log(`audit-static-i18n: ${expectedLocations.length} pages passed`);
