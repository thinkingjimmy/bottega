/**
 * [INPUT]: Uses resolved localized metadata, optional article metadata, locale paths, nullable release assets, the list prices, and the current release URL and bundled component license disclosure
 * [OUTPUT]: Exports the page JSON-LD graph builder including Organization, WebSite, WebPage, SoftwareApplication, BreadcrumbList, and BlogPosting entities
 * [POS]: Server-side semantic description of existing pages, blog articles, and the shipped desktop application
 * [PROTOCOL]: Update this header when making changes.
 */

import { LOCALES, localizedPath } from "../i18n/locale";
import { resolvePageMetadata, type PageMetadataInput } from "../i18n/metadata";
import { LIST_PRICES_USD } from "../pricing/prices";
import { PLATFORMS, RELEASE, RELEASE_URL, REPO, type PlatformId } from "../release";
import { absoluteUrl } from "./site";

const OPERATING_SYSTEM: Record<PlatformId, string> = {
  mac: "macOS",
  windows: "Windows",
  linux: "Linux",
};

export const DEVELOPER_GITHUB_URL = "https://github.com/thinkingjimmy";
export const DEVELOPER_X_URL = "https://x.com/thinkingjimmy";
export const DEVELOPER_AVATAR_PATH = "/blog/author-jimmy.webp";
export const SUPPORT_EMAIL = "support@getbottega.app";

const ORGANIZATION_KNOWS_ABOUT = [
  "AI Agents",
  "local-first AI workspace",
  "Claude Code",
  "Codex",
  "OpenCode",
  "Kimi Code",
  "Open Artifact",
] as const;

const SOFTWARE_KEYWORDS = [
  "Bottega",
  "AI Agents workspace",
  "local-first workspace",
  "Claude Code",
  "Codex",
  "OpenCode",
  "Kimi Code",
  "Bottega Base",
  "Open Artifact",
].join(", ");

const BLOG_DETAIL_OR_PAGE_RE =
  /^\/blog\/(?:page\/\d+|topic\/[^/]+(?:\/page\/\d+)?|(?!page\/|topic\/)[^/]+)\/$/;
const COMPARE_DETAIL_RE = /^\/compare\/[^/]+\/$/;

function buildBreadcrumbItems(
  input: PageMetadataInput,
  page: { canonical: string; title: string },
) {
  const { locale, logicalPath, catalog } = input;
  const items = [
    {
      "@type": "ListItem" as const,
      position: 1,
      name: "Bottega",
      item: absoluteUrl(localizedPath(locale, "/")),
    },
  ];

  if (BLOG_DETAIL_OR_PAGE_RE.test(logicalPath)) {
    items.push({
      "@type": "ListItem" as const,
      position: 2,
      name: catalog.blog.eyebrow,
      item: absoluteUrl(localizedPath(locale, "/blog/")),
    });
  } else if (COMPARE_DETAIL_RE.test(logicalPath)) {
    items.push({
      "@type": "ListItem" as const,
      position: 2,
      name: catalog.footer.groups.compare,
      item: absoluteUrl(localizedPath(locale, "/compare/")),
    });
  }

  items.push({
    "@type": "ListItem" as const,
    position: items.length + 1,
    name: input.title ?? page.title,
    item: page.canonical,
  });

  return items;
}

export function buildStructuredData(input: PageMetadataInput) {
  const { locale, logicalPath, catalog, article } = input;
  const page = resolvePageMetadata(input);
  const organizationId = absoluteUrl("/#organization");
  const websiteId = absoluteUrl("/#website");
  const softwareId = absoluteUrl("/#software");
  const webpageId = `${page.canonical}#webpage`;
  const articleId = `${page.canonical}#article`;
  const isHome = logicalPath === "/";

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organizationId,
        name: "Bottega",
        url: absoluteUrl("/"),
        email: SUPPORT_EMAIL,
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "customer support",
          email: SUPPORT_EMAIL,
        },
        logo: {
          "@type": "ImageObject",
          url: absoluteUrl("/app-icon.png"),
        },
        knowsAbout: ORGANIZATION_KNOWS_ABOUT,
        sameAs: [REPO],
      },
      {
        "@type": "WebSite",
        "@id": websiteId,
        url: absoluteUrl("/"),
        name: "Bottega",
        inLanguage: LOCALES,
        publisher: { "@id": organizationId },
      },
      {
        "@type": "WebPage",
        "@id": webpageId,
        url: page.canonical,
        name: page.title,
        description: page.description,
        inLanguage: locale,
        isPartOf: { "@id": websiteId },
        about: { "@id": softwareId },
        ...(isHome
          ? { mainEntity: { "@id": softwareId } }
          : {
              breadcrumb: { "@id": `${page.canonical}#breadcrumb` },
              ...(article ? { mainEntity: { "@id": articleId } } : {}),
            }),
      },
      ...(isHome
        ? [
            {
              "@type": "SoftwareApplication",
              "@id": softwareId,
              name: "Bottega",
              url: page.canonical,
              description: catalog.meta.siteDescription,
              image: absoluteUrl("/app-icon.png"),
              screenshot: absoluteUrl("/features/apps-library.jpg"),
              keywords: SOFTWARE_KEYWORDS,
              applicationCategory: "DeveloperApplication",
              operatingSystem: PLATFORMS.filter(
                (platform) => RELEASE.assets[platform] !== null,
              ).map((platform) => OPERATING_SYSTEM[platform]),
              softwareVersion: RELEASE.version,
              downloadUrl: RELEASE_URL,
              license: `${REPO}#component-licenses`,
              sameAs: REPO,
              publisher: { "@id": organizationId },
              isAccessibleForFree: true,
              offers: {
                "@type": "Offer",
                price: LIST_PRICES_USD.free,
                priceCurrency: "USD",
                url: RELEASE_URL,
              },
            },
          ]
        : [
            {
              "@type": "BreadcrumbList",
              "@id": `${page.canonical}#breadcrumb`,
              itemListElement: buildBreadcrumbItems(input, page),
            },
          ]),
      ...(article
        ? [
            {
              "@type": "BlogPosting",
              "@id": articleId,
              headline: article.headline,
              description: page.description,
              url: page.canonical,
              inLanguage: locale,
              image: [page.image.url],
              ...(article.datePublished ? { datePublished: article.datePublished } : {}),
              ...(article.dateModified || article.datePublished
                ? { dateModified: article.dateModified || article.datePublished }
                : {}),
              ...(article.section ? { articleSection: article.section } : {}),
              author: {
                "@type": "Person",
                name: article.author,
                ...(article.author === "Jimmy"
                  ? {
                      url: DEVELOPER_GITHUB_URL,
                      image: absoluteUrl(DEVELOPER_AVATAR_PATH),
                      sameAs: [DEVELOPER_GITHUB_URL, DEVELOPER_X_URL],
                    }
                  : {}),
              },
              publisher: { "@id": organizationId },
              isPartOf: { "@id": webpageId },
              mainEntityOfPage: { "@id": webpageId },
            },
          ]
        : []),
    ],
  };
}
