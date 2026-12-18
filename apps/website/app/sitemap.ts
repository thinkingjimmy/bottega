/**
 * [INPUT]: Uses the public site origin, five locales, localized paths, features, comparisons, and blog slugs
 * [OUTPUT]: Exports a static sitemap containing all self-canonical localized pages
 * [POS]: Search discovery map for the complete localized static site
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MetadataRoute } from "next";
import { FEATURE_SLUGS } from "@/components/features/catalog";
import { getBlogSlugs } from "@/lib/blog/posts";
import { COMPARE_SLUGS } from "@/lib/compare";
import { LOCALES, localizedPath } from "@/lib/i18n/locale";
import { SITE_URL } from "@/lib/seo/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const logicalPaths = [
    "/",
    "/pricing/",
    "/blog/",
    ...getBlogSlugs().map((slug) => `/blog/${slug}/`),
    "/changelog/",
    "/privacy-policy/",
    "/terms-of-service/",
    "/thanks/",
    "/compare/",
    ...COMPARE_SLUGS.map((slug) => `/compare/${slug}/`),
    ...FEATURE_SLUGS.map((slug) => `/features/${slug}/`),
  ];

  return logicalPaths.flatMap((logicalPath) => {
    const languages = Object.fromEntries([
      ["x-default", `${SITE_URL}${logicalPath}`],
      ...LOCALES.map((locale) => [locale, `${SITE_URL}${localizedPath(locale, logicalPath)}`]),
    ]);
    return LOCALES.map((locale) => ({
      url: `${SITE_URL}${localizedPath(locale, logicalPath)}`,
      alternates: { languages },
    }));
  });
}
