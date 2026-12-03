/**
 * [INPUT]: Uses CatalogShape from lib/i18n/catalog-shape.ts
 * [OUTPUT]: Exports stable compare slugs, CompareSlug union, and CompareCatalog type contract
 * [POS]: Shared schema enforcing parity across all five localized comparison catalogs
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CatalogShape } from "../i18n/catalog-shape.ts";
import type { compareEn } from "./en.ts";

export const COMPARE_SLUGS = ["t3-code", "codex-app", "claude-desktop", "cursor"] as const;

export type CompareSlug = (typeof COMPARE_SLUGS)[number];

export type CompareCatalog = CatalogShape<typeof compareEn>;
export type ComparePageEntry = CompareCatalog["pages"][CompareSlug];
