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
import { csvImportLimitMegabytes, RowWriteError } from "../../core/model/base-values";
import type { SummaryValue } from "../../data/columnAggregations";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { ja } from "./ja";
import { zh_cn } from "./zh-cn";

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

export function useBaseText() {
  return useTranslation().t;
}

export function useFormatSummary() {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  return useMemo(() => {
    const numbers = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 2,
      signDisplay: "negative",
    });
    return (value: SummaryValue | undefined) =>
      value === undefined ? "…" : value === null ? "–" : numbers.format(value);
  }, [locale]);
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
