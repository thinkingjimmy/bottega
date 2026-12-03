/**
 * [INPUT]: Uses Locale and the five localized comparison catalogs
 * [OUTPUT]: Exports getCompareCatalog, compareBySlug, COMPARE_SLUGS, and CompareCatalog types
 * [POS]: Single locale lookup boundary for /compare/ and /compare/[slug]/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale } from "../i18n/locale";
import { compareEn } from "./en";
import { compareEs } from "./es";
import { compareFr } from "./fr";
import { compareJa } from "./ja";
import { compareZhCN } from "./zh-cn";
import {
  COMPARE_SLUGS,
  type CompareCatalog,
  type ComparePageEntry,
  type CompareSlug,
} from "./types";

export { COMPARE_SLUGS, type CompareCatalog, type ComparePageEntry, type CompareSlug };

const COMPARE_CATALOGS: Record<Locale, CompareCatalog> = {
  en: compareEn,
  "zh-CN": compareZhCN,
  ja: compareJa,
  fr: compareFr,
  es: compareEs,
};

export function getCompareCatalog(locale: Locale): CompareCatalog {
  return COMPARE_CATALOGS[locale];
}

export function isCompareSlug(value: string): value is CompareSlug {
  return (COMPARE_SLUGS as readonly string[]).includes(value);
}

export function compareBySlug(
  locale: Locale,
  slug: string,
): { slug: CompareSlug; entry: ComparePageEntry; catalog: CompareCatalog } | null {
  if (!isCompareSlug(slug)) return null;
  const catalog = getCompareCatalog(locale);
  return { slug, entry: catalog.pages[slug], catalog };
}
