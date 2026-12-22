/**
 * [INPUT]: Base catalogs, the CSV import limit, and locale updates from the App SDK.
 * [OUTPUT]: A standalone i18next instance and hooks for Base controls and locale-aware summary values.
 * [POS]: Shared by Base views and the ported UI primitives.
 * [PROTOCOL]: Update this header when making changes.
 */

import i18next from "i18next";
import { createElement, useMemo, type PropsWithChildren } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { errorMessage } from "../../components/lib/errors";
import {
  baseCellText,
  csvImportLimitMegabytes,
  RowWriteError,
  type BaseColumn,
} from "../../core/model/base-values";
import type { TableCalculation } from "../../core/model/views";
import type { SummaryValue } from "../../data/columnAggregations";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { ja } from "./ja";
import { zh_cn } from "./zh-cn";

export const calculationLabels = {
  sum: "sum",
  avg: "avg",
  median: "statMedian",
  min: "statMin",
  max: "statMax",
  range: "statRange",
  stddev: "statStddev",
  earliest: "statEarliest",
  latest: "statLatest",
  dateRange: "statDateRange",
  checked: "statChecked",
  unchecked: "statUnchecked",
  percentChecked: "statPercentChecked",
  percentUnchecked: "statPercentUnchecked",
  filled: "statFilled",
  empty: "statEmpty",
  percentFilled: "statPercentFilled",
  percentEmpty: "statPercentEmpty",
  unique: "statUnique",
  mostCommon: "statMostCommon",
} as const satisfies Record<TableCalculation, keyof typeof en>;

const percentAggregates = new Set<TableCalculation>([
  "percentFilled",
  "percentEmpty",
  "percentChecked",
  "percentUnchecked",
]);

const catalogs = { en, es, fr, ja, zh: zh_cn };
export const translations = i18next.createInstance();

export function BaseLocaleProvider({ children }: PropsWithChildren) {
  return createElement(I18nextProvider, { i18n: translations }, children);
}

export function baseLocale(locale: string) {
  const language = locale.toLowerCase().split("-")[0];
  return language === "es" || language === "fr" || language === "ja" || language === "zh"
    ? language
    : "en";
}

export function initBaseLocale(locale: string) {
  return translations.init({
    lng: baseLocale(locale),
    fallbackLng: "en",
    resources: Object.fromEntries(
      Object.entries(catalogs).map(([locale, messages]) => [locale, { translation: messages }]),
    ),
    interpolation: { escapeValue: false, defaultVariables: { csvImportLimitMegabytes } },
  });
}

export function translateBase(key: keyof typeof en): string {
  return translations.isInitialized ? translations.t(key) : en[key];
}

export function useBaseText() {
  return useTranslation().t;
}

export function useFormatSummary() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  return useMemo(() => {
    const numbers = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 2,
      signDisplay: "negative",
    });
    const percents = new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 1,
    });
    return (value: SummaryValue | undefined, aggregate?: TableCalculation, column?: BaseColumn) => {
      if (value === undefined) return "…";
      if (value === null) return "–";
      if (aggregate && percentAggregates.has(aggregate)) {
        return typeof value === "string" ? "–" : percents.format(Number(value) / 100);
      }
      if (aggregate === "dateRange") {
        const count = Number(value);
        return Number.isFinite(count) ? t("statDays", { count }) : "–";
      }
      if (aggregate === "earliest" || aggregate === "latest") {
        return String(value);
      }
      if (aggregate === "mostCommon") {
        const raw = typeof value === "bigint" ? value.toString() : value;
        return column ? baseCellText(column, raw) : String(value);
      }
      return typeof value === "string" ? value : numbers.format(value);
    };
  }, [locale, t]);
}

export function useWriteErrorText() {
  const t = useBaseText();
  return (cause: unknown) =>
    cause instanceof RowWriteError
      ? t(cause.messageKey, { column: cause.column })
      : errorMessage(cause, t("changeFailed"));
}

export function useUiText(key: string, fallback: string) {
  return useBaseText()(key === "loading" ? "loadingShort" : key, { defaultValue: fallback });
}
