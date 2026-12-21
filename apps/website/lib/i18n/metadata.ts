/**
 * [INPUT]: Uses Next Metadata, locale paths, localized copy, the production site identity, and production app icons
 * [OUTPUT]: Exports page metadata inputs/resolution; canonical, hreflang, crawler, Open Graph, Twitter and platform icon metadata; and the non-indexed, no-referrer metadata of an app-facing return page.
 * [POS]: Localized metadata authority shared by static routes and structured data
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Metadata } from "next";

import appleTouchIcon from "@/public/apple-touch-icon.png";
import favicon from "@/public/favicon.ico";
import favicon32 from "../../../../assets/prod/t3-black-web-favicon-32x32.png";
import type { SiteCatalog } from "./index";
import { LOCALES, localizedPath, type Locale } from "./locale";
import { SITE_URL, SOCIAL_IMAGE, absoluteUrl } from "../seo/site";

const OG_LOCALES: Record<Locale, string> = {
  en: "en_US",
  "zh-CN": "zh_CN",
  ja: "ja_JP",
  fr: "fr_FR",
  es: "es_ES",
};

const ICONS: Metadata["icons"] = {
  icon: [
    { url: favicon.src, type: "image/x-icon" },
    { url: favicon32.src, type: "image/png", sizes: "32x32" },
  ],
  apple: { url: appleTouchIcon.src, sizes: "180x180" },
};

export function languageAlternates(logicalPath: string) {
  return {
    "x-default": logicalPath,
    ...Object.fromEntries(LOCALES.map((locale) => [locale, localizedPath(locale, logicalPath)])),
  };
}

export type PageArticleMetadata = {
  headline: string;
  datePublished?: string;
  dateModified?: string;
  author: string;
  section?: string;
};

export type PageMetadataInput = {
  locale: Locale;
  logicalPath: string;
  title?: string;
  description?: string;
  catalog: SiteCatalog;
  image?: { url: string; width: number; height: number; alt: string };
  article?: PageArticleMetadata;
};

export function resolvePageMetadata({
  locale,
  logicalPath,
  title,
  description,
  catalog,
  image,
}: PageMetadataInput) {
  const socialImage = image ?? { ...SOCIAL_IMAGE, alt: catalog.meta.socialImageAlt };
  const resolvedTitle = !title
    ? catalog.meta.siteTitle
    : /bottega/i.test(title)
      ? title
      : `${title} · Bottega`;
  return {
    title: resolvedTitle,
    description: description ?? catalog.meta.siteDescription,
    canonical: absoluteUrl(localizedPath(locale, logicalPath)),
    image: { ...socialImage, url: absoluteUrl(socialImage.url) },
  };
}

export function buildMetadata(input: PageMetadataInput): Metadata {
  const { locale, logicalPath } = input;
  const page = resolvePageMetadata(input);

  return {
    metadataBase: new URL(SITE_URL),
    title: page.title,
    description: page.description,
    alternates: {
      canonical: page.canonical,
      languages: languageAlternates(logicalPath),
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    openGraph: {
      title: page.title,
      description: page.description,
      url: page.canonical,
      siteName: "Bottega",
      locale: OG_LOCALES[locale],
      alternateLocale: LOCALES.filter((entry) => entry !== locale).map(
        (entry) => OG_LOCALES[entry],
      ),
      ...(input.article
        ? {
            type: "article" as const,
            publishedTime: input.article.datePublished || undefined,
            modifiedTime: input.article.dateModified || input.article.datePublished || undefined,
            authors: [input.article.author],
            section: input.article.section || undefined,
          }
        : { type: "website" as const }),
      images: [page.image],
    },
    twitter: {
      card: "summary_large_image",
      title: page.title,
      description: page.description,
      images: [page.image],
    },
    icons: ICONS,
  };
}

/**
 * Metadata of a page that the desktop app's flows return to. It is not indexed and has no
 * alternates, and it sends no referrer, so the values in its address reach no other page.
 */
export function buildReturnPageMetadata(copy: {
  readonly metaTitle: string;
  readonly metaDescription: string;
}): Metadata {
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    referrer: "no-referrer",
    robots: { index: false, follow: false },
    icons: ICONS,
  };
}
