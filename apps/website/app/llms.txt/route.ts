/**
 * [INPUT]: Uses the canonical English catalogs, feature/compare/blog loaders, release metadata, and site URL helpers
 * [OUTPUT]: Statically exports /llms.txt as a lean, described Markdown index for AI agents
 * [POS]: AgentReady (AR-READ-07) discovery index served directly from static assets at the site root
 * [PROTOCOL]: Update this header when making changes.
 */

import { featuresFor } from "@/components/features/catalog";
import { readBlogPosts } from "@/lib/blog/posts";
import { COMPARE_SLUGS, getCompareCatalog } from "@/lib/compare";
import { getCatalog } from "@/lib/i18n";
import { getPricingCatalog } from "@/lib/pricing";
import { RELEASE, RELEASE_URL, REPO } from "@/lib/release";
import { absoluteUrl } from "@/lib/seo/site";

export const dynamic = "force-static";

function buildLlmsTxt(): string {
  const catalog = getCatalog("en");
  const pricing = getPricingCatalog("en");
  const compare = getCompareCatalog("en");
  const features = featuresFor(catalog);
  const posts = readBlogPosts("en");

  const planSummary = pricing.plans
    .map((plan) => `${plan.name} (${plan.price}${plan.unit ? ` ${plan.unit}` : ""})`)
    .join("; ");

  const lines = [
    "# Bottega",
    "",
    `> ${catalog.meta.siteDescription}`,
    "",
    `- Canonical site: ${absoluteUrl("/")}`,
    `- Current desktop release: v${RELEASE.version} (${RELEASE_URL})`,
    `- Source repository: ${REPO}`,
    `- Available locales: English (${absoluteUrl("/")}), Simplified Chinese (${absoluteUrl("/zh-CN/")}), Japanese (${absoluteUrl("/ja/")}), French (${absoluteUrl("/fr/")}), Spanish (${absoluteUrl("/es/")})`,
    "",
    "## Overview & Pricing",
    "",
    `- [Home](${absoluteUrl("/")}): ${catalog.meta.siteTitle}`,
    `- [Pricing](${absoluteUrl("/pricing/")}): ${pricing.metaDescription} Plans: ${planSummary}.`,
    `- [Changelog](${absoluteUrl("/changelog/")}): ${catalog.changelog.metaDescription}`,
    `- [Releases](${RELEASE_URL}): Official installers for macOS (Apple silicon), Windows (x64), and Linux (x64).`,
    "",
    "## Features",
    "",
    ...features.map(
      (feature) =>
        `- [${feature.label}](${absoluteUrl(`/features/${feature.slug}/`)}): ${feature.deck}`,
    ),
    "",
    "## Comparisons",
    "",
    `- [Compare Bottega](${absoluteUrl("/compare/")}): ${compare.hub.metaDescription}`,
    ...COMPARE_SLUGS.map((slug) => {
      const entry = compare.pages[slug];
      return `- [${entry.navLabel}](${absoluteUrl(`/compare/${slug}/`)}): ${entry.metaDescription}`;
    }),
    "",
    "## Blog",
    "",
    `- [Blog](${absoluteUrl("/blog/")}): ${catalog.blog.metaDescription}`,
    ...posts.map(
      (post) =>
        `- [${post.title}](${absoluteUrl(`/blog/${post.slug}/`)})${post.date ? ` (${post.date})` : ""}: ${post.description}`,
    ),
    "",
    "## Privacy, Terms & Documentation",
    "",
    `- [Privacy Policy](${absoluteUrl("/privacy-policy/")}): ${catalog.privacy.metaDescription}`,
    `- [Terms of Service](${absoluteUrl("/terms-of-service/")}): ${catalog.terms.metaDescription}`,
    `- [Special Thanks](${absoluteUrl("/thanks/")}): ${catalog.thanks.metaDescription}`,
    `- [Repository Docs](${REPO}/tree/main/docs): Architecture, operations, and privacy documentation on GitHub.`,
    `- [Sitemap](${absoluteUrl("/sitemap.xml")}): Full multilingual XML sitemap across all five locales.`,
    "",
  ];

  return lines.join("\n");
}

export function GET() {
  return new Response(buildLlmsTxt(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
