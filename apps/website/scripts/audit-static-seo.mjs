/**
 * [INPUT]: Uses the completed static export, shared Google Tag constants, canonical site identity, locale paths, blog post/pagination/related resolvers, and the public release snapshot
 * [OUTPUT]: Fails on crawler, metadata/title/description budget, sitemap lastmod parity, crawlable pagination links, analytics scoping (public pages carry the tag; /auth/desktop/ and /purchase/done/ load none, send no referrer, and the latter is not indexed in any locale and exports only its neutral sentence), social image, BreadcrumbList, author E-E-A-T card/avatar, related links/covers, component license, release/download parity, or internal link regressions
 * [POS]: Post-build SEO gate over the actual HTML and assets delivered to crawlers
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GOOGLE_TAG_BOOT, GOOGLE_TAG_SRC } from "../components/boot.ts";
import {
  blogPageLogicalPath,
  blogTopicLogicalPath,
  countBlogPages,
} from "../lib/blog/pagination.ts";
import { BLOG_COVER_DIMENSIONS, readBlogPost, readBlogPosts } from "../lib/blog/posts.ts";
import { resolveRelatedPosts } from "../lib/blog/related.ts";
import { filterPostsByTopic, isBlogTopic } from "../lib/blog/topics.ts";
import { parseImageSize } from "../lib/changelog.ts";
import { en } from "../lib/i18n/catalogs/en.ts";
import { es } from "../lib/i18n/catalogs/es.ts";
import { fr } from "../lib/i18n/catalogs/fr.ts";
import { ja } from "../lib/i18n/catalogs/ja.ts";
import { zhCN } from "../lib/i18n/catalogs/zh-cn.ts";
import { LOCALES, localizedPath, stripLocale } from "../lib/i18n/locale.ts";
import { htmlToMarkdown } from "../lib/seo/html-to-markdown.ts";
import { SITE_URL, SOCIAL_IMAGE, absoluteUrl } from "../lib/seo/site.ts";
import {
  PLATFORMS,
  RELEASE,
  RELEASE_URL,
  RELEASES_URL,
  REPO,
  downloadUrl,
} from "../lib/release.ts";

const root = fileURLToPath(new URL("../out/", import.meta.url));
const output = process.argv[2] ? resolve(process.argv[2]) : root;
const read = (path) => readFileSync(join(output, path), "utf8");
const decode = (value) =>
  value.replace(
    /&(?:amp|quot|apos|lt|gt|#39|#x27);/g,
    (entity) =>
      ({
        "&amp;": "&",
        "&quot;": '"',
        "&apos;": "'",
        "&#39;": "'",
        "&#x27;": "'",
        "&lt;": "<",
        "&gt;": ">",
      })[entity],
  );

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)].map(([, key, , value]) => [
      key.toLowerCase(),
      decode(value),
    ]),
  );
}

function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map(([tag]) => attributes(tag));
}

function fileFor(url) {
  const { pathname, origin } = new URL(url, SITE_URL);
  assert.equal(origin, SITE_URL, `unexpected site origin: ${url}`);
  return join(output, decodeURIComponent(pathname), extname(pathname) ? "" : "index.html");
}

const sitemap = read("sitemap.xml");
const entries = [...sitemap.matchAll(/<url>(.*?)<\/url>/gs)].map(([, entry]) => entry);
const locations = entries.map((entry) => decode(entry.match(/<loc>(.*?)<\/loc>/s)[1]));
assert.ok(locations.length > 0, "sitemap: no pages");
assert.equal(new Set(locations).size, locations.length, "sitemap: duplicate pages");
const sitemapLastmod = new Map();
for (const [index, entry] of entries.entries()) {
  const lastmod = entry.match(/<lastmod>(.*?)<\/lastmod>/s)?.[1]?.trim();
  assert.ok(lastmod, `${locations[index]}: missing sitemap <lastmod>`);
  assert.match(lastmod, /^\d{4}-\d{2}-\d{2}$/, `${locations[index]}: invalid <lastmod> ${lastmod}`);
  sitemapLastmod.set(locations[index], lastmod);
}
const knownPages = new Set(locations);
const seenTitles = new Map();
const seenDescriptions = new Map();
const operatingSystems = { mac: "macOS", windows: "Windows", linux: "Linux" };
const availablePlatforms = PLATFORMS.filter((platform) => RELEASE.assets[platform] !== null);
const availableDownloads = new Set(availablePlatforms.map(downloadUrl));
assert.ok(availableDownloads.size > 0, "release: no downloadable installers");

for (const [index, url] of locations.entries()) {
  const html = readFileSync(fileFor(url), "utf8");
  const head = html.match(/<head>(.*?)<\/head>/s)?.[1];
  assert.ok(head, `${url}: missing static head`);
  const locale = tags(html, "html")[0]?.lang;
  assert.ok(LOCALES.includes(locale), `${url}: unsupported language`);
  const logicalPath = stripLocale(new URL(url).pathname);
  const titles = [...head.matchAll(/<title>(.*?)<\/title>/gs)];
  assert.equal(titles.length, 1, `${url}: expected one title`);
  const title = decode(titles[0][1]);
  const metaTags = tags(head, "meta");
  const meta = (key) => {
    const matches = metaTags.filter((tag) => (tag.name ?? tag.property) === key);
    assert.equal(matches.length, 1, `${url}: expected one ${key}`);
    assert.ok(matches[0].content?.trim(), `${url}: empty ${key}`);
    return matches[0].content;
  };
  const description = meta("description");
  assert.ok(title.includes("Bottega"), `${url}: missing brand in title`);
  assert.equal(
    (title.match(/bottega/gi) ?? []).length,
    1,
    `${url}: duplicate brand in title (${title})`,
  );
  if (locale === "en") {
    assert.ok(
      title.length <= 65,
      `${url}: English title exceeds 65 chars (${title.length}): ${title}`,
    );
    assert.ok(
      description.length <= 165,
      `${url}: English meta description exceeds 165 chars (${description.length}): ${description}`,
    );
  }
  for (const [value, seen, field] of [
    [title, seenTitles, "title"],
    [description, seenDescriptions, "description"],
  ]) {
    const key = `${locale}:${value}`;
    assert.ok(!seen.has(key), `${url}: duplicate ${field} from ${seen.get(key)}`);
    seen.set(key, url);
  }
  const canonicals = tags(head, "link").filter((tag) => tag.rel === "canonical");
  assert.equal(canonicals.length, 1, `${url}: expected one canonical`);
  assert.equal(canonicals[0].href, url, `${url}: canonical disagrees with sitemap`);
  assert.equal(meta("og:url"), url, `${url}: Open Graph URL`);
  assert.equal(meta("og:title"), title, `${url}: Open Graph title`);
  assert.equal(meta("twitter:title"), title, `${url}: Twitter title`);
  assert.equal(meta("og:description"), description, `${url}: Open Graph description`);
  assert.equal(meta("twitter:description"), description, `${url}: Twitter description`);
  assert.equal(meta("twitter:card"), "summary_large_image", `${url}: Twitter card`);
  assert.match(meta("robots"), /\bindex\b.*\bfollow\b/, `${url}: index/follow`);
  assert.doesNotMatch(meta("robots"), /noindex|nofollow|none/, `${url}: indexing blocked`);
  assert.doesNotMatch(
    meta("googlebot"),
    /noindex|nofollow|noimageindex|none/,
    `${url}: Google indexing blocked`,
  );
  assert.match(meta("googlebot"), /max-image-preview:large/, `${url}: large image previews`);
  const headScripts = tags(head, "script");
  assert.ok(
    headScripts.some((tag) => tag.src === GOOGLE_TAG_SRC),
    `${url}: missing Google Tag script`,
  );
  assert.ok(head.includes(GOOGLE_TAG_BOOT), `${url}: missing Google Tag bootstrap`);

  const image = meta("og:image");
  assert.ok(
    image.startsWith(`${SITE_URL}/`),
    `${url}: social image must use an absolute production URL`,
  );
  assert.equal(meta("twitter:image"), image, `${url}: social image parity`);
  assert.ok(Number(meta("og:image:width")) > 0, `${url}: image width`);
  assert.ok(Number(meta("og:image:height")) > 0, `${url}: image height`);
  assert.equal(meta("twitter:image:alt"), meta("og:image:alt"), `${url}: image alt parity`);
  assert.ok(statSync(fileFor(image)).size > 0, `${url}: empty social image`);

  const alternates = tags(head, "link").filter((tag) => tag.rel === "alternate" && tag.hreflang);
  const sitemapAlternates = tags(entries[index], "xhtml:link");
  for (const candidates of [alternates, sitemapAlternates]) {
    assert.equal(candidates.length, LOCALES.length + 1, `${url}: alternate count`);
    for (const target of ["x-default", ...LOCALES]) {
      const alternate = candidates.filter((tag) => tag.hreflang === target);
      assert.equal(alternate.length, 1, `${url}: alternate ${target}`);
      const expected = absoluteUrl(
        localizedPath(target === "x-default" ? "en" : target, logicalPath),
      );
      assert.equal(alternate[0].href, expected, `${url}: alternate ${target} URL`);
      assert.ok(knownPages.has(expected), `${url}: alternate absent from sitemap`);
    }
  }

  assert.ok(
    tags(head, "link").some(
      (tag) => tag.rel === "alternate" && tag.type === "text/plain" && tag.href === "/llms.txt",
    ),
    `${url}: missing head link to /llms.txt`,
  );

  const scripts = [...html.matchAll(/<script\b([^>]*)>(.*?)<\/script>/gs)].filter(
    ([, attributesText]) => attributes(attributesText).type === "application/ld+json",
  );
  assert.equal(scripts.length, 1, `${url}: expected one JSON-LD graph`);
  const data = JSON.parse(scripts[0][2]);
  assert.equal(data["@context"], "https://schema.org", `${url}: JSON-LD context`);
  const entity = (type) => {
    const matches = data["@graph"].filter((item) => item["@type"] === type);
    assert.equal(matches.length, 1, `${url}: expected one ${type}`);
    return matches[0];
  };
  const organization = entity("Organization");
  assert.equal(organization.url, absoluteUrl("/"), `${url}: organization URL`);
  assert.equal(organization.email, "support@getbottega.app", `${url}: organization email`);
  assert.equal(
    organization.contactPoint?.email,
    "support@getbottega.app",
    `${url}: organization contactPoint email`,
  );
  assert.ok(
    Array.isArray(organization.knowsAbout) && organization.knowsAbout.length > 0,
    `${url}: organization knowsAbout`,
  );
  const website = entity("WebSite");
  assert.equal(website.publisher["@id"], organization["@id"], `${url}: website publisher`);
  const webpage = entity("WebPage");
  assert.equal(webpage.url, url, `${url}: structured page URL`);
  assert.equal(webpage.name, title, `${url}: structured title`);
  assert.equal(webpage.description, description, `${url}: structured description`);
  assert.equal(webpage.inLanguage, locale, `${url}: structured language`);
  assert.equal(webpage.isPartOf["@id"], website["@id"], `${url}: website identity`);
  if (logicalPath === "/") {
    const software = entity("SoftwareApplication");
    assert.equal(software.url, url, `${url}: application URL`);
    assert.equal(software.description, description, `${url}: application description`);
    assert.equal(software["@id"], webpage.mainEntity["@id"], `${url}: main application`);
    assert.equal(software.publisher["@id"], organization["@id"], `${url}: software publisher`);
    assert.equal(
      software.screenshot,
      absoluteUrl("/features/apps-library.jpg"),
      `${url}: software screenshot`,
    );
    assert.ok(statSync(fileFor(software.screenshot)).isFile(), `${url}: missing screenshot asset`);
    assert.ok(
      typeof software.keywords === "string" && software.keywords.includes("Claude Code"),
      `${url}: software keywords`,
    );
    assert.deepEqual(
      software.operatingSystem,
      availablePlatforms.map((platform) => operatingSystems[platform]),
      `${url}: downloadable platforms`,
    );
    assert.equal(software.softwareVersion, RELEASE.version, `${url}: software version`);
    assert.equal(software.license, `${REPO}#component-licenses`, `${url}: component licenses`);
    assert.equal(software.downloadUrl, RELEASE_URL, `${url}: release page`);
    assert.equal(software.offers.price, 0, `${url}: application price`);
    assert.equal(software.offers.url, RELEASE_URL, `${url}: offer release page`);
  } else {
    const breadcrumb = entity("BreadcrumbList");
    assert.equal(webpage.breadcrumb["@id"], breadcrumb["@id"], `${url}: breadcrumb identity`);
    const blogMatch = /^\/blog\/(?!page\/|topic\/)([^/]+)\/$/.exec(logicalPath);
    const blogPageMatch = /^\/blog\/page\/(\d+)\/$/.exec(logicalPath);
    const blogTopicMatch = /^\/blog\/topic\/([^/]+)(?:\/page\/(\d+))?\/$/.exec(logicalPath);
    const compareMatch = /^\/compare\/([^/]+)\/$/.exec(logicalPath);
    const expectedBreadcrumb =
      blogMatch || blogPageMatch || blogTopicMatch
        ? [
            [1, absoluteUrl(localizedPath(locale, "/"))],
            [2, absoluteUrl(localizedPath(locale, "/blog/"))],
            [3, url],
          ]
        : compareMatch
          ? [
              [1, absoluteUrl(localizedPath(locale, "/"))],
              [2, absoluteUrl(localizedPath(locale, "/compare/"))],
              [3, url],
            ]
          : [
              [1, absoluteUrl(localizedPath(locale, "/"))],
              [2, url],
            ];
    assert.deepEqual(
      breadcrumb.itemListElement.map((item) => [item.position, item.item]),
      expectedBreadcrumb,
      `${url}: breadcrumbs must lead to real localized pages`,
    );
    for (const item of breadcrumb.itemListElement) {
      assert.ok(
        statSync(fileFor(item.item)).isFile(),
        `${url}: breadcrumb target missing ${item.item}`,
      );
    }
    if (logicalPath === "/blog/" || blogPageMatch || blogTopicMatch) {
      const topic = blogTopicMatch && isBlogTopic(blogTopicMatch[1]) ? blogTopicMatch[1] : null;
      if (blogTopicMatch) {
        assert.ok(topic, `${url}: unknown blog topic in sitemap`);
      }
      const allLocalePosts = readBlogPosts(locale);
      const localePosts = topic ? filterPostsByTopic(allLocalePosts, topic) : allLocalePosts;
      const latestLocaleBlogDate = localePosts
        .map((post) => post.updated ?? post.date)
        .sort()
        .at(-1);
      assert.equal(
        sitemapLastmod.get(url),
        latestLocaleBlogDate,
        `${url}: sitemap <lastmod> must match latest localized blog date`,
      );
      const totalPages = countBlogPages(localePosts.length);
      if (totalPages > 1) {
        const currentPage = blogPageMatch
          ? Number(blogPageMatch[1])
          : blogTopicMatch?.[2]
            ? Number(blogTopicMatch[2])
            : 1;
        const pagePathFor = (targetPage) =>
          topic ? blogTopicLogicalPath(topic, targetPage) : blogPageLogicalPath(targetPage);
        const navMatch = html.match(
          /<nav\b[^>]*class="[^"]*\bblog-pagination\b[^"]*"[^>]*>([\s\S]*?)<\/nav>/,
        );
        assert.ok(navMatch, `${url}: missing blog-pagination nav`);
        const navAnchors = tags(navMatch[1], "a");
        assert.ok(
          navAnchors.every((tag) => !tag.href?.includes("?page=")),
          `${url}: blog pagination must not use ?page= query links`,
        );
        const prevAnchor = navAnchors.find((tag) => tag.rel === "prev");
        const nextAnchor = navAnchors.find((tag) => tag.rel === "next");
        if (currentPage > 1) {
          assert.equal(
            prevAnchor?.href,
            localizedPath(locale, pagePathFor(currentPage - 1)),
            `${url}: blog pagination rel="prev" must target previous localized page`,
          );
        } else {
          assert.equal(prevAnchor, undefined, `${url}: page 1 must not emit rel="prev"`);
        }
        if (currentPage < totalPages) {
          assert.equal(
            nextAnchor?.href,
            localizedPath(locale, pagePathFor(currentPage + 1)),
            `${url}: blog pagination rel="next" must target next localized page`,
          );
        } else {
          assert.equal(nextAnchor, undefined, `${url}: last page must not emit rel="next"`);
        }
      }
    }
    if (blogMatch) {
      const slug = blogMatch[1];
      const localePosts = readBlogPosts(locale);
      const post = readBlogPost(locale, slug);
      assert.ok(post?.cover, `${url}: blog post must resolve a cover asset`);
      assert.equal(
        description,
        post.metaDescription,
        `${url}: blog post meta description must match post.metaDescription`,
      );
      const expectedCoverUrl = absoluteUrl(post.cover);
      const expectedModified = post.updated ?? post.date;
      assert.equal(
        sitemapLastmod.get(url),
        expectedModified,
        `${url}: sitemap <lastmod> must match localized article dateModified`,
      );
      assert.equal(meta("og:type"), "article", `${url}: blog post og:type`);
      assert.ok(
        meta("article:modified_time").startsWith(expectedModified),
        `${url}: blog post article:modified_time must match ${expectedModified}`,
      );
      assert.equal(image, expectedCoverUrl, `${url}: blog post must use its own cover image`);
      assert.equal(
        meta("og:image:width"),
        String(BLOG_COVER_DIMENSIONS.width),
        `${url}: blog cover og:image:width`,
      );
      assert.equal(
        meta("og:image:height"),
        String(BLOG_COVER_DIMENSIONS.height),
        `${url}: blog cover og:image:height`,
      );
      const coverSize = parseImageSize(readFileSync(fileFor(expectedCoverUrl)));
      assert.deepEqual(
        coverSize,
        BLOG_COVER_DIMENSIONS,
        `${url}: blog cover file dimensions must match metadata`,
      );
      const posting = entity("BlogPosting");
      assert.equal(posting["@id"], webpage.mainEntity["@id"], `${url}: main blog posting`);
      assert.equal(posting.url, url, `${url}: blog posting URL`);
      assert.equal(posting.inLanguage, locale, `${url}: blog posting language`);
      assert.equal(posting.publisher["@id"], organization["@id"], `${url}: blog posting publisher`);
      assert.ok(posting.headline?.trim(), `${url}: blog posting headline`);
      assert.equal(posting.datePublished, post.date, `${url}: blog posting datePublished`);
      assert.equal(posting.dateModified, expectedModified, `${url}: blog posting dateModified`);
      assert.ok(posting.author?.name?.trim(), `${url}: blog posting author`);
      assert.deepEqual(posting.image, [expectedCoverUrl], `${url}: blog posting image parity`);

      if (post.updated && post.updated !== post.date) {
        const metaBlock = html.match(
          /<div\b[^>]*class="[^"]*\bblog-post-meta\b[^"]*"[^>]*>([\s\S]*?)<\/div>/,
        );
        assert.ok(metaBlock, `${url}: missing blog-post-meta block`);
        const updatedTimes = [
          ...metaBlock[1].matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/g),
        ].filter(([, attrs]) => attributes(attrs).datetime === post.updated);
        assert.ok(
          updatedTimes.some(([, , innerText]) => decode(innerText).includes(post.updated)),
          `${url}: blog-post-meta must render visible updated date ${post.updated}`,
        );
      }

      if (post.author === "Jimmy") {
        const expectedAvatar = "/blog/author-jimmy.webp";
        const authorCard = html.match(
          /<aside\b[^>]*class="[^"]*\bblog-author-card\b[^"]*"[^>]*>([\s\S]*?)<\/aside>/,
        );
        assert.ok(authorCard, `${url}: missing Jimmy author E-E-A-T card`);
        const authorAnchors = tags(authorCard[1], "a").map((tag) => tag.href);
        assert.ok(
          authorAnchors.includes("https://github.com/thinkingjimmy") &&
            authorAnchors.includes("https://x.com/thinkingjimmy"),
          `${url}: Jimmy author card must link to both GitHub and X profiles`,
        );
        const authorImages = tags(authorCard[1], "img").map((tag) => tag.src);
        assert.deepEqual(
          authorImages,
          [expectedAvatar],
          `${url}: Jimmy author card must render expected avatar ${expectedAvatar}`,
        );
        assert.equal(
          posting.author?.image,
          absoluteUrl(expectedAvatar),
          `${url}: Jimmy BlogPosting author.image must match ${expectedAvatar}`,
        );
        assert.ok(
          statSync(fileFor(absoluteUrl(expectedAvatar))).isFile(),
          `${url}: author avatar asset missing ${expectedAvatar}`,
        );
      }

      const relatedSection = html.match(
        /<section\b[^>]*class="[^"]*\bblog-related\b[^"]*"[^>]*>([\s\S]*?)<\/section>/,
      );
      assert.ok(relatedSection, `${url}: missing blog-related internal links section`);
      const relatedPosts = resolveRelatedPosts(slug, localePosts);
      const expectedRelatedHrefs = [
        localizedPath(locale, "/blog/"),
        ...relatedPosts.map((item) => localizedPath(locale, `/blog/${item.slug}/`)),
      ];
      assert.deepEqual(
        tags(relatedSection[1], "a").map((tag) => tag.href),
        expectedRelatedHrefs,
        `${url}: blog-related links must match localized blog hub and related posts`,
      );
      const expectedRelatedCovers = relatedPosts.map((item) => item.cover);
      assert.ok(
        expectedRelatedCovers.every((cover) => typeof cover === "string" && cover.length > 0),
        `${url}: related posts must resolve cover assets`,
      );
      assert.deepEqual(
        tags(relatedSection[1], "img").map((tag) => tag.src),
        expectedRelatedCovers,
        `${url}: blog-related cards must render expected cover images`,
      );
      for (const cover of expectedRelatedCovers) {
        assert.ok(
          statSync(fileFor(absoluteUrl(cover))).isFile(),
          `${url}: related cover asset missing ${cover}`,
        );
      }
    }
  }

  const htmlWithoutScripts = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, "");
  const mainLandmarks = [...htmlWithoutScripts.matchAll(/<main\b[^>]*>/gi)];
  assert.equal(mainLandmarks.length, 1, `${url}: expected exactly one <main> landmark`);

  const headingLevels = [...htmlWithoutScripts.matchAll(/<h([1-6])\b[^>]*>/gi)].map(([, level]) =>
    Number(level),
  );
  assert.equal(headingLevels[0], 1, `${url}: first heading must be h1`);
  assert.equal(
    headingLevels.filter((level) => level === 1).length,
    1,
    `${url}: expected exactly one h1`,
  );
  for (let i = 1; i < headingLevels.length; i += 1) {
    assert.ok(
      headingLevels[i] <= headingLevels[i - 1] + 1,
      `${url}: heading level skipped from h${headingLevels[i - 1]} to h${headingLevels[i]}`,
    );
  }

  const footerMatch = htmlWithoutScripts.match(
    /<footer\b[^>]*class="[^"]*\bsite-footer\b[^"]*"[^>]*>([\s\S]*?)<\/footer>/i,
  );
  assert.ok(footerMatch, `${url}: missing site-footer landmark`);
  assert.ok(
    !tags(footerMatch[1], "a").some((tag) => tag.href === `${REPO}/tree/main/docs`),
    `${url}: site footer must not link to internal repository docs directory`,
  );

  const links = tags(html, "a");
  const designNotes =
    logicalPath === "/design-notes/" ? "#top" : localizedPath(locale, "/design-notes/");
  assert.ok(
    links.some(
      (link) => link.href === designNotes && link.class?.split(/\s+/).includes("nav-feature"),
    ),
    `${url}: the Features menu must open Design Details at the top (${designNotes})`,
  );

  for (const { href } of links) {
    if (!href) continue;
    const target = new URL(href, url);
    if (target.href.startsWith(`${RELEASES_URL}/download/`)) {
      assert.ok(availableDownloads.has(target.href), `${url}: unavailable installer ${href}`);
    }
    if (target.origin !== SITE_URL) continue;
    assert.ok(statSync(fileFor(target.href)).isFile(), `${url}: broken internal link ${href}`);
  }
}

const robots = read("robots.txt");
assert.match(robots, /^User-Agent: \*$/m, "robots: default crawler policy");
assert.match(robots, /^Allow: \/$/m, "robots: public pages allowed");
assert.doesNotMatch(robots, /^Disallow:\s*\S/m, "robots: public content must remain crawlable");
assert.ok(robots.includes(`Sitemap: ${absoluteUrl("/sitemap.xml")}`), "robots: canonical sitemap");

const llmsTxt = read("llms.txt");
assert.match(llmsTxt, /^# Bottega\b/m, "llms.txt: site heading");
assert.match(llmsTxt, /^## When to use Bottega$/m, "llms.txt: when-to-use guidance");
assert.match(llmsTxt, /^## Quickstart$/m, "llms.txt: quickstart steps");
assert.ok(llmsTxt.includes(absoluteUrl("/pricing/")), "llms.txt: pricing link");
for (const [, targetUrl] of llmsTxt.matchAll(/\]\((https:\/\/www\.getbottega\.app[^)]+)\)/g)) {
  assert.ok(statSync(fileFor(targetUrl)).isFile(), `llms.txt: broken link ${targetUrl}`);
}
const homeHtml = read("index.html");
assert.ok(
  tags(homeHtml, "a").some((tag) => tag.href === "/llms.txt"),
  "homepage: must link /llms.txt in visible HTML",
);
const homeMarkdown = htmlToMarkdown(homeHtml, absoluteUrl("/"));
assert.ok(
  homeMarkdown.length >= 500,
  "homepage Markdown negotiation must emit substantial content",
);
assert.match(homeMarkdown, /^# /m, "homepage Markdown must include H1 heading");
assert.ok(
  homeMarkdown.includes(absoluteUrl("/llms.txt")),
  "homepage Markdown must reference llms.txt",
);
assert.ok(
  !homeMarkdown.includes("Weekend Atlas"),
  "homepage Markdown must exclude simulated product demonstrations",
);
const blogHubHtml = read("blog/index.html");
const blogHubH1 = decode(
  blogHubHtml
    .match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
    ?.replace(/<[^>]+>/g, "")
    .trim() ?? "",
);
assert.ok(blogHubH1.length > 0, "blog hub: missing exported h1");
const blogHubMarkdown = htmlToMarkdown(blogHubHtml, absoluteUrl("/blog/"));
assert.ok(
  blogHubMarkdown.includes(`# ${blogHubH1}`),
  `blog hub Markdown must preserve exported H1 (# ${blogHubH1}) inside <main><header>`,
);
const baseFeatureMarkdown = htmlToMarkdown(
  read("features/base/index.html"),
  absoluteUrl("/features/base/"),
);
assert.ok(
  !baseFeatureMarkdown.includes("Didi, airport run"),
  "Base feature Markdown must exclude simulated ledger rows while keeping prose and captions",
);

const preview = readFileSync(fileFor(SOCIAL_IMAGE.url));
assert.equal(
  preview.subarray(0, 8).toString("hex"),
  "89504e470d0a1a0a",
  "social image: PNG signature",
);
assert.equal(preview.readUInt32BE(16), SOCIAL_IMAGE.width, "social image: width");
assert.equal(preview.readUInt32BE(20), SOCIAL_IMAGE.height, "social image: height");
const notFound = read("404.html");
assert.ok(
  tags(notFound, "meta").some((tag) => tag.name === "robots" && tag.content.includes("noindex")),
  "404: must not be indexed",
);
const desktopAuthReturn = read("auth/desktop/index.html");
assert.ok(
  !desktopAuthReturn.includes("googletagmanager.com") && !desktopAuthReturn.includes("dataLayer"),
  "auth/desktop: must not load analytics scripts",
);
assert.ok(
  tags(desktopAuthReturn, "meta").some(
    (tag) => tag.name === "referrer" && tag.content === "no-referrer",
  ),
  "auth/desktop: must suppress referrer leaks",
);
// The checkout returns the buyer to /purchase/done/ with a purchase id in the query: the page
// is for the desktop app's flow, so no crawler, analytics script, or referrer gets it.
const purchaseDoneCopy = { en, "zh-CN": zhCN, ja, fr, es };
for (const locale of LOCALES) {
  const path = localizedPath(locale, "/purchase/done/");
  const purchaseDone = read(`${path.slice(1)}index.html`);
  // One exported file serves every query, so it holds the sentence that claims nothing.
  const { states } = purchaseDoneCopy[locale].purchaseDone;
  const sentences = [...purchaseDone.matchAll(/<h1\b[^>]*>(.*?)<\/h1>/gs)].map(([, text]) =>
    decode(text),
  );
  assert.deepEqual(
    sentences,
    [states.unknown.title],
    `${path}: the export must not say that a payment was received`,
  );
  assert.equal(tags(purchaseDone, "html")[0]?.lang, locale, `${path}: html lang`);
  assert.ok(
    tags(purchaseDone, "meta").some(
      (tag) => tag.name === "robots" && /noindex/.test(tag.content) && /nofollow/.test(tag.content),
    ),
    `${path}: must not be indexed`,
  );
  assert.ok(!knownPages.has(absoluteUrl(path)), `${path}: must stay out of the sitemap`);
  assert.ok(
    !tags(purchaseDone, "link").some((tag) => tag.rel === "canonical" || tag.hreflang),
    `${path}: a page that is not indexed has no canonical or alternates`,
  );
  assert.ok(
    !purchaseDone.includes("googletagmanager.com") && !purchaseDone.includes("dataLayer"),
    `${path}: must not load analytics scripts`,
  );
  assert.ok(
    tags(purchaseDone, "meta").some(
      (tag) => tag.name === "referrer" && tag.content === "no-referrer",
    ),
    `${path}: must suppress referrer leaks`,
  );
  assert.ok(
    tags(purchaseDone, "a").some((tag) => tag.href === "bottega://connect/purchase"),
    `${path}: missing the link that opens Bottega`,
  );
  for (const { href } of tags(purchaseDone, "a")) {
    if (!href || href.startsWith("bottega:")) continue;
    const target = new URL(href, absoluteUrl(path));
    if (target.origin !== SITE_URL) continue;
    assert.ok(statSync(fileFor(target.href)).isFile(), `${path}: broken internal link ${href}`);
  }
}

// App install handoff pages are app-facing utility routes: no analytics, no referrer, not indexed,
// not in the sitemap, and always link directly to the canonical bottega://apps/install/<pkg> deep link.
for (const locale of LOCALES) {
  const path = localizedPath(locale, "/apps/install/x-reader/");
  const installHtml = read(`${path.slice(1)}index.html`);
  assert.equal(tags(installHtml, "html")[0]?.lang, locale, `${path}: html lang`);
  assert.ok(
    tags(installHtml, "meta").some(
      (tag) => tag.name === "robots" && /noindex/.test(tag.content) && /nofollow/.test(tag.content),
    ),
    `${path}: must not be indexed`,
  );
  assert.ok(!knownPages.has(absoluteUrl(path)), `${path}: must stay out of the sitemap`);
  assert.ok(
    !tags(installHtml, "link").some((tag) => tag.rel === "canonical" || tag.hreflang),
    `${path}: a page that is not indexed has no canonical or alternates`,
  );
  assert.ok(
    !installHtml.includes("googletagmanager.com") && !installHtml.includes("dataLayer"),
    `${path}: must not load analytics scripts`,
  );
  assert.ok(
    tags(installHtml, "meta").some(
      (tag) => tag.name === "referrer" && tag.content === "no-referrer",
    ),
    `${path}: must suppress referrer leaks`,
  );
  assert.ok(
    tags(installHtml, "a").some((tag) => tag.href === "bottega://apps/install/x-reader"),
    `${path}: missing the link that opens Bottega install confirmation`,
  );
  for (const { href } of tags(installHtml, "a")) {
    if (!href || href.startsWith("bottega:")) continue;
    const target = new URL(href, absoluteUrl(path));
    if (target.origin !== SITE_URL) continue;
    assert.ok(statSync(fileFor(target.href)).isFile(), `${path}: broken internal link ${href}`);
  }
}

// Verify _headers rules never overlap Cache-Control on any exported file and never cache Next.js .txt RSC payloads.
const headerRules = [];
let activeRule = null;
for (const rawLine of read("_headers").split("\n")) {
  const line = rawLine.trim();
  if (!line || line.startsWith("#")) continue;
  if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
    activeRule = {
      pattern: line,
      regex: new RegExp(`^${line.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`),
      hasCacheControl: false,
    };
    headerRules.push(activeRule);
  } else if (activeRule && /^cache-control\s*:/i.test(line)) {
    activeRule.hasCacheControl = true;
  }
}
const walkExportFiles = (dir, prefix = "") => {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkExportFiles(full, rel));
    else files.push(rel);
  }
  return files;
};
for (const exportedPath of walkExportFiles(output)) {
  const matchedCacheRules = headerRules.filter(
    (rule) => rule.hasCacheControl && rule.regex.test(exportedPath),
  );
  assert.ok(
    matchedCacheRules.length <= 1,
    `_headers: ${exportedPath} matches conflicting Cache-Control rules (${matchedCacheRules.map((r) => r.pattern).join(", ")})`,
  );
  if (
    exportedPath.endsWith(".txt") &&
    exportedPath !== "/llms.txt" &&
    exportedPath !== "/robots.txt" &&
    !exportedPath.startsWith("/fonts/")
  ) {
    assert.equal(
      matchedCacheRules.length,
      0,
      `_headers: Next.js navigation payload ${exportedPath} must not receive a static Cache-Control rule`,
    );
  }
}

console.log(
  `audit-static-seo: ${locations.length} pages, crawler policy, social assets, structured data, and internal links passed`,
);
