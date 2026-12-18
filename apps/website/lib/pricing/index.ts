/**
 * [INPUT]: Uses Locale and the five localized pricing catalogs
 * [OUTPUT]: Exports getPricingCatalog and PricingCatalog types
 * [POS]: Single locale lookup boundary for /pricing/ across all five static locales
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale } from "../i18n/locale";
import { pricingEn } from "./en";
import { pricingEs } from "./es";
import { pricingFr } from "./fr";
import { pricingJa } from "./ja";
import { pricingZhCN } from "./zh-cn";
import type { PricingCatalog, PricingFaqGroup, PricingFaqGroupId, PricingPlanCard } from "./types";

export type { PricingCatalog, PricingFaqGroup, PricingFaqGroupId, PricingPlanCard };

const PRICING_CATALOGS: Record<Locale, PricingCatalog> = {
  en: pricingEn,
  "zh-CN": pricingZhCN,
  ja: pricingJa,
  fr: pricingFr,
  es: pricingEs,
};

export function getPricingCatalog(locale: Locale): PricingCatalog {
  return PRICING_CATALOGS[locale];
}
